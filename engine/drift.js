const { evaluatePolicyGraph } = require('./evaluator');

/**
 * Shadow-Mode Drift Simulator.
 * Replays historical input payloads across a baseline version and a candidate version
 * to report how many decisions flip and the exact first step where paths diverge.
 */

function firstDivergence(baseTrace = [], candTrace = []) {
  const len = Math.max(baseTrace.length, candTrace.length);
  for (let i = 0; i < len; i += 1) {
    const a = baseTrace[i];
    const b = candTrace[i];
    if (!a || !b || a.nodeId !== b.nodeId || a.portTaken !== b.portTaken) {
      return {
        step: i + 1,
        baselineNode: a?.label || 'Ended',
        baselinePort: a?.portTaken || '-',
        candidateNode: b?.label || 'Ended',
        candidatePort: b?.portTaken || '-'
      };
    }
  }
  return null;
}

function simulatePolicyDrift(baselineSnapshot, candidateSnapshot, historicalRuns = []) {
  const transitions = new Map();
  const cases = [];
  let unchangedCount = 0;
  let flippedCount = 0;
  let errorCount = 0;

  for (const run of historicalRuns) {
    const payload = run.inputPayload;
    let baseRes;
    let candRes;
    let error = null;

    try {
      baseRes = evaluatePolicyGraph(baselineSnapshot, payload);
    } catch (err) {
      error = `Baseline: ${err.message}`;
    }

    try {
      candRes = evaluatePolicyGraph(candidateSnapshot, payload);
    } catch (err) {
      error = error ? `${error}; Candidate: ${err.message}` : `Candidate: ${err.message}`;
    }

    if (error || !baseRes || !candRes) {
      errorCount += 1;
      cases.push({
        runId: String(run._id || run.id || cases.length + 1),
        inputPayload: payload,
        baselineOutcome: baseRes?.outcome || 'ERROR',
        candidateOutcome: candRes?.outcome || 'ERROR',
        flipped: true,
        error,
        firstDivergence: null,
        baselineTrace: baseRes?.trace || [],
        candidateTrace: candRes?.trace || []
      });
      continue;
    }

    const flipped = baseRes.outcome !== candRes.outcome;
    if (flipped) {
      flippedCount += 1;
      const key = `${baseRes.outcome} -> ${candRes.outcome}`;
      transitions.set(key, (transitions.get(key) || 0) + 1);
    } else {
      unchangedCount += 1;
    }

    cases.push({
      runId: String(run._id || run.id || cases.length + 1),
      inputPayload: payload,
      baselineOutcome: baseRes.outcome,
      candidateOutcome: candRes.outcome,
      flipped,
      error: null,
      firstDivergence: flipped ? firstDivergence(baseRes.trace, candRes.trace) : null,
      baselineTrace: baseRes.trace,
      candidateTrace: candRes.trace
    });
  }

  const totalReplayed = historicalRuns.length;
  const flipRatePercent = totalReplayed > 0 ? Number(((flippedCount / totalReplayed) * 100).toFixed(1)) : 0;

  return {
    totalReplayed,
    unchangedCount,
    flippedCount,
    errorCount,
    flipRatePercent,
    transitionMatrix: [...transitions.entries()]
      .map(([transition, count]) => {
        const [from, to] = transition.split(' -> ');
        return { from, to, count };
      })
      .sort((a, b) => b.count - a.count),
    cases
  };
}

module.exports = { simulatePolicyDrift };
