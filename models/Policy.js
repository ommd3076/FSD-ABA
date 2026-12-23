const mongoose = require('mongoose');

// [Exp 6 & Exp 7] Editable draft Policy Graph
const fieldSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    type: { type: String, enum: ['number', 'boolean', 'enum', 'string'], required: true },
    required: { type: Boolean, default: true },
    enumValues: { type: [String], default: [] },
    description: { type: String, default: '' }
  },
  { _id: false }
);

const nodeSchema = new mongoose.Schema(
  {
    id: { type: String, required: true },
    type: { type: String, enum: ['start', 'condition', 'logic_group', 'outcome'], required: true },
    label: { type: String, required: true },
    position: {
      x: { type: Number, default: 0 },
      y: { type: Number, default: 0 }
    },
    config: { type: mongoose.Schema.Types.Mixed, default: {} }
  },
  { _id: false }
);

const edgeSchema = new mongoose.Schema(
  {
    id: { type: String, required: true },
    source: { type: String, required: true },
    target: { type: String, required: true },
    port: { type: String, enum: ['next', 'true', 'false'], required: true }
  },
  { _id: false }
);

const policySchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
    description: { type: String, default: '' },
    fields: { type: [fieldSchema], default: [] },
    nodes: { type: [nodeSchema], default: [] },
    edges: { type: [edgeSchema], default: [] },
    activeVersion: { type: Number, default: 0 },
    activeHash: { type: String, default: null },
    lastCompileReport: { type: mongoose.Schema.Types.Mixed, default: null }
  },
  { timestamps: true }
);

module.exports = mongoose.model('Policy', policySchema);
