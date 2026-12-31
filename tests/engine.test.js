const test = require('node:test');
const assert = require('node:assert/strict');

const { compilePolicyGraph } = require('../engine/compiler');
const { canonicalStringify, computePolicyHash, validateInputPayload, evaluatePolicyGraph } = require('../engine/evaluator');
const { simulatePolicyDrift } = require('../engine/drift');

const baseFields = [
  { name: 'amount_usd', type: 'number', required: true },
  { name: 'sanction_match', type: 'boolean', required: true },
  { name: 'kyc_tier', type: 'enum', required: true, enumValues: ['TIER_1', 'TIER_2', 'TIER_3'] }
];

const validPolicy = {
  slug: 'test-policy',
  fields: baseFields,
  nodes: [
    { id: 'start', type: 'start', label: 'Start', position: { x: 0, y: 0 }, config: {} },
    {
      id: 'n_sanction',
      type: 'condition',
      label: 'Sanction Check',
      position: { x: 100, y: 0 },
      config: { field: 'sanction_match', operator: 'eq', value: true }
    },
    {
      id: 'n_amount',
      type: 'condition',
      label: 'Amount >= 50k',
      position: { x: 200, y: 100 },
      config: { field: 'amount_usd', operator: 'gte', value: 50000 }
    },
    {
      id: 'out_block',
      type: 'outcome',
      label: 'Block',
      position: { x: 300, y: 0 },
      config: { outcomeCode: 'BLOCK', decisionStatus: 'BLOCKED', requiresReview: false }
    },
    {
      id: 'out_hold',
      type: 'outcome',
      label: 'Hold',
      position: { x: 300, y: 100 },
      config: { outcomeCode: 'HOLD', decisionStatus: 'ESCALATED', requiresReview: true }
    },
    {
      id: 'out_clear',
      type: 'outcome',
      label: 'Clear',
      position: { x: 300, y: 200 },
      config: { outcomeCode: 'CLEAR', decisionStatus: 'APPROVED', requiresReview: false }
    }
  ],
  edges: [
    { id: 'e1', source: 'start', target: 'n_sanction', port: 'next' },
    { id: 'e2', source: 'n_sanction', target: 'out_block', port: 'true' },
    { id: 'e3', source: 'n_sanction', target: 'n_amount', port: 'false' },
    { id: 'e4', source: 'n_amount', target: 'out_hold', port: 'true' },
    { id: 'e5', source: 'n_amount', target: 'out_clear', port: 'false' }
  ]
};

test('Compiler passes a valid acyclic complete policy graph', () => {
  const report = compilePolicyGraph(validPolicy);
  assert.equal(report.valid, true);
  assert.equal(report.summary.errors, 0);
  assert.equal(report.checks.length, 4);
});

test('Compiler detects dead/unreachable rule via BFS', () => {
  const broken = structuredClone(validPolicy);
  broken.nodes.push({
    id: 'orphan',
    type: 'outcome',
    label: 'Orphan',
    position: { x: 500, y: 500 },
    config: { outcomeCode: 'ORPHAN', decisionStatus: 'BLOCKED' }
  });
  const report = compilePolicyGraph(broken);
  assert.equal(report.valid, false);
  const check = report.checks.find((c) => c.id === 'dead_rule_detection');
  assert.equal(check.status, 'FAIL');
  assert.deepEqual(check.offendingNodeIds, ['orphan']);
});

test('Compiler detects circular loops via 3-color DFS', () => {
  const cyclic = structuredClone(validPolicy);
  cyclic.edges = cyclic.edges.map((e) => (e.id === 'e5' ? { ...e, target: 'n_sanction' } : e));
  const report = compilePolicyGraph(cyclic);
  assert.equal(report.valid, false);
  const check = report.checks.find((c) => c.id === 'loop_prevention');
  assert.equal(check.status, 'FAIL');
  assert.ok(check.offendingNodeIds.includes('n_sanction'));
  assert.ok(check.offendingNodeIds.includes('n_amount'));
});

test('Compiler catches missing true/false branch and unknown fields', () => {
  const missing = structuredClone(validPolicy);
  missing.edges = missing.edges.filter((e) => e.id !== 'e5');
  const report = compilePolicyGraph(missing);
  assert.equal(report.valid, false);
  const check = report.checks.find((c) => c.id === 'missing_path_guard');
  assert.equal(check.status, 'FAIL');
  assert.ok(check.offendingNodeIds.includes('n_amount'));
});

test('Compiler warns on strict > and < numeric equality gap', () => {
  const gap = structuredClone(validPolicy);
  gap.nodes[2].config = { field: 'amount_usd', operator: 'gt', value: 50000 };
  gap.nodes.push({
    id: 'n_amount_lt',
    type: 'condition',
    label: 'Amount < 50k',
    position: { x: 240, y: 200 },
    config: { field: 'amount_usd', operator: 'lt', value: 50000 }
  });
  gap.edges = gap.edges.map((e) => (e.id === 'e5' ? { ...e, target: 'n_amount_lt' } : e));
  gap.edges.push(
    { id: 'e6', source: 'n_amount_lt', target: 'out_clear', port: 'true' },
    { id: 'e7', source: 'n_amount_lt', target: 'out_hold', port: 'false' }
  );
  const report = compilePolicyGraph(gap);
  const check = report.checks.find((c) => c.id === 'numeric_threshold_gap');
  assert.equal(check.status, 'WARN');
  assert.match(check.message, /50000/);
});

test('Evaluator enforces strict types and produces position-independent SHA-256 hash', () => {
  const bad = validateInputPayload(baseFields, {
    amount_usd: '50000',
    sanction_match: false,
    kyc_tier: 'TIER_2'
  });
  assert.equal(bad.valid, false);

  const result = evaluatePolicyGraph(validPolicy, {
    amount_usd: 50000,
    sanction_match: false,
    kyc_tier: 'TIER_2'
  });
  assert.equal(result.outcome, 'HOLD');
  assert.equal(result.decisionStatus, 'ESCALATED');
  assert.equal(result.requiresReview, true);
  assert.equal(result.trace.length, 4);

  const h1 = computePolicyHash(validPolicy);
  const moved = structuredClone(validPolicy);
  moved.nodes[0].position = { x: 999, y: 888 };
  const h2 = computePolicyHash(moved);
  assert.equal(h1, h2);
  assert.equal(h1.length, 64);

  const changed = structuredClone(validPolicy);
  changed.nodes[2].config.value = 10000;
  assert.notEqual(h1, computePolicyHash(changed));
});

test('Drift simulator reports flips and first divergence step', () => {
  const stricter = structuredClone(validPolicy);
  stricter.nodes[2].config.value = 10000;

  const runs = [
    { _id: '1', inputPayload: { amount_usd: 5000, sanction_match: false, kyc_tier: 'TIER_1' } },
    { _id: '2', inputPayload: { amount_usd: 25000, sanction_match: false, kyc_tier: 'TIER_2' } },
    { _id: '3', inputPayload: { amount_usd: 1000, sanction_match: true, kyc_tier: 'TIER_1' } }
  ];

  const drift = simulatePolicyDrift(validPolicy, stricter, runs);
  assert.equal(drift.totalReplayed, 3);
  assert.equal(drift.unchangedCount, 2);
  assert.equal(drift.flippedCount, 1);
  assert.equal(drift.transitionMatrix[0].from, 'CLEAR');
  assert.equal(drift.transitionMatrix[0].to, 'HOLD');
  assert.equal(drift.transitionMatrix[0].count, 1);
  const flipped = drift.cases.find((c) => c.flipped);
  assert.equal(flipped.firstDivergence.step, 3);
});

test('canonicalStringify matches JSON.stringify for undefined values', () => {
  assert.equal(canonicalStringify({ b: 2, a: undefined, c: [1, undefined, 3] }), '{"b":2,"c":[1,null,3]}');
  assert.equal(canonicalStringify({ b: 2, c: [1, null, 3] }), '{"b":2,"c":[1,null,3]}');

  const withUndefined = structuredClone(validPolicy);
  withUndefined.nodes[2].config.note = undefined;
  assert.equal(computePolicyHash(validPolicy), computePolicyHash(withUndefined));
});
