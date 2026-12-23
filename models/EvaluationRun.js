const mongoose = require('mongoose');

// Audit receipt for every decision evaluation (seed, draft test, or live JWT call)
const traceStepSchema = new mongoose.Schema(
  {
    step: Number,
    nodeId: String,
    nodeType: String,
    label: String,
    evaluation: Boolean,
    portTaken: String,
    details: String,
    nextNodeId: String
  },
  { _id: false }
);

const evaluationRunSchema = new mongoose.Schema(
  {
    policyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Policy', required: true, index: true },
    slug: { type: String, required: true, index: true },
    policyVersion: { type: Number, required: true },
    policyHash: { type: String, required: true },
    mode: { type: String, enum: ['live', 'draft', 'seed'], default: 'live' },
    inputPayload: { type: mongoose.Schema.Types.Mixed, required: true },
    outcome: { type: String, required: true },
    decisionStatus: { type: String, enum: ['APPROVED', 'ESCALATED', 'BLOCKED'], required: true },
    summary: { type: String, default: '' },
    trace: { type: [traceStepSchema], default: [] },
    reviewStatus: {
      type: String,
      enum: ['NOT_REQUIRED', 'PENDING', 'APPROVED', 'REJECTED'],
      default: 'NOT_REQUIRED'
    },
    reviewNote: { type: String, default: '' },
    reviewedBy: { type: String, default: null },
    reviewedAt: { type: Date, default: null },
    evaluatedBy: { type: String, default: 'anonymous' }
  },
  { timestamps: true }
);

module.exports = mongoose.model('EvaluationRun', evaluationRunSchema);
