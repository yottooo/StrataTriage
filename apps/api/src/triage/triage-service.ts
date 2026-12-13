import { generateText, streamText, type LanguageModel, type LanguageModelUsage, type ModelMessage } from 'ai';
import type { ErrorCode, StreamEvent, TicketInput, TriageMetadata } from '@strata/shared';
import { errorBody, InvalidModelOutputError, toErrorCode } from '../llm/errors';
import { logModelCall, type Logger, type ModelTask } from '../lib/model-call-logger';
import { redact } from '../lib/redact';
import { parseMetadata } from './parse';
import {
  CLASSIFY_INSTRUCTIONS,
  DRAFT_INSTRUCTIONS,
  PROMPT_VERSION,
  SUMMARY_INSTRUCTIONS,
  classifyMessages,
  draftMessages,
  retryWithFeedback,
  summaryMessages,
} from './prompt';
import { assess, type CrossCheck } from './sanity';

/** The events the AI layer produces. The HTTP route (phase 4) adds `ticket` and `done` around them. */
export type TriageEvent = Extract<StreamEvent, { type: 'metadata' | 'summary_delta' | 'draft_delta' | 'error' }>;

export interface TriageServiceDeps {
  model: LanguageModel;
  provider: string;
  modelId: string;
  logger: Logger;
  /** Timeout for each model call. */
  timeoutMs: number;
  /** Transport retries (429/5xx/network) with exponential backoff, done by the AI SDK. */
  maxRetries: number;
  reviewThreshold: number;
  /** Run independent cross-check classifications and send the ticket to review on any disagreement. */
  crossCheck: boolean;
}

export interface TriageRunOptions {
  /** Aborted when the client disconnects or cancels. */
  signal: AbortSignal;
  requestId: string;
}

export interface TriageService {
  readonly promptVersion: string;
  triage(input: TicketInput, options: TriageRunOptions): AsyncGenerator<TriageEvent>;
}

/** Classify attempts: the first one plus one retry with validation feedback. */
export const MAX_CLASSIFY_ATTEMPTS = 2;

/**
 * The primary classification is deterministic (temperature 0). The cross-check samples at a
 * higher temperature so that a label the model is unsure about can come out differently.
 */
const CLASSIFY_TEMPERATURE = 0;
const CROSS_CHECK_TEMPERATURE = 0.7;
/** Cross-checks per ticket: with the primary, three classifications in total. */
export const CROSS_CHECK_SAMPLES = 2;

/** A failure whose client-visible code is already decided and logged. */
class TriageStepError extends Error {
  constructor(readonly code: ErrorCode) {
    super(code);
  }
}

function errorSummary(err: unknown): string {
  return err instanceof Error ? `${err.name}: ${err.message}` : String(err);
}

export function createTriageService(deps: TriageServiceDeps): TriageService {
  const { model, logger, timeoutMs, maxRetries } = deps;

  /**
   * Starts one model call: its own timeout linked to the client's signal, a timer for latency,
   * and exactly one log line at the end, whether it succeeded or failed.
   */
  function startCall(task: ModelTask, attempt: number, run: TriageRunOptions) {
    const timeout = AbortSignal.timeout(timeoutMs);
    const signal = AbortSignal.any([run.signal, timeout]);
    const started = performance.now();
    const base = {
      requestId: run.requestId,
      provider: deps.provider,
      model: deps.modelId,
      promptVersion: PROMPT_VERSION,
      task,
      attempt,
    };
    const latencyMs = () => Math.round(performance.now() - started);
    let usage: LanguageModelUsage | undefined;

    return {
      signal,
      setUsage(value: LanguageModelUsage) {
        usage = value;
      },
      succeeded() {
        logModelCall(logger, {
          ...base,
          latencyMs: latencyMs(),
          inputTokens: usage?.inputTokens,
          outputTokens: usage?.outputTokens,
          outcome: 'ok',
        });
      },
      /** Logs the failure and returns the error to throw. Invalid output is passed through for the retry. */
      failed(err: unknown): Error {
        const invalid = err instanceof InvalidModelOutputError;
        const code = toErrorCode(err, { timedOut: timeout.aborted, cancelled: run.signal.aborted });
        logModelCall(logger, {
          ...base,
          latencyMs: latencyMs(),
          inputTokens: usage?.inputTokens,
          outputTokens: usage?.outputTokens,
          outcome: invalid ? 'invalid_output' : 'error',
          errorCode: code,
          detail: redact(invalid ? err.problems.join('; ') : errorSummary(err)).slice(0, 300),
        });
        return invalid ? err : new TriageStepError(code);
      },
    };
  }

  /** classify → parse → Zod; on invalid output, one retry that shows the model what was wrong. */
  async function classify(
    input: TicketInput,
    run: TriageRunOptions,
    task: 'classify' | 'cross_check' = 'classify',
  ): Promise<TriageMetadata> {
    let messages: ModelMessage[] = classifyMessages(input);
    const temperature = task === 'classify' ? CLASSIFY_TEMPERATURE : CROSS_CHECK_TEMPERATURE;

    for (let attempt = 1; ; attempt++) {
      const callCtx = startCall(task, attempt, run);
      try {
        const result = await generateText({
          model,
          instructions: CLASSIFY_INSTRUCTIONS,
          messages,
          temperature,
          abortSignal: callCtx.signal,
          maxRetries,
        });
        callCtx.setUsage(result.usage);
        const parsed = parseMetadata(result.text);
        if (!parsed.ok) throw new InvalidModelOutputError(parsed.problems, result.text);
        callCtx.succeeded();
        return parsed.data;
      } catch (err) {
        const failure = callCtx.failed(err);
        if (!(failure instanceof InvalidModelOutputError)) throw failure;
        if (attempt >= MAX_CLASSIFY_ATTEMPTS) throw new TriageStepError('LLM_INVALID_OUTPUT');
        messages = retryWithFeedback(messages, failure.answer, failure.problems);
      }
    }
  }

  /**
   * The primary classification plus, in parallel, the cross-checks, so the agent waits for the
   * slowest call rather than all of them in turn. A cross-check never fails the run: if one errors,
   * the result is marked "not fully verified". If the primary fails, the cross-checks are aborted.
   */
  async function classifyChecked(
    input: TicketInput,
    run: TriageRunOptions,
  ): Promise<{ metadata: TriageMetadata; crossCheck: CrossCheck | undefined }> {
    if (!deps.crossCheck) return { metadata: await classify(input, run), crossCheck: undefined };

    const stopChecks = new AbortController();
    const checkRun = { ...run, signal: AbortSignal.any([run.signal, stopChecks.signal]) };
    const pending = Promise.all(
      Array.from({ length: CROSS_CHECK_SAMPLES }, () => classify(input, checkRun, 'cross_check').catch(() => null)),
    );
    try {
      const metadata = await classify(input, run);
      const checks = await pending;
      const results = checks.filter((c): c is TriageMetadata => c !== null);
      return { metadata, crossCheck: { results, failed: results.length < checks.length } };
    } catch (err) {
      stopChecks.abort();
      await pending;
      throw err;
    }
  }

  /** Streams plain text from one model call. Errors inside the stream are surfaced, not swallowed. */
  async function* streamCall(
    task: 'summary' | 'draft',
    instructions: string,
    messages: ModelMessage[],
    run: TriageRunOptions,
  ): AsyncGenerator<string> {
    const callCtx = startCall(task, 1, run);
    try {
      const result = streamText({
        model,
        instructions,
        messages,
        temperature: 0.3,
        abortSignal: callCtx.signal,
        maxRetries,
        // Errors are read from fullStream below; this only stops the SDK's default console logging.
        onError: () => {},
      });
      for await (const part of result.fullStream) {
        if (part.type === 'text-delta') yield part.text;
        else if (part.type === 'error') throw part.error;
        else if (part.type === 'abort') throw callCtx.signal.reason ?? new Error('Stream aborted');
      }
      callCtx.setUsage(await result.usage);
      callCtx.succeeded();
    } catch (err) {
      throw callCtx.failed(err);
    }
  }

  /**
   * One triage run as a stream of events. It never throws: every failure, including an
   * unexpected bug, ends the stream with a single typed `error` event.
   */
  async function* triage(input: TicketInput, run: TriageRunOptions): AsyncGenerator<TriageEvent> {
    try {
      const { metadata, crossCheck } = await classifyChecked(input, run);
      yield { type: 'metadata', assessment: assess(input, metadata, deps.reviewThreshold, crossCheck) };

      for await (const delta of streamCall('summary', SUMMARY_INSTRUCTIONS, summaryMessages(input), run)) {
        yield { type: 'summary_delta', delta };
      }
      for await (const delta of streamCall('draft', DRAFT_INSTRUCTIONS, draftMessages(input, metadata), run)) {
        yield { type: 'draft_delta', delta };
      }
    } catch (err) {
      if (!(err instanceof TriageStepError)) {
        logger.warn({ event: 'triage_failed', requestId: run.requestId, error: redact(errorSummary(err)) });
      }
      yield { type: 'error', error: errorBody(err instanceof TriageStepError ? err.code : 'INTERNAL') };
    }
  }

  return { promptVersion: PROMPT_VERSION, triage };
}
