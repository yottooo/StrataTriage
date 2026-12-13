import { APICallError, RetryError } from 'ai';
import { ERROR_UI_MESSAGE, RETRYABLE_CODES, type ApiErrorBody, type ErrorCode } from '@strata/shared';

/** Thrown by the triage layer when the model's answer fails validation even after the feedback retry. */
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
    // 5xx, or no status at all (network failure).
    if (err.statusCode === undefined || err.statusCode >= 500) return 'LLM_UNAVAILABLE';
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
  // After exhausting maxRetries the SDK wraps the last provider error.
  if (RetryError.isInstance(err)) return codeForProviderError(err.lastError);
  return codeForProviderError(err);
}
