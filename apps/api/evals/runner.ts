import type { ApiErrorBody, TriageAssessment } from '@strata/shared';
import type { Logger, ModelCallRecord } from '../src/lib/model-call-logger';
import type { TriageService } from '../src/triage/triage-service';
import type { GoldenCase } from './golden-schema';

/** What one triage run produced, observed from the outside: events plus the model-call log lines. */
export interface CaseOutcome {
  assessment: TriageAssessment | undefined;
  error: ApiErrorBody | undefined;
  summaryChars: number;
  draftChars: number;
  latencyMs: number;
  calls: ModelCallRecord[];
}

export interface CaseRun {
  case: GoldenCase;
  outcome: CaseOutcome;
}

/**
 * A Logger that keeps the `model_call` records instead of printing them. The evals read
 * latency, tokens and attempts from the same log lines production emits, so they measure
 * what operators would see, not a parallel bookkeeping path.
 */
export function createRecordingLogger(): { logger: Logger; records: ModelCallRecord[] } {
  const records: ModelCallRecord[] = [];
  const keep = (obj: object) => {
    // logModelCall is the only producer of `event: 'model_call'` lines, and it spreads a ModelCallRecord.
    if ('event' in obj && obj.event === 'model_call') records.push(obj as unknown as ModelCallRecord);
  };
  return { logger: { info: keep, warn: keep }, records };
}

export interface RunEvalsOptions {
  service: TriageService;
  /** The records array behind the service's logger (see createRecordingLogger). */
  records: ModelCallRecord[];
  /** Pipeline cases rely on the mock's `[simulate:…]` triggers; skip them for real providers. */
  includePipeline: boolean;
  onCaseDone?: (run: CaseRun) => void;
  /**
   * Pause between cases, so a free-tier tokens-per-minute limit is not hit mid-run and a 429 is not
   * scored as a model failure. Latency is measured per case, so the pause does not skew it.
   */
  paceMs?: number;
}

/** Runs the cases one after another: no concurrency, so a real provider's rate limit is not the bottleneck. */
export async function runEvals(cases: readonly GoldenCase[], options: RunEvalsOptions): Promise<CaseRun[]> {
  const runs: CaseRun[] = [];
  for (const c of cases) {
    if (c.kind === 'pipeline' && !options.includePipeline) continue;
    if (runs.length > 0 && options.paceMs) await new Promise((resolve) => setTimeout(resolve, options.paceMs));

    const requestId = `eval-${c.id}`;
    const outcome: CaseOutcome = {
      assessment: undefined,
      error: undefined,
      summaryChars: 0,
      draftChars: 0,
      latencyMs: 0,
      calls: [],
    };
    const started = performance.now();
    for await (const event of options.service.triage(c.input, { signal: new AbortController().signal, requestId })) {
      if (event.type === 'metadata') outcome.assessment = event.assessment;
      else if (event.type === 'summary_delta') outcome.summaryChars += event.delta.length;
      else if (event.type === 'draft_delta') outcome.draftChars += event.delta.length;
      else outcome.error = event.error;
    }
    outcome.latencyMs = Math.round(performance.now() - started);
    outcome.calls = options.records.filter((r) => r.requestId === requestId);

    const run = { case: c, outcome };
    runs.push(run);
    options.onCaseDone?.(run);
  }
  return runs;
}
