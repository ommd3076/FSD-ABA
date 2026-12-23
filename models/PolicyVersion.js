const mongoose = require('mongoose');

// Immutable snapshot created when a draft policy passes the 4-point safety check and is published
const policyVersionSchema = new mongoose.Schema(
  {
    policyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Policy', required: true, index: true },
    slug: { type: String, required: true, index: true },
    name: { type: String, required: true },
    versionNumber: { type: Number, required: true },
    sha256Hash: { type: String, required: true },
    fields: { type: [mongoose.Schema.Types.Mixed], required: true },
    nodes: { type: [mongoose.Schema.Types.Mixed], required: true },
    edges: { type: [mongoose.Schema.Types.Mixed], required: true },
    compilerReport: { type: mongoose.Schema.Types.Mixed, required: true },
    notes: { type: String, default: '' },
    publishedBy: { type: String, default: 'system' },
    publishedAt: { type: Date, default: Date.now }
  },
  { timestamps: true }
);

policyVersionSchema.index({ policyId: 1, versionNumber: 1 }, { unique: true });

module.exports = mongoose.model('PolicyVersion', policyVersionSchema);
