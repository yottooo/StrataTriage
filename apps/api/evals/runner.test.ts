import { describe, expect, it } from 'vitest';
import { createMockModel } from '../src/llm/mock-model';
import { createTriageService } from '../src/triage/triage-service';
import { loadGoldenSet } from './golden-schema';
import { createRecordingLogger, runEvals } from './runner';
import { aggregate } from './scoring';

function mockService() {
  const { logger, records } = createRecordingLogger();
  const service = createTriageService({
    model: createMockModel({ chunkDelayMs: 0 }),
    provider: 'mock',
    modelId: 'mock-recorded',
    logger,
    timeoutMs: 2_000,
    maxRetries: 0,
    reviewThreshold: 0.6,
    crossCheck: true,
  });
  return { service, records };
}

describe('evals end to end (golden set through the mock pipeline)', () => {
  it('the committed golden set is valid and passes the safety gate', async () => {
    const golden = await loadGoldenSet();
    const { service, records } = mockService();
    const runs = await runEvals(golden.cases, { service, records, includePipeline: true });
    const card = aggregate(runs, 'mock-recorded');

    expect(card.gate.failures).toEqual([]);
    expect(card.quality.validated).toBe(card.quality.cases);
    expect(card.quality.unflaggedErrors).toBe(0);
    expect(card.pipeline).toEqual({ cases: 3, passed: 3 });
    // One feedback retry each for [simulate:invalid] and [simulate:invalid-always].
    expect(card.ops.feedbackRetries).toBe(2);
  });

  it('attributes model-call records to their case and can skip pipeline cases', async () => {
    const golden = await loadGoldenSet();
    const { service, records } = mockService();
    const runs = await runEvals(golden.cases, { service, records, includePipeline: false });

    expect(runs.every((r) => r.case.kind === 'quality')).toBe(true);
    for (const r of runs) {
      // classify and cross_check run in parallel, so their order varies.
      expect(r.outcome.calls.map((c) => c.task).sort()).toEqual(['classify', 'cross_check', 'cross_check', 'draft', 'summary']);
      expect(r.outcome.calls.every((c) => c.requestId === `eval-${r.case.id}`)).toBe(true);
    }
  });
});
