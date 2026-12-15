import { generateText, streamText, type LanguageModel, type LanguageModelUsage, type ModelMessage } from 'ai';
import type { ErrorCode, StreamEvent, TicketInput, TriageMetadata } from '@strata/shared';
import { errorBody, InvalidModelOutputError, ModelStreamError, toErrorCode } from '../llm/errors';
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
import { assess } from './sanity';

/** The events the AI layer produces. The HTTP route adds `ticket` and `done` around them. */
export type TriageEvent = Extract<StreamEvent, { type: 'metadata' | 'summary_delta' | 'draft_delta' | 'error' }>;

export interface TriageServiceDeps {
  model: LanguageModel;
  provider: string;
  modelId: string;
  logger: Logger;
  /** Time budget for each model call, including its transport retries and their backoff. */
  timeoutMs: number;
  /** Transport retries (429/5xx/network) with exponential backoff, done by the AI SDK. */
  maxRetries: number;
  reviewThreshold: number;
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
 * Output cap for every model call, so a runaway answer cannot run up cost until the timeout.
 * Generous on purpose: reasoning models (gpt-oss on Groq) count their reasoning in it, and a real
 * answer is a few hundred tokens. A call that hits it ends as a typed error (finish reason "length").
 */
export const MAX_OUTPUT_TOKENS = 2048;

/** Labels should be repeatable, so classification is not sampled. */
const CLASSIFY_TEMPERATURE = 0;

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
  async function classify(input: TicketInput, run: TriageRunOptions): Promise<TriageMetadata> {
    let messages: ModelMessage[] = classifyMessages(input);

    for (let attempt = 1; ; attempt++) {
      const callCtx = startCall('classify', attempt, run);
      try {
        const result = await generateText({
          model,
          instructions: CLASSIFY_INSTRUCTIONS,
          messages,
          temperature: CLASSIFY_TEMPERATURE,
          abortSignal: callCtx.signal,
          maxRetries,
          maxOutputTokens: MAX_OUTPUT_TOKENS,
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
   * Streams plain text from one model call. Errors inside the stream are surfaced, not swallowed.
   * A stream that ends early (token limit, content filter, dropped connection) or brings no text
   * also fails: the SDK closes it normally, and only the finish reason tells it from a full answer.
   */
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
        maxOutputTokens: MAX_OUTPUT_TOKENS,
        // Errors are read from fullStream below; this only stops the SDK's default console logging.
        onError: () => {},
      });
      let text = '';
      let finishReason: string | undefined;
      for await (const part of result.fullStream) {
        if (part.type === 'text-delta') {
          text += part.text;
          yield part.text;
        } else if (part.type === 'finish') finishReason = part.finishReason;
        else if (part.type === 'error') throw new ModelStreamError(part.error);
        else if (part.type === 'abort') throw callCtx.signal.reason ?? new Error('Stream aborted');
      }
      callCtx.setUsage(await result.usage);
      const problems: string[] = [];
      if (finishReason !== 'stop') problems.push(`incomplete answer (finish reason: ${finishReason ?? 'none'})`);
      if (text.trim() === '') problems.push('empty answer');
      if (problems.length > 0) throw new InvalidModelOutputError(problems, text);
      callCtx.succeeded();
    } catch (err) {
      const failure = callCtx.failed(err);
      // No feedback retry here: the agent has already seen part of the text.
      throw failure instanceof InvalidModelOutputError ? new TriageStepError('LLM_INVALID_OUTPUT') : failure;
    }
  }

  /**
   * One triage run as a stream of events. It never throws: every failure, including an
   * unexpected bug, ends the stream with a single typed `error` event.
   */
  async function* triage(input: TicketInput, run: TriageRunOptions): AsyncGenerator<TriageEvent> {
    try {
      const metadata = await classify(input, run);
      yield { type: 'metadata', assessment: assess(input, metadata, deps.reviewThreshold) };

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
