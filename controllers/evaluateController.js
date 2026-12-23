const Policy = require('../models/Policy');
const PolicyVersion = require('../models/PolicyVersion');
const EvaluationRun = require('../models/EvaluationRun');
const { evaluatePolicyGraph } = require('../engine/evaluator');

// [Exp 12] POST /api/evaluate/:slug — stateless JWT evaluation against published version
async function evaluatePolicy(req, res, next) {
  try {
    const slug = req.params.slug.toLowerCase();
    const policy = await Policy.findOne({ slug });
    if (!policy) {
      return res.status(404).json({ message: 'Policy not found.' });
    }
    if (policy.activeVersion < 1) {
      return res.status(409).json({ message: 'Policy has no published version yet. Publish it first.' });
    }

    const version = await PolicyVersion.findOne({
      policyId: policy._id,
      versionNumber: policy.activeVersion
    });
    if (!version) {
      return res.status(404).json({ message: 'Published version snapshot missing.' });
    }

    const result = evaluatePolicyGraph(version, req.body.input);

    const run = await EvaluationRun.create({
      policyId: policy._id,
      slug: policy.slug,
      policyVersion: version.versionNumber,
      policyHash: version.sha256Hash,
      mode: 'live',
      inputPayload: req.body.input,
      outcome: result.outcome,
      decisionStatus: result.decisionStatus,
      summary: result.summary,
      trace: result.trace,
      reviewStatus: result.requiresReview ? 'PENDING' : 'NOT_REQUIRED',
      evaluatedBy: req.jwtUser.username
    });

    return res.status(200).json({
      message: 'Evaluation completed.',
      runId: run._id.toString(),
      slug: policy.slug,
      version: version.versionNumber,
      policyHash: version.sha256Hash,
      evaluatedBy: req.jwtUser.username,
      reviewStatus: run.reviewStatus,
      ...result
    });
  } catch (err) {
    return next(err);
  }
}

// [Exp 6] GET /api/runs — list decision receipts with optional query filters
async function listRuns(req, res, next) {
  try {
    const filter = {};
    if (req.query.slug) filter.slug = String(req.query.slug).toLowerCase();
    if (req.query.status) filter.decisionStatus = String(req.query.status).toUpperCase();
    if (req.query.reviewStatus) filter.reviewStatus = String(req.query.reviewStatus).toUpperCase();

    const runs = await EvaluationRun.find(filter).sort({ createdAt: -1 }).limit(100);
    return res.status(200).json({ count: runs.length, runs });
  } catch (err) {
    return next(err);
  }
}

// [Exp 7 & Exp 10] PUT /api/runs/:id/review — admin adjudicates an escalated run
async function reviewRun(req, res, next) {
  try {
    const run = await EvaluationRun.findById(req.params.id);
    if (!run) {
      return res.status(404).json({ message: 'Evaluation run not found.' });
    }
    if (run.reviewStatus !== 'PENDING') {
      return res.status(409).json({
        message: `Run is not pending review (current status: ${run.reviewStatus}).`
      });
    }

    run.reviewStatus = req.body.decision;
    run.reviewNote = req.body.note || '';
    run.reviewedBy = req.actor.username;
    run.reviewedAt = new Date();
    await run.save();

    return res.status(200).json({
      message: `Case ${req.body.decision.toLowerCase()} by ${req.actor.username}.`,
      run
    });
  } catch (err) {
    return next(err);
  }
}

module.exports = { evaluatePolicy, listRuns, reviewRun };
