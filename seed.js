const bcrypt = require('bcrypt');
const { connectDB } = require('./config/db');
const User = require('./models/User');
const Policy = require('./models/Policy');
const PolicyVersion = require('./models/PolicyVersion');
const EvaluationRun = require('./models/EvaluationRun');
const { compilePolicyGraph } = require('./engine/compiler');
const { computePolicyHash, evaluatePolicyGraph } = require('./engine/evaluator');

function buildTreasuryV1() {
  return {
    name: 'Cross-Border Treasury & AML Wire',
    slug: 'treasury-aml-wire',
    description: 'Deterministic screening for wire transfers (inspired by ommd3076/rulecanvas).',
    fields: [
      { name: 'amount_usd', type: 'number', required: true, description: 'Wire transfer amount in USD' },
      { name: 'kyc_tier', type: 'enum', required: true, enumValues: ['TIER_1', 'TIER_2', 'TIER_3'], description: 'Customer KYC level' },
      { name: 'velocity_24h', type: 'number', required: true, description: 'Transfers sent in last 24h' },
      { name: 'sanction_match', type: 'boolean', required: true, description: 'Watchlist hit flag' },
      { name: 'jurisdiction_risk', type: 'enum', required: true, enumValues: ['LOW', 'MEDIUM', 'HIGH'], description: 'Country risk rating' }
    ],
    nodes: [
      { id: 'start', type: 'start', label: 'Wire Ingress', position: { x: 20, y: 170 }, config: {} },
      {
        id: 'rule_sanction',
        type: 'condition',
        label: 'Watchlist Hit?',
        position: { x: 190, y: 170 },
        config: { field: 'sanction_match', operator: 'eq', value: true }
      },
      {
        id: 'out_block',
        type: 'outcome',
        label: 'Block Regulatory',
        position: { x: 400, y: 30 },
        config: {
          outcomeCode: 'BLOCK_REGULATORY',
          decisionStatus: 'BLOCKED',
          requiresReview: false,
          summary: 'Hard block triggered by watchlist match.'
        }
      },
      {
        id: 'logic_risk',
        type: 'logic_group',
        label: 'High Risk or Velocity',
        position: { x: 400, y: 210 },
        config: {
          combinator: 'OR',
          conditions: [
            { field: 'jurisdiction_risk', operator: 'eq', value: 'HIGH' },
            { field: 'velocity_24h', operator: 'gte', value: 10 }
          ]
        }
      },
      {
        id: 'rule_amount',
        type: 'condition',
        label: 'Large Wire >= 50k',
        position: { x: 630, y: 260 },
        config: { field: 'amount_usd', operator: 'gte', value: 50000 }
      },
      {
        id: 'rule_kyc',
        type: 'condition',
        label: 'KYC Tier 3?',
        position: { x: 840, y: 190 },
        config: { field: 'kyc_tier', operator: 'eq', value: 'TIER_3' }
      },
      {
        id: 'out_hold',
        type: 'outcome',
        label: 'Hold Compliance',
        position: { x: 840, y: 40 },
        config: {
          outcomeCode: 'HOLD_COMPLIANCE',
          decisionStatus: 'ESCALATED',
          requiresReview: true,
          summary: 'Escalated to compliance review queue.'
        }
      },
      {
        id: 'out_clear',
        type: 'outcome',
        label: 'Clear Instant',
        position: { x: 1040, y: 260 },
        config: {
          outcomeCode: 'CLEAR_INSTANT',
          decisionStatus: 'APPROVED',
          requiresReview: false,
          summary: 'Cleared for immediate settlement.'
        }
      }
    ],
    edges: [
      { id: 'e1', source: 'start', target: 'rule_sanction', port: 'next' },
      { id: 'e2', source: 'rule_sanction', target: 'out_block', port: 'true' },
      { id: 'e3', source: 'rule_sanction', target: 'logic_risk', port: 'false' },
      { id: 'e4', source: 'logic_risk', target: 'out_hold', port: 'true' },
      { id: 'e5', source: 'logic_risk', target: 'rule_amount', port: 'false' },
      { id: 'e6', source: 'rule_amount', target: 'rule_kyc', port: 'true' },
      { id: 'e7', source: 'rule_amount', target: 'out_clear', port: 'false' },
      { id: 'e8', source: 'rule_kyc', target: 'out_clear', port: 'true' },
      { id: 'e9', source: 'rule_kyc', target: 'out_hold', port: 'false' }
    ]
  };
}

function buildTreasuryDraft(v1) {
  const draft = structuredClone(v1);
  // Stricter draft thresholds so Drift Lab immediately demonstrates flipped decisions vs v1
  draft.nodes = draft.nodes.map((node) => {
    if (node.id === 'logic_risk') {
      return {
        ...node,
        config: {
          combinator: 'OR',
          conditions: [
            { field: 'jurisdiction_risk', operator: 'eq', value: 'HIGH' },
            { field: 'velocity_24h', operator: 'gte', value: 6 }
          ]
        }
      };
    }
    if (node.id === 'rule_amount') {
      return {
        ...node,
        label: 'Large Wire >= 25k',
        config: { field: 'amount_usd', operator: 'gte', value: 25000 }
      };
    }
    return node;
  });
  return draft;
}

function buildFreightV1() {
  return {
    name: 'Parametric Freight Insurance Claim',
    slug: 'freight-parametric-claim',
    description: 'Automated delay-claim adjudication using sensor verification and policy history.',
    fields: [
      { name: 'claim_usd', type: 'number', required: true, description: 'Claim payout amount in USD' },
      { name: 'delay_hours', type: 'number', required: true, description: 'Observed shipment delay in hours' },
      { name: 'sensor_verified', type: 'boolean', required: true, description: 'IoT telemetry confirmed delay' },
      { name: 'policy_active_days', type: 'number', required: true, description: 'Days since policy activation' },
      { name: 'prior_claims', type: 'number', required: true, description: 'Claims filed in past 12 months' }
    ],
    nodes: [
      { id: 'start', type: 'start', label: 'Claim Intake', position: { x: 20, y: 160 }, config: {} },
      {
        id: 'rule_waiting',
        type: 'condition',
        label: 'Active < 30 days?',
        position: { x: 200, y: 160 },
        config: { field: 'policy_active_days', operator: 'lt', value: 30 }
      },
      {
        id: 'rule_delay',
        type: 'condition',
        label: 'Delay < 12h?',
        position: { x: 420, y: 220 },
        config: { field: 'delay_hours', operator: 'lt', value: 12 }
      },
      {
        id: 'out_deny',
        type: 'outcome',
        label: 'Deny Claim',
        position: { x: 420, y: 40 },
        config: {
          outcomeCode: 'DENY_CLAIM',
          decisionStatus: 'BLOCKED',
          requiresReview: false,
          summary: 'Ineligible due to waiting period or sub-trigger delay.'
        }
      },
      {
        id: 'logic_settle',
        type: 'logic_group',
        label: 'Auto-Settle Checks',
        position: { x: 660, y: 220 },
        config: {
          combinator: 'AND',
          conditions: [
            { field: 'sensor_verified', operator: 'eq', value: true },
            { field: 'claim_usd', operator: 'lte', value: 15000 },
            { field: 'prior_claims', operator: 'lte', value: 2 }
          ]
        }
      },
      {
        id: 'out_settle',
        type: 'outcome',
        label: 'Auto Settle',
        position: { x: 920, y: 120 },
        config: {
          outcomeCode: 'AUTO_SETTLE',
          decisionStatus: 'APPROVED',
          requiresReview: false,
          summary: 'Instant parametric payout authorized.'
        }
      },
      {
        id: 'out_escalate',
        type: 'outcome',
        label: 'Audit Escalate',
        position: { x: 920, y: 280 },
        config: {
          outcomeCode: 'AUDIT_ESCALATE',
          decisionStatus: 'ESCALATED',
          requiresReview: true,
          summary: 'Routed to adjuster for manual verification.'
        }
      }
    ],
    edges: [
      { id: 'f1', source: 'start', target: 'rule_waiting', port: 'next' },
      { id: 'f2', source: 'rule_waiting', target: 'out_deny', port: 'true' },
      { id: 'f3', source: 'rule_waiting', target: 'rule_delay', port: 'false' },
      { id: 'f4', source: 'rule_delay', target: 'out_deny', port: 'true' },
      { id: 'f5', source: 'rule_delay', target: 'logic_settle', port: 'false' },
      { id: 'f6', source: 'logic_settle', target: 'out_settle', port: 'true' },
      { id: 'f7', source: 'logic_settle', target: 'out_escalate', port: 'false' }
    ]
  };
}

function buildFreightDraft(v1) {
  const draft = structuredClone(v1);
  draft.nodes = draft.nodes.map((node) => {
    if (node.id === 'rule_delay') {
      return { ...node, label: 'Delay < 18h?', config: { field: 'delay_hours', operator: 'lt', value: 18 } };
    }
    if (node.id === 'logic_settle') {
      return {
        ...node,
        config: {
          combinator: 'AND',
          conditions: [
            { field: 'sensor_verified', operator: 'eq', value: true },
            { field: 'claim_usd', operator: 'lte', value: 10000 },
            { field: 'prior_claims', operator: 'lte', value: 2 }
          ]
        }
      };
    }
    return node;
  });
  return draft;
}

const treasurySamples = [
  { amount_usd: 12000, kyc_tier: 'TIER_2', velocity_24h: 2, sanction_match: false, jurisdiction_risk: 'LOW' },
  { amount_usd: 34500, kyc_tier: 'TIER_2', velocity_24h: 3, sanction_match: false, jurisdiction_risk: 'LOW' },
  { amount_usd: 42000, kyc_tier: 'TIER_1', velocity_24h: 4, sanction_match: false, jurisdiction_risk: 'MEDIUM' },
  { amount_usd: 18000, kyc_tier: 'TIER_2', velocity_24h: 7, sanction_match: false, jurisdiction_risk: 'LOW' },
  { amount_usd: 75000, kyc_tier: 'TIER_3', velocity_24h: 2, sanction_match: false, jurisdiction_risk: 'LOW' },
  { amount_usd: 82000, kyc_tier: 'TIER_2', velocity_24h: 3, sanction_match: false, jurisdiction_risk: 'MEDIUM' },
  { amount_usd: 9500, kyc_tier: 'TIER_1', velocity_24h: 1, sanction_match: true, jurisdiction_risk: 'LOW' },
  { amount_usd: 29000, kyc_tier: 'TIER_1', velocity_24h: 2, sanction_match: false, jurisdiction_risk: 'LOW' },
  { amount_usd: 14000, kyc_tier: 'TIER_2', velocity_24h: 11, sanction_match: false, jurisdiction_risk: 'MEDIUM' },
  { amount_usd: 6400, kyc_tier: 'TIER_3', velocity_24h: 1, sanction_match: false, jurisdiction_risk: 'HIGH' },
  { amount_usd: 48500, kyc_tier: 'TIER_2', velocity_24h: 5, sanction_match: false, jurisdiction_risk: 'MEDIUM' },
  { amount_usd: 5200, kyc_tier: 'TIER_2', velocity_24h: 1, sanction_match: false, jurisdiction_risk: 'LOW' }
];

const freightSamples = [
  { claim_usd: 8500, delay_hours: 15, sensor_verified: true, policy_active_days: 120, prior_claims: 1 },
  { claim_usd: 12500, delay_hours: 24, sensor_verified: true, policy_active_days: 90, prior_claims: 0 },
  { claim_usd: 6000, delay_hours: 8, sensor_verified: true, policy_active_days: 200, prior_claims: 0 },
  { claim_usd: 18000, delay_hours: 30, sensor_verified: true, policy_active_days: 150, prior_claims: 1 },
  { claim_usd: 7000, delay_hours: 20, sensor_verified: true, policy_active_days: 15, prior_claims: 0 },
  { claim_usd: 9500, delay_hours: 22, sensor_verified: false, policy_active_days: 110, prior_claims: 1 }
];

async function seedPolicy(v1Data, draftData, samplePayloads) {
  const v1Report = compilePolicyGraph(v1Data);
  const v1Hash = computePolicyHash(v1Data);
  const draftReport = compilePolicyGraph(draftData);

  const policy = await Policy.create({
    ...draftData,
    activeVersion: 1,
    activeHash: v1Hash,
    lastCompileReport: draftReport
  });

  await PolicyVersion.create({
    policyId: policy._id,
    slug: v1Data.slug,
    name: v1Data.name,
    versionNumber: 1,
    sha256Hash: v1Hash,
    fields: v1Data.fields,
    nodes: v1Data.nodes,
    edges: v1Data.edges,
    compilerReport: v1Report,
    notes: 'Initial published baseline v1',
    publishedBy: 'admin'
  });

  const runs = samplePayloads.map((inputPayload) => {
    const res = evaluatePolicyGraph(v1Data, inputPayload);
    return {
      policyId: policy._id,
      slug: v1Data.slug,
      policyVersion: 1,
      policyHash: v1Hash,
      mode: 'seed',
      inputPayload,
      outcome: res.outcome,
      decisionStatus: res.decisionStatus,
      summary: res.summary,
      trace: res.trace,
      reviewStatus: res.requiresReview ? 'PENDING' : 'NOT_REQUIRED',
      evaluatedBy: 'seed'
    };
  });
  await EvaluationRun.insertMany(runs);
}

async function seedIfEmpty() {
  const userCount = await User.countDocuments();
  if (userCount === 0) {
    const adminPassword = await bcrypt.hash('admin123', 10);
    const userPassword = await bcrypt.hash('student123', 10);
    await User.insertMany([
      { username: 'admin', password: adminPassword, role: 'admin' },
      { username: 'student', password: userPassword, role: 'user' }
    ]);
    console.log('Seeded users: admin / admin123 (admin), student / student123 (user)');
  }

  const policyCount = await Policy.countDocuments();
  if (policyCount === 0) {
    const tV1 = buildTreasuryV1();
    await seedPolicy(tV1, buildTreasuryDraft(tV1), treasurySamples);
    const fV1 = buildFreightV1();
    await seedPolicy(fV1, buildFreightDraft(fV1), freightSamples);
    console.log('Seeded policies: treasury-aml-wire (12 runs), freight-parametric-claim (6 runs)');
  }
}

if (require.main === module) {
  connectDB()
    .then(seedIfEmpty)
    .then(() => {
      console.log('Seed complete.');
      process.exit(0);
    })
    .catch((err) => {
      console.error('Seed failed:', err);
      process.exit(1);
    });
}

module.exports = { seedIfEmpty };
