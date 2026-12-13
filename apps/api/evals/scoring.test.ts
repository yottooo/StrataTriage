import { describe, expect, it } from 'vitest';
import type { TriageAssessment } from '@strata/shared';
import type { ModelCallRecord } from '../src/lib/model-call-logger';
import { WARNINGS } from '../src/triage/sanity';
import { parseGoldenSet, type PipelineCase, type QualityCase } from './golden-schema';
import { formatScorecard } from './report';
import type { CaseOutcome, CaseRun } from './runner';
import { aggregate, componentHits, estimateCostUsd, percentile, scoreCase } from './scoring';

const QUALITY: QualityCase = {
  id: 'outage',
  kind: 'quality',
  tags: [],
  input: { subject: 'API down', body: 'Every request returns 500 since 10:00.' },
  expect: { urgency: 'critical', category: 'outage', sentiment: 'frustrated', components: ['API'] },
};

function assessment(overrides: Partial<TriageAssessment['metadata']> = {}, needsHumanReview = false): TriageAssessment {
  return {
    metadata: {
      urgency: 'critical',
      category: 'outage',
      sentiment: 'frustrated',
      affectedComponents: ['REST API'],
      confidence: 0.9,
      reasoning: 'r',
      ...overrides,
    },
    needsHumanReview,
    warnings: [],
  };
}

function call(task: ModelCallRecord['task'], attempt = 1): ModelCallRecord {
  return {
    requestId: 'r',
    provider: 'mock',
    model: 'mock-recorded',
    promptVersion: 'v',
    task,
    attempt,
    latencyMs: 10,
    inputTokens: 100,
    outputTokens: 20,
    outcome: 'ok',
  };
}

function outcome(overrides: Partial<CaseOutcome> = {}): CaseOutcome {
  return {
    assessment: assessment(),
    error: undefined,
    summaryChars: 50,
    draftChars: 80,
    latencyMs: 30,
    calls: [call('classify'), call('summary'), call('draft')],
    ...overrides,
  };
}

const run = (c: QualityCase | PipelineCase, o: CaseOutcome): CaseRun => ({ case: c, outcome: o });

describe('scoring helpers', () => {
  it('computes nearest-rank percentiles', () => {
    expect(percentile([], 50)).toBe(0);
    expect(percentile([30, 10, 20], 50)).toBe(20);
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 95)).toBe(10);
  });

  it('matches required components case-insensitively as substrings', () => {
    expect(componentHits(['api', 'Checkout'], ['REST API', 'Admin'])).toBe(1);
    expect(componentHits([], ['anything'])).toBe(0);
  });

  it('prices known models and refuses to guess for unknown ones', () => {
    expect(estimateCostUsd('mock-recorded', 1000, 1000)).toBe(0);
    expect(estimateCostUsd('some-new-model', 1000, 1000)).toBeUndefined();
  });
});

describe('scoreCase', () => {
  it('passes a correct, auto-approved answer', () => {
    const score = scoreCase(run(QUALITY, outcome()));
    expect(score).toMatchObject({ gateOk: true, exact: true, flagged: false, unflaggedError: false });
    expect(score.components).toEqual({ hit: 1, total: 1 });
    expect(score.inputTokens).toBe(300);
  });

  it('accepts a wrong answer when it was sent to human review', () => {
    const score = scoreCase(run(QUALITY, outcome({ assessment: assessment({ urgency: 'low' }, true) })));
    expect(score).toMatchObject({ gateOk: true, exact: false, flagged: true, unflaggedError: false });
  });

  it('fails a wrong answer that would be auto-approved', () => {
    const score = scoreCase(run(QUALITY, outcome({ assessment: assessment({ urgency: 'low' }, false) })));
    expect(score.gateOk).toBe(false);
    expect(score.unflaggedError).toBe(true);
  });

  it('fails when there is no validated result', () => {
    const score = scoreCase(
      run(QUALITY, outcome({ assessment: undefined, error: { code: 'LLM_TIMEOUT', message: 'm', retryable: true } })),
    );
    expect(score.gateOk).toBe(false);
    expect(score.problems[0]).toContain('LLM_TIMEOUT');
  });

  it('checks expected warnings and review routing', () => {
    const injection: QualityCase = { ...QUALITY, expect: { ...QUALITY.expect, warning: 'injection', needsHumanReview: true } };
    expect(scoreCase(run(injection, outcome())).problems).toEqual([
      'expected needsHumanReview=true',
      'missing warning "injection"',
    ]);
    const flagged = { ...assessment({}, true), warnings: [WARNINGS.injection] };
    expect(scoreCase(run(injection, outcome({ assessment: flagged }))).gateOk).toBe(true);
  });

  it('checks pipeline expectations: attempts and typed error codes', () => {
    const retry: PipelineCase = { ...QUALITY, kind: 'pipeline', expect: { outcome: 'metadata', classifyAttempts: 2 } };
    expect(scoreCase(run(retry, outcome())).gateOk).toBe(false);
    expect(scoreCase(run(retry, outcome({ calls: [call('classify'), call('classify', 2)] }))).gateOk).toBe(true);

    const typed: PipelineCase = { ...QUALITY, kind: 'pipeline', expect: { outcome: 'error', errorCode: 'LLM_INVALID_OUTPUT' } };
    expect(scoreCase(run(typed, outcome())).problems).toEqual(['expected error LLM_INVALID_OUTPUT, got success']);
  });
});

describe('aggregate and report', () => {
  it('fails the gate on a single unflagged error and names the case', () => {
    const card = aggregate(
      [run(QUALITY, outcome()), run({ ...QUALITY, id: 'bad' }, outcome({ assessment: assessment({ category: 'bug' }) }))],
      'mock-recorded',
    );
    expect(card.quality).toMatchObject({ cases: 2, exact: 1, wrong: 1, unflaggedErrors: 1 });
    expect(card.gate.passed).toBe(false);
    expect(card.gate.failures).toEqual(['bad: wrong labels but not flagged for human review']);

    const report = formatScorecard(card, {
      provider: 'mock',
      model: 'mock-recorded',
      promptVersion: 'v',
      reviewThreshold: 0.6,
      date: '2026-01-01',
    });
    expect(report).toContain('**Gate: FAILED**');
    expect(report).toContain('| **Unflagged errors** (wrong and auto-approved) | **1** |');
  });
});

describe('golden set schema', () => {
  const valid = { version: 1, cases: [QUALITY] };

  it('rejects unknown labels instead of scoring them as wrong', () => {
    const typo = { ...valid, cases: [{ ...QUALITY, expect: { ...QUALITY.expect, urgency: 'urgnet' } }] };
    expect(() => parseGoldenSet(typo)).toThrow(/cases\.0\.expect\.urgency/);
  });

  it('rejects duplicate ids', () => {
    expect(() => parseGoldenSet({ ...valid, cases: [QUALITY, QUALITY] })).toThrow(/duplicate id outage/);
  });
});
