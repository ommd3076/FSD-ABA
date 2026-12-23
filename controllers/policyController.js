const Policy = require('../models/Policy');
const PolicyVersion = require('../models/PolicyVersion');
const EvaluationRun = require('../models/EvaluationRun');
const { compilePolicyGraph } = require('../engine/compiler');
const { computePolicyHash, evaluatePolicyGraph } = require('../engine/evaluator');
const { simulatePolicyDrift } = require('../engine/drift');

// [Exp 6] GET /api/policies — list all policies (with basic draft metadata)
async function listPolicies(req, res, next) {
  try {
    const policies = await Policy.find().sort({ createdAt: 1 });
    return res.status(200).json({ count: policies.length, policies });
  } catch (err) {
    return next(err);
  }
}

// [Exp 6] GET /api/policies/:slug — fetch one policy and its published version list
async function getPolicy(req, res, next) {
  try {
    const policy = await Policy.findOne({ slug: req.params.slug.toLowerCase() });
    if (!policy) {
      return res.status(404).json({ message: 'Policy not found.' });
    }
    const versions = await PolicyVersion.find({ policyId: policy._id })
      .sort({ versionNumber: -1 })
      .select('versionNumber sha256Hash notes publishedBy publishedAt compilerReport.summary');

    return res.status(200).json({ policy, versions });
  } catch (err) {
    return next(err);
  }
}

// [Exp 6] POST /api/policies — create a new policy draft (admin only)
async function createPolicy(req, res, next) {
  try {
    const payload = {
      name: req.body.name,
      slug: req.body.slug.toLowerCase(),
      description: req.body.description || '',
      fields: req.body.fields,
      nodes: req.body.nodes,
      edges: req.body.edges
    };
    const report = compilePolicyGraph(payload);
    const policy = await Policy.create({
      ...payload,
      lastCompileReport: report
    });

    return res.status(201).json({
      message: 'Policy created successfully.',
      policy,
      report
    });
  } catch (err) {
    return next(err);
  }
}

// [Exp 7] PUT /api/policies/:slug — update draft policy (admin only)
async function updatePolicy(req, res, next) {
  try {
    const slug = req.params.slug.toLowerCase();
    const existing = await Policy.findOne({ slug });
    if (!existing) {
      return res.status(404).json({ message: 'Policy not found.' });
    }

    const updatedData = {
      name: req.body.name ?? existing.name,
      description: req.body.description ?? existing.description,
      fields: req.body.fields ?? existing.fields,
      nodes: req.body.nodes ?? existing.nodes,
      edges: req.body.edges ?? existing.edges
    };
    const report = compilePolicyGraph(updatedData);

    const policy = await Policy.findOneAndUpdate(
      { slug },
      { ...updatedData, lastCompileReport: report },
      { new: true, runValidators: true }
    );

    return res.status(200).json({
      message: 'Policy updated successfully.',
      policy,
      report
    });
  } catch (err) {
    return next(err);
  }
}

// [Exp 7] DELETE /api/policies/:slug — delete policy, its versions, and runs (admin only)
async function deletePolicy(req, res, next) {
  try {
    const slug = req.params.slug.toLowerCase();
    const policy = await Policy.findOneAndDelete({ slug });
    if (!policy) {
      return res.status(404).json({ message: 'Policy not found.' });
    }

    await PolicyVersion.deleteMany({ policyId: policy._id });
    await EvaluationRun.deleteMany({ policyId: policy._id });

    return res.status(200).json({
      message: 'Policy and related versions/runs deleted successfully.',
      deletedSlug: policy.slug
    });
  } catch (err) {
    return next(err);
  }
}

// POST /api/policies/:slug/compile — run the 4-point static safety checker on draft
async function compilePolicy(req, res, next) {
  try {
    const policy = await Policy.findOne({ slug: req.params.slug.toLowerCase() });
    if (!policy) {
      return res.status(404).json({ message: 'Policy not found.' });
    }

    const graph = {
      slug: policy.slug,
      fields: req.body.fields || policy.fields,
      nodes: req.body.nodes || policy.nodes,
      edges: req.body.edges || policy.edges
    };
    const report = compilePolicyGraph(graph);
    const draftHash = computePolicyHash(graph);

    if (!req.body.nodes && !req.body.edges && !req.body.fields) {
      policy.lastCompileReport = report;
      await policy.save();
    }

    return res.status(200).json({ report, draftHash });
  } catch (err) {
    return next(err);
  }
}

// POST /api/policies/:slug/publish — freeze draft into an immutable PolicyVersion (admin only)
async function publishPolicy(req, res, next) {
  try {
    const policy = await Policy.findOne({ slug: req.params.slug.toLowerCase() });
    if (!policy) {
      return res.status(404).json({ message: 'Policy not found.' });
    }

    const snapshot = {
      slug: policy.slug,
      fields: policy.fields,
      nodes: policy.nodes,
      edges: policy.edges
    };
    const report = compilePolicyGraph(snapshot);

    if (!report.valid) {
      return res.status(422).json({
        message: 'Cannot publish policy: fix compiler FAIL checks first.',
        report
      });
    }

    const sha256Hash = computePolicyHash(snapshot);
    const nextVersion = policy.activeVersion + 1;

    const version = await PolicyVersion.create({
      policyId: policy._id,
      slug: policy.slug,
      name: policy.name,
      versionNumber: nextVersion,
      sha256Hash,
      fields: policy.fields,
      nodes: policy.nodes,
      edges: policy.edges,
      compilerReport: report,
      notes: req.body.notes || `Published v${nextVersion}`,
      publishedBy: req.actor.username
    });

    policy.activeVersion = nextVersion;
    policy.activeHash = sha256Hash;
    policy.lastCompileReport = report;
    await policy.save();

    return res.status(201).json({
      message: `Published v${nextVersion} successfully.`,
      version,
      activeVersion: nextVersion,
      activeHash: sha256Hash
    });
  } catch (err) {
    return next(err);
  }
}

// GET /api/policies/:slug/versions — list immutable snapshots
async function listVersions(req, res, next) {
  try {
    const policy = await Policy.findOne({ slug: req.params.slug.toLowerCase() });
    if (!policy) {
      return res.status(404).json({ message: 'Policy not found.' });
    }

    const versions = await PolicyVersion.find({ policyId: policy._id }).sort({ versionNumber: -1 });
    return res.status(200).json({ versions });
  } catch (err) {
    return next(err);
  }
}

// POST /api/policies/:slug/test — dry-run draft graph (no DB receipt or optional save)
async function testDraft(req, res, next) {
  try {
    const policy = await Policy.findOne({ slug: req.params.slug.toLowerCase() });
    if (!policy) {
      return res.status(404).json({ message: 'Policy not found.' });
    }

    const snapshot = {
      slug: policy.slug,
      fields: policy.fields,
      nodes: policy.nodes,
      edges: policy.edges
    };
    const result = evaluatePolicyGraph(snapshot, req.body.input);
    const hash = computePolicyHash(snapshot);

    return res.status(200).json({
      mode: 'draft',
      slug: policy.slug,
      version: `draft (after v${policy.activeVersion})`,
      policyHash: hash,
      ...result
    });
  } catch (err) {
    return next(err);
  }
}

// POST /api/policies/:slug/drift — compare baseline vs candidate ('draft' or version number)
async function simulateDrift(req, res, next) {
  try {
    const policy = await Policy.findOne({ slug: req.params.slug.toLowerCase() });
    if (!policy) {
      return res.status(404).json({ message: 'Policy not found.' });
    }

    const baselineParam = req.body.baseline ?? policy.activeVersion;
    const candidateParam = req.body.candidate ?? 'draft';

    const resolveSnapshot = async (ref) => {
      if (ref === 'draft') {
        return {
          label: 'Current Draft',
          snapshot: { slug: policy.slug, fields: policy.fields, nodes: policy.nodes, edges: policy.edges }
        };
      }
      const num = Number(ref);
      const ver = await PolicyVersion.findOne({ policyId: policy._id, versionNumber: num });
      if (!ver) return null;
      return {
        label: `v${ver.versionNumber}`,
        snapshot: { slug: ver.slug, fields: ver.fields, nodes: ver.nodes, edges: ver.edges }
      };
    };

    const baseline = await resolveSnapshot(baselineParam);
    const candidate = await resolveSnapshot(candidateParam);
    if (!baseline || !candidate) {
      return res.status(404).json({ message: 'Requested policy version not found.' });
    }

    const historicalRuns = await EvaluationRun.find({ policyId: policy._id })
      .sort({ createdAt: -1 })
      .limit(100);

    const drift = simulatePolicyDrift(baseline.snapshot, candidate.snapshot, historicalRuns);

    return res.status(200).json({
      slug: policy.slug,
      baseline: baseline.label,
      candidate: candidate.label,
      ...drift
    });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  listPolicies,
  getPolicy,
  createPolicy,
  updatePolicy,
  deletePolicy,
  compilePolicy,
  publishPolicy,
  listVersions,
  testDraft,
  simulateDrift
};
