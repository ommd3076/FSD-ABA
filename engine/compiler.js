/**
 * RuleCanvas 4-Point Static Safety Checker (O(V + E))
 *
 * Runs before a policy draft can be published:
 *   1. Dead-Rule Detection       (BFS reachability from Start node)
 *   2. Loop Prevention           (3-color DFS cycle detection)
 *   3. Missing-Path Guard        (complete next/true/false edges & valid fields)
 *   4. Numeric Threshold Gap     (warns on uncovered == boundary between > and <)
 */

function collectNumericConstraints(nodes) {
  const byField = new Map();

  const record = (field, operator, value, nodeId) => {
    if (typeof value !== 'number' || Number.isNaN(value)) return;
    if (!['gt', 'gte', 'lt', 'lte', 'eq', 'neq'].includes(operator)) return;
    if (!byField.has(field)) byField.set(field, []);
    byField.get(field).push({ operator, value, nodeId });
  };

  for (const node of nodes) {
    if (node.type === 'condition' && node.config?.field) {
      record(node.config.field, node.config.operator, node.config.value, node.id);
    } else if (node.type === 'logic_group' && Array.isArray(node.config?.conditions)) {
      for (const cond of node.config.conditions) {
        if (cond?.field) record(cond.field, cond.operator, cond.value, node.id);
      }
    }
  }
  return byField;
}

function compilePolicyGraph(policy) {
  const nodes = Array.isArray(policy?.nodes) ? policy.nodes : [];
  const edges = Array.isArray(policy?.edges) ? policy.edges : [];
  const fields = Array.isArray(policy?.fields) ? policy.fields : [];

  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const fieldMap = new Map(fields.map((f) => [f.name, f]));
  const outgoing = new Map(nodes.map((n) => [n.id, []]));

  for (const edge of edges) {
    if (outgoing.has(edge.source)) outgoing.get(edge.source).push(edge);
  }

  // 1. Dead-Rule Detection via BFS from the single Start node
  const startNodes = nodes.filter((n) => n.type === 'start');
  let deadRuleCheck;

  if (startNodes.length !== 1) {
    deadRuleCheck = {
      id: 'dead_rule_detection',
      name: 'Dead-Rule Detection',
      status: 'FAIL',
      message: `Policy must have exactly 1 Start node (found ${startNodes.length}).`,
      offendingNodeIds: startNodes.map((n) => n.id)
    };
  } else {
    const visited = new Set([startNodes[0].id]);
    const queue = [startNodes[0].id];

    while (queue.length > 0) {
      const id = queue.shift();
      for (const edge of outgoing.get(id) || []) {
        if (nodeMap.has(edge.target) && !visited.has(edge.target)) {
          visited.add(edge.target);
          queue.push(edge.target);
        }
      }
    }

    const unreachable = nodes.filter((n) => !visited.has(n.id)).map((n) => n.id);
    deadRuleCheck =
      unreachable.length > 0
        ? {
            id: 'dead_rule_detection',
            name: 'Dead-Rule Detection',
            status: 'FAIL',
            message: `Unreachable node(s) from Start: ${unreachable.join(', ')}`,
            offendingNodeIds: unreachable
          }
        : {
            id: 'dead_rule_detection',
            name: 'Dead-Rule Detection',
            status: 'PASS',
            message: `All ${nodes.length} nodes are reachable from Start.`,
            offendingNodeIds: []
          };
  }

  // 2. Loop Prevention via 3-Color DFS (0 = unvisited, 1 = visiting, 2 = done)
  const color = new Map(nodes.map((n) => [n.id, 0]));
  const cycleNodeIds = new Set();

  function dfs(nodeId, path) {
    color.set(nodeId, 1);
    path.push(nodeId);

    for (const edge of outgoing.get(nodeId) || []) {
      if (!nodeMap.has(edge.target)) continue;
      const targetColor = color.get(edge.target);
      if (targetColor === 1) {
        const idx = path.indexOf(edge.target);
        for (let i = idx; i < path.length; i += 1) cycleNodeIds.add(path[i]);
      } else if (targetColor === 0) {
        dfs(edge.target, path);
      }
    }

    path.pop();
    color.set(nodeId, 2);
  }

  for (const node of nodes) {
    if (color.get(node.id) === 0) dfs(node.id, []);
  }

  const loopCheck =
    cycleNodeIds.size > 0
      ? {
          id: 'loop_prevention',
          name: 'Loop Prevention',
          status: 'FAIL',
          message: `Circular loop detected across: ${[...cycleNodeIds].join(', ')}`,
          offendingNodeIds: [...cycleNodeIds]
        }
      : {
          id: 'loop_prevention',
          name: 'Loop Prevention',
          status: 'PASS',
          message: 'Graph is acyclic (no infinite loops).',
          offendingNodeIds: []
        };

  // 3. Missing-Path Guard (complete ports, valid targets, valid field references)
  const missingReasons = [];
  const missingNodes = new Set();
  const validOps = ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'in'];

  for (const node of nodes) {
    const out = outgoing.get(node.id) || [];

    for (const edge of out) {
      if (!nodeMap.has(edge.target)) {
        missingNodes.add(node.id);
        missingReasons.push(`Node "${node.id}" points to missing target "${edge.target}".`);
      }
    }

    if (node.type === 'start') {
      const nextEdges = out.filter((e) => e.port === 'next');
      if (nextEdges.length !== 1) {
        missingNodes.add(node.id);
        missingReasons.push('Start node must have exactly one "next" edge.');
      }
    } else if (node.type === 'condition' || node.type === 'logic_group') {
      const trueCount = out.filter((e) => e.port === 'true').length;
      const falseCount = out.filter((e) => e.port === 'false').length;
      if (trueCount !== 1 || falseCount !== 1) {
        missingNodes.add(node.id);
        missingReasons.push(`"${node.label}" must have exactly one "true" and one "false" edge.`);
      }

      if (node.type === 'condition') {
        const cfg = node.config || {};
        if (!cfg.field || !fieldMap.has(cfg.field)) {
          missingNodes.add(node.id);
          missingReasons.push(`"${node.label}" references unknown field "${cfg.field || ''}".`);
        }
        if (!validOps.includes(cfg.operator)) {
          missingNodes.add(node.id);
          missingReasons.push(`"${node.label}" uses unsupported operator "${cfg.operator || ''}".`);
        }
      } else {
        const conds = Array.isArray(node.config?.conditions) ? node.config.conditions : [];
        if (conds.length === 0) {
          missingNodes.add(node.id);
          missingReasons.push(`Logic group "${node.label}" has no conditions.`);
        }
        for (const c of conds) {
          if (!c?.field || !fieldMap.has(c.field)) {
            missingNodes.add(node.id);
            missingReasons.push(`Logic group "${node.label}" references unknown field "${c?.field || ''}".`);
          }
          if (!validOps.includes(c?.operator)) {
            missingNodes.add(node.id);
            missingReasons.push(`Logic group "${node.label}" uses unsupported operator "${c?.operator || ''}".`);
          }
        }
      }
    } else if (node.type === 'outcome') {
      if (out.length > 0) {
        missingNodes.add(node.id);
        missingReasons.push(`Outcome "${node.label}" cannot have outgoing edges.`);
      }
      if (!node.config?.outcomeCode) {
        missingNodes.add(node.id);
        missingReasons.push(`Outcome "${node.label}" is missing an outcomeCode.`);
      }
    }
  }

  if (!nodes.some((n) => n.type === 'outcome')) {
    missingReasons.push('Policy must include at least one Outcome node.');
  }

  const missingPathCheck =
    missingReasons.length > 0
      ? {
          id: 'missing_path_guard',
          name: 'Missing-Path Guard',
          status: 'FAIL',
          message: missingReasons[0],
          details: missingReasons,
          offendingNodeIds: [...missingNodes]
        }
      : {
          id: 'missing_path_guard',
          name: 'Missing-Path Guard',
          status: 'PASS',
          message: 'Every decision node has complete true/false paths and valid field references.',
          offendingNodeIds: []
        };

  // 4. Numeric Threshold Gap Detector (warns on strict > and < missing == boundary)
  const numericFields = new Set(fields.filter((f) => f.type === 'number').map((f) => f.name));
  const constraints = collectNumericConstraints(nodes);
  const gapWarnings = [];
  const gapNodes = new Set();

  for (const [fieldName, list] of constraints.entries()) {
    if (!numericFields.has(fieldName)) continue;

    const gtList = list.filter((c) => c.operator === 'gt');
    const ltList = list.filter((c) => c.operator === 'lt');
    const inclusive = list.filter((c) => ['gte', 'lte', 'eq'].includes(c.operator));

    for (const gtC of gtList) {
      for (const ltC of ltList) {
        if (gtC.value === ltC.value) {
          const covered = inclusive.some((c) => c.value === gtC.value);
          if (!covered) {
            gapWarnings.push(`Boundary ${fieldName} == ${gtC.value} is uncovered between ">" and "<".`);
            gapNodes.add(gtC.nodeId);
            gapNodes.add(ltC.nodeId);
          }
        } else if (ltC.value < gtC.value) {
          const bridged = inclusive.some((c) => c.value >= ltC.value && c.value <= gtC.value);
          if (!bridged && list.length <= 4) {
            gapWarnings.push(`Interval gap on "${fieldName}" between ${ltC.value} and ${gtC.value}.`);
            gapNodes.add(gtC.nodeId);
            gapNodes.add(ltC.nodeId);
          }
        }
      }
    }
  }

  const thresholdGapCheck =
    gapWarnings.length > 0
      ? {
          id: 'numeric_threshold_gap',
          name: 'Numeric Threshold Gap Detector',
          status: 'WARN',
          message: gapWarnings[0],
          details: gapWarnings,
          offendingNodeIds: [...gapNodes]
        }
      : {
          id: 'numeric_threshold_gap',
          name: 'Numeric Threshold Gap Detector',
          status: 'PASS',
          message: 'No uncovered numeric threshold gaps detected.',
          offendingNodeIds: []
        };

  const checks = [deadRuleCheck, loopCheck, missingPathCheck, thresholdGapCheck];
  const errors = checks.filter((c) => c.status === 'FAIL').length;
  const warnings = checks.filter((c) => c.status === 'WARN').length;
  const offendingNodeIds = [...new Set(checks.flatMap((c) => c.offendingNodeIds || []))];

  return {
    valid: errors === 0,
    summary: { errors, warnings, totalChecks: checks.length },
    checks,
    offendingNodeIds,
    compiledAt: new Date().toISOString()
  };
}

module.exports = { compilePolicyGraph };
