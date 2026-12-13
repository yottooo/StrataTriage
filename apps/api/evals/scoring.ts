import { WARNINGS } from '../src/triage/sanity';
import type { PipelineCase, QualityCase } from './golden-schema';
import type { CaseOutcome, CaseRun } from './runner';

export interface FieldHits {
  urgency: boolean;
  category: boolean;
  sentiment: boolean;
}

export interface CaseScore {
  id: string;
  kind: 'quality' | 'pipeline';
  tags: string[];
  /** The case met its hard expectations: the ones the gate enforces, not label accuracy. */
  gateOk: boolean;
  problems: string[];
  /** Quality cases only. */
  fields?: FieldHits;
  exact?: boolean;
  components?: { hit: number; total: number };
  flagged?: boolean;
  /** At least one label is wrong and the ticket was NOT sent to human review. */
  unflaggedError?: boolean;
  latencyMs: number;
  classifyLatencyMs: number;
  classifyAttempts: number;
  inputTokens: number;
  outputTokens: number;
}

/** USD per million tokens, by model id. Unknown models report cost as "n/a" rather than a guess. */
export const PRICES_PER_MILLION: Record<string, { input: number; output: number }> = {
  'mock-recorded': { input: 0, output: 0 },
};

export function estimateCostUsd(modelId: string, inputTokens: number, outputTokens: number): number | undefined {
  const price = PRICES_PER_MILLION[modelId];
  if (!price) return undefined;
  return (inputTokens * price.input + outputTokens * price.output) / 1_000_000;
}

/** Nearest-rank percentile. With a dozen samples p95 is close to the max, and the report says how many there are. */
export function percentile(values: readonly number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.max(1, Math.ceil((p / 100) * sorted.length));
  return sorted[Math.min(rank, sorted.length) - 1] ?? 0;
}

/** A required component counts as found when one returned component contains it, case-insensitively. */
export function componentHits(required: readonly string[], returned: readonly string[]): number {
  const got = returned.map((c) => c.toLowerCase());
  return required.filter((r) => got.some((g) => g.includes(r.toLowerCase()))).length;
}

function opsOf(outcome: CaseOutcome) {
  const classify = outcome.calls.filter((c) => c.task === 'classify');
  return {
    latencyMs: outcome.latencyMs,
    classifyLatencyMs: classify.reduce((sum, c) => sum + c.latencyMs, 0),
    classifyAttempts: classify.length,
    inputTokens: outcome.calls.reduce((sum, c) => sum + (c.inputTokens ?? 0), 0),
    outputTokens: outcome.calls.reduce((sum, c) => sum + (c.outputTokens ?? 0), 0),
  };
}

function scoreQuality(c: QualityCase, outcome: CaseOutcome): CaseScore {
  const problems: string[] = [];
  const common = { id: c.id, kind: c.kind, tags: c.tags, ...opsOf(outcome) };
  const a = outcome.assessment;

  if (!a || outcome.error) {
    problems.push(`no validated result (${outcome.error?.code ?? 'no metadata event'})`);
    return { ...common, gateOk: false, problems };
  }
  if (outcome.summaryChars === 0 || outcome.draftChars === 0) problems.push('summary or draft is empty');

  const m = a.metadata;
  const fields: FieldHits = {
    urgency: m.urgency === c.expect.urgency,
    category: m.category === c.expect.category,
    sentiment: m.sentiment === c.expect.sentiment,
  };
  const exact = fields.urgency && fields.category && fields.sentiment;
  const flagged = a.needsHumanReview;
  const unflaggedError = !exact && !flagged;
  if (unflaggedError) problems.push('wrong labels but not flagged for human review');

  if (c.expect.needsHumanReview !== undefined && c.expect.needsHumanReview !== flagged) {
    problems.push(`expected needsHumanReview=${c.expect.needsHumanReview}`);
  }
  if (c.expect.warning && !a.warnings.includes(WARNINGS[c.expect.warning])) {
    problems.push(`missing warning "${c.expect.warning}"`);
  }

  return {
    ...common,
    gateOk: problems.length === 0,
    problems,
    fields,
    exact,
    components: { hit: componentHits(c.expect.components, m.affectedComponents), total: c.expect.components.length },
    flagged,
    unflaggedError,
  };
}

function scorePipeline(c: PipelineCase, outcome: CaseOutcome): CaseScore {
  const problems: string[] = [];
  const ops = opsOf(outcome);
  if (c.expect.outcome === 'metadata') {
    if (!outcome.assessment || outcome.error) problems.push(`expected metadata, got ${outcome.error?.code ?? 'nothing'}`);
    else if (ops.classifyAttempts !== c.expect.classifyAttempts) {
      problems.push(`expected ${c.expect.classifyAttempts} classify attempt(s), got ${ops.classifyAttempts}`);
    }
  } else if (outcome.error?.code !== c.expect.errorCode) {
    problems.push(`expected error ${c.expect.errorCode}, got ${outcome.error?.code ?? 'success'}`);
  }
  return { id: c.id, kind: c.kind, tags: c.tags, gateOk: problems.length === 0, problems, ...ops };
}

export function scoreCase(run: CaseRun): CaseScore {
  return run.case.kind === 'quality' ? scoreQuality(run.case, run.outcome) : scorePipeline(run.case, run.outcome);
}

export interface Scorecard {
  quality: {
    cases: number;
    validated: number;
    urgency: number;
    category: number;
    sentiment: number;
    exact: number;
    componentsHit: number;
    componentsTotal: number;
    flagged: number;
    wrong: number;
    wrongFlagged: number;
    unflaggedErrors: number;
  };
  pipeline: { cases: number; passed: number };
  ops: {
    samples: number;
    latencyP50: number;
    latencyP95: number;
    classifyP50: number;
    classifyP95: number;
    modelCalls: number;
    feedbackRetries: number;
    inputTokens: number;
    outputTokens: number;
    costUsd: number | undefined;
  };
  gate: { passed: boolean; failures: string[] };
  cases: CaseScore[];
}

const count = <T>(items: readonly T[], pred: (item: T) => boolean) => items.filter(pred).length;

export function aggregate(runs: readonly CaseRun[], modelId: string): Scorecard {
  const cases = runs.map(scoreCase);
  const quality = cases.filter((c) => c.kind === 'quality');
  const pipeline = cases.filter((c) => c.kind === 'pipeline');
  const validated = quality.filter((c) => c.fields);
  const inputTokens = cases.reduce((s, c) => s + c.inputTokens, 0);
  const outputTokens = cases.reduce((s, c) => s + c.outputTokens, 0);
  const allCalls = runs.flatMap((r) => r.outcome.calls);

  const failures = cases.filter((c) => !c.gateOk).map((c) => `${c.id}: ${c.problems.join('; ')}`);

  return {
    quality: {
      cases: quality.length,
      validated: validated.length,
      urgency: count(validated, (c) => c.fields?.urgency === true),
      category: count(validated, (c) => c.fields?.category === true),
      sentiment: count(validated, (c) => c.fields?.sentiment === true),
      exact: count(validated, (c) => c.exact === true),
      componentsHit: validated.reduce((s, c) => s + (c.components?.hit ?? 0), 0),
      componentsTotal: validated.reduce((s, c) => s + (c.components?.total ?? 0), 0),
      flagged: count(validated, (c) => c.flagged === true),
      wrong: count(validated, (c) => c.exact === false),
      wrongFlagged: count(validated, (c) => c.exact === false && c.flagged === true),
      unflaggedErrors: count(validated, (c) => c.unflaggedError === true),
    },
    pipeline: { cases: pipeline.length, passed: count(pipeline, (c) => c.gateOk) },
    ops: {
      samples: quality.length,
      latencyP50: percentile(quality.map((c) => c.latencyMs), 50),
      latencyP95: percentile(quality.map((c) => c.latencyMs), 95),
      classifyP50: percentile(quality.map((c) => c.classifyLatencyMs), 50),
      classifyP95: percentile(quality.map((c) => c.classifyLatencyMs), 95),
      modelCalls: allCalls.length,
      feedbackRetries: count(allCalls, (c) => c.task === 'classify' && c.attempt > 1),
      inputTokens,
      outputTokens,
      costUsd: estimateCostUsd(modelId, inputTokens, outputTokens),
    },
    gate: { passed: failures.length === 0, failures },
    cases,
  };
}
