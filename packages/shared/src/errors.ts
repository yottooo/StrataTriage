import { z } from 'zod';

/**
 * Single source of truth for every error the client can see.
 * Each code maps to an HTTP status (API) and a human message (UI).
 */
export const ErrorCodeSchema = z.enum([
  'VALIDATION_FAILED',
  'NOT_FOUND',
  'INVALID_STATE',
  'CANCELLED',
  'LLM_TIMEOUT',
  'LLM_RATE_LIMITED',
  'LLM_INVALID_OUTPUT',
  'LLM_UNAVAILABLE',
  'INTERNAL',
]);
export type ErrorCode = z.infer<typeof ErrorCodeSchema>;

export const ERROR_HTTP_STATUS: Record<ErrorCode, number> = {
  VALIDATION_FAILED: 400,
  NOT_FOUND: 404,
  INVALID_STATE: 409,
  CANCELLED: 499,
  LLM_TIMEOUT: 504,
  LLM_RATE_LIMITED: 429,
  LLM_INVALID_OUTPUT: 502,
  LLM_UNAVAILABLE: 503,
  INTERNAL: 500,
};

export const ERROR_UI_MESSAGE: Record<ErrorCode, string> = {
  VALIDATION_FAILED: 'Some fields are invalid. Check the form and try again.',
  NOT_FOUND: 'This ticket no longer exists.',
  INVALID_STATE: 'This ticket can no longer be changed in its current state.',
  CANCELLED: 'Triage was cancelled.',
  LLM_TIMEOUT: 'The AI model took too long to respond. Please try again.',
  LLM_RATE_LIMITED: 'The AI model is receiving too many requests. Wait a moment and retry.',
  LLM_INVALID_OUTPUT: 'The AI model returned an incomplete or invalid answer. Please retry.',
  LLM_UNAVAILABLE: 'The AI model is unavailable right now. Please try again later.',
  INTERNAL: 'Something went wrong on our side. Please try again.',
};

/** Codes where retrying the same request can reasonably succeed. */
export const RETRYABLE_CODES: ReadonlySet<ErrorCode> = new Set<ErrorCode>([
  'CANCELLED',
  'LLM_TIMEOUT',
  'LLM_RATE_LIMITED',
  'LLM_INVALID_OUTPUT',
  'LLM_UNAVAILABLE',
  'INTERNAL',
]);

export const ApiErrorBodySchema = z.object({
  code: ErrorCodeSchema,
  message: z.string(),
  retryable: z.boolean(),
});
export type ApiErrorBody = z.infer<typeof ApiErrorBodySchema>;

/** The client-visible body for a code: the shared UI message (unless a more specific one is given) and its retryable flag. */
export function errorBody(code: ErrorCode, message: string = ERROR_UI_MESSAGE[code]): ApiErrorBody {
  return { code, message, retryable: RETRYABLE_CODES.has(code) };
}
