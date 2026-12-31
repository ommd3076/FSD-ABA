const crypto = require('crypto');

/**
 * Deterministic Policy Evaluator & Canonical SHA-256 Fingerprinter.
 *
 * - Ignores node (x, y) layout coordinates when hashing so moving a node never changes its version hash.
 * - Rejects wrong runtime types (no silent "50000" -> 50000 coercion).
 * - Walks edges deterministically from Start to a terminal Outcome and records every step.
 */

function canonicalStringify(value) {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => {
      const serialized = canonicalStringify(item);
      return serialized === undefined ? 'null' : serialized;
    }).join(',')}]`;
  }
  const entries = [];
  for (const k of Object.keys(value).sort()) {
    const serialized = canonicalStringify(value[k]);
    if (serialized !== undefined) {
      entries.push(`${JSON.stringify(k)}:${serialized}`);
    }
  }
  return `{${entries.join(',')}}`;
}

function computePolicyHash({ slug, fields = [], nodes = [], edges = [] }) {
  const payload = {
    slug,
    fields: [...fields]
      .map((f) => ({
        name: f.name,
        type: f.type,
        required: Boolean(f.required),
        enumValues: f.enumValues ? [...f.enumValues] : []
      }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    nodes: [...nodes]
      .map((n) => ({
        id: n.id,
        type: n.type,
        label: n.label,
        config: n.config || {}
      }))
      .sort((a, b) => a.id.localeCompare(b.id)),
    edges: [...edges]
      .map((e) => ({ source: e.source, target: e.target, port: e.port }))
      .sort((a, b) => `${a.source}:${a.port}:${a.target}`.localeCompare(`${b.source}:${b.port}:${b.target}`))
  };

  return crypto.createHash('sha256').update(canonicalStringify(payload)).digest('hex');
}

function validateInputPayload(fields = [], inputPayload = {}) {
  const errors = [];

  if (!inputPayload || typeof inputPayload !== 'object' || Array.isArray(inputPayload)) {
    return {
      valid: false,
      errors: [{ field: '_payload', message: 'Input payload must be a JSON object.' }]
    };
  }

  for (const field of fields) {
    const val = inputPayload[field.name];
    const missing = val === undefined || val === null || val === '';

    if (missing) {
      if (field.required) {
        errors.push({ field: field.name, message: `Required field "${field.name}" (${field.type}) is missing.` });
      }
      continue;
    }

    if (field.type === 'number' && (typeof val !== 'number' || !Number.isFinite(val))) {
      errors.push({ field: field.name, message: `Field "${field.name}" must be a number (got ${typeof val}).` });
    } else if (field.type === 'boolean' && typeof val !== 'boolean') {
      errors.push({ field: field.name, message: `Field "${field.name}" must be a boolean (got ${typeof val}).` });
    } else if (
      field.type === 'enum' &&
      (typeof val !== 'string' || !Array.isArray(field.enumValues) || !field.enumValues.includes(val))
    ) {
      errors.push({
        field: field.name,
        message: `Field "${field.name}" must be one of [${(field.enumValues || []).join(', ')}].`
      });
    } else if (field.type === 'string' && typeof val !== 'string') {
      errors.push({ field: field.name, message: `Field "${field.name}" must be a string (got ${typeof val}).` });
    }
  }

  return { valid: errors.length === 0, errors };
}

function checkCondition(cond, payload) {
  const actual = payload[cond.field];
  const expected = cond.value;

  switch (cond.operator) {
    case 'eq': return actual === expected;
    case 'neq': return actual !== expected;
    case 'gt': return typeof actual === 'number' && typeof expected === 'number' && actual > expected;
    case 'gte': return typeof actual === 'number' && typeof expected === 'number' && actual >= expected;
    case 'lt': return typeof actual === 'number' && typeof expected === 'number' && actual < expected;
    case 'lte': return typeof actual === 'number' && typeof expected === 'number' && actual <= expected;
    case 'in': return Array.isArray(expected) && expected.includes(actual);
    default: throw new Error(`Unsupported operator "${cond.operator}"`);
  }
}

function describeCondition(cond, payload, passed) {
  return `${cond.field} (${JSON.stringify(payload[cond.field])}) ${cond.operator} ${JSON.stringify(cond.value)} -> ${passed ? 'TRUE' : 'FALSE'}`;
}

function evaluatePolicyGraph(snapshot, inputPayload) {
  const fields = snapshot?.fields || [];
  const nodes = snapshot?.nodes || [];
  const edges = snapshot?.edges || [];

  const validation = validateInputPayload(fields, inputPayload);
  if (!validation.valid) {
    const err = new Error(validation.errors.map((e) => e.message).join(' '));
    err.statusCode = 400;
    err.code = 'INPUT_VALIDATION_ERROR';
    err.validationErrors = validation.errors;
    throw err;
  }

  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const startNode = nodes.find((n) => n.type === 'start');
  if (!startNode) throw new Error('Policy has no Start node.');

  const findEdge = (sourceId, port) => edges.find((e) => e.source === sourceId && e.port === port);

  const trace = [];
  const visited = new Set();
  let current = startNode;
  let step = 0;

  while (current) {
    if (visited.has(current.id)) {
      throw new Error(`Circular loop detected at "${current.id}" during evaluation.`);
    }
    visited.add(current.id);
    step += 1;

    if (current.type === 'start') {
      const nextEdge = findEdge(current.id, 'next');
      if (!nextEdge || !nodeMap.has(nextEdge.target)) {
        throw new Error('Start node is missing a valid "next" edge.');
      }
      trace.push({
        step,
        nodeId: current.id,
        nodeType: current.type,
        label: current.label,
        evaluation: null,
        portTaken: 'next',
        details: 'Evaluation started',
        nextNodeId: nextEdge.target
      });
      current = nodeMap.get(nextEdge.target);
      continue;
    }

    if (current.type === 'condition') {
      const cond = current.config || {};
      const passed = checkCondition(cond, inputPayload);
      const port = passed ? 'true' : 'false';
      const nextEdge = findEdge(current.id, port);
      if (!nextEdge || !nodeMap.has(nextEdge.target)) {
        throw new Error(`Node "${current.id}" is missing outgoing "${port}" edge.`);
      }
      trace.push({
        step,
        nodeId: current.id,
        nodeType: current.type,
        label: current.label,
        evaluation: passed,
        portTaken: port,
        details: describeCondition(cond, inputPayload, passed),
        nextNodeId: nextEdge.target
      });
      current = nodeMap.get(nextEdge.target);
      continue;
    }

    if (current.type === 'logic_group') {
      const combinator = current.config?.combinator === 'OR' ? 'OR' : 'AND';
      const conds = Array.isArray(current.config?.conditions) ? current.config.conditions : [];
      const results = conds.map((cond) => ({ cond, passed: checkCondition(cond, inputPayload) }));
      const passed = combinator === 'AND' ? results.every((r) => r.passed) : results.some((r) => r.passed);
      const port = passed ? 'true' : 'false';
      const nextEdge = findEdge(current.id, port);
      if (!nextEdge || !nodeMap.has(nextEdge.target)) {
        throw new Error(`Logic group "${current.id}" is missing outgoing "${port}" edge.`);
      }
      trace.push({
        step,
        nodeId: current.id,
        nodeType: current.type,
        label: current.label,
        evaluation: passed,
        portTaken: port,
        details: `${combinator}(${results.map((r) => describeCondition(r.cond, inputPayload, r.passed)).join('; ')}) -> ${passed ? 'TRUE' : 'FALSE'}`,
        nextNodeId: nextEdge.target
      });
      current = nodeMap.get(nextEdge.target);
      continue;
    }

    if (current.type === 'outcome') {
      const outcome = current.config?.outcomeCode || current.label;
      const decisionStatus = current.config?.decisionStatus || 'APPROVED';
      const requiresReview = Boolean(current.config?.requiresReview ?? decisionStatus === 'ESCALATED');
      const summary = current.config?.summary || `Resolved with ${outcome}`;

      trace.push({
        step,
        nodeId: current.id,
        nodeType: current.type,
        label: current.label,
        evaluation: null,
        portTaken: 'terminal',
        details: `${outcome} (${decisionStatus})`,
        nextNodeId: null
      });

      return { outcome, decisionStatus, requiresReview, summary, trace, stepsCount: trace.length };
    }

    throw new Error(`Unknown node type "${current.type}".`);
  }

  throw new Error('Evaluation ended without reaching an Outcome node.');
}

module.exports = { canonicalStringify, computePolicyHash, validateInputPayload, evaluatePolicyGraph };
