import { APICallError, RetryError } from 'ai';
import { ERROR_UI_MESSAGE, RETRYABLE_CODES, type ApiErrorBody, type ErrorCode } from '@strata/shared';

/** The model answered, but the answer is unusable: it fails validation, is empty or was cut off. */
export class InvalidModelOutputError extends Error {
  override name = 'InvalidModelOutputError';
  constructor(
    readonly problems: string[],
    /** The model's raw answer, shown back to it in the feedback retry. Never logged or sent to the client. */
    readonly answer: string,
  ) {
    super(`Model output failed validation: ${problems.join('; ')}`);
  }
}

/**
 * An error reported inside a model stream. A connection that drops after the headers arrive surfaces
 * as a plain `TypeError` or a message from the provider, not as an `APICallError` with a status,
 * so where it happened has to be recorded here.
 */
export class ModelStreamError extends Error {
  override name = 'ModelStreamError';
  constructor(override readonly cause: unknown) {
    super(cause instanceof Error ? `${cause.name}: ${cause.message}` : 'The provider reported a stream error');
  }
}

export interface AbortState {
  /** Our own per-call timer fired. */
  timedOut: boolean;
  /** The client went away (closed the connection, pressed Cancel). */
  cancelled: boolean;
}

export function errorBody(code: ErrorCode): ApiErrorBody {
  return { code, message: ERROR_UI_MESSAGE[code], retryable: RETRYABLE_CODES.has(code) };
}

function codeForProviderError(err: unknown): ErrorCode {
  if (APICallError.isInstance(err)) {
    if (err.statusCode === 429) return 'LLM_RATE_LIMITED';
    if (err.statusCode === 408 || err.statusCode === 504) return 'LLM_TIMEOUT';
    // 5xx, no status at all (network failure), or a success status whose body could not be read.
    if (err.statusCode === undefined || err.statusCode >= 500 || err.statusCode < 400) return 'LLM_UNAVAILABLE';
  }
  return 'INTERNAL';
}

/**
 * Maps anything thrown around a model call to the client-visible error code.
 * Abort state is checked first: after an abort the SDK may surface a generic error,
 * and which signal fired is the only reliable way to tell a timeout from a cancel.
 * The raw error is for the logs only; it never reaches the client.
 */
export function toErrorCode(err: unknown, abort: AbortState): ErrorCode {
  if (abort.cancelled) return 'CANCELLED';
  if (abort.timedOut) return 'LLM_TIMEOUT';
  if (err instanceof InvalidModelOutputError) return 'LLM_INVALID_OUTPUT';
  if (err instanceof ModelStreamError) {
    // Errors from before the first byte (401, 429 after retries) also arrive through the stream: keep their own code.
    const known = APICallError.isInstance(err.cause) || RetryError.isInstance(err.cause);
    return known ? toErrorCode(err.cause, abort) : 'LLM_UNAVAILABLE';
  }
  // After exhausting maxRetries the SDK wraps the last provider error.
  if (RetryError.isInstance(err)) return codeForProviderError(err.lastError);
  return codeForProviderError(err);
}
