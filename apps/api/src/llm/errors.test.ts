import { describe, expect, it } from 'vitest';
import { APICallError, RetryError } from 'ai';
import { errorBody, InvalidModelOutputError, ModelStreamError, toErrorCode } from './errors';

const none = { timedOut: false, cancelled: false };

function apiError(statusCode?: number) {
  return new APICallError({ message: 'x', url: 'u', requestBodyValues: {}, statusCode, isRetryable: true });
}

describe('toErrorCode', () => {
  it.each([
    [429, 'LLM_RATE_LIMITED'],
    [503, 'LLM_UNAVAILABLE'],
    [500, 'LLM_UNAVAILABLE'],
    [504, 'LLM_TIMEOUT'],
    [undefined, 'LLM_UNAVAILABLE'],
    [200, 'LLM_UNAVAILABLE'],
    [401, 'INTERNAL'],
  ] as const)('maps provider status %s to %s', (status, code) => {
    expect(toErrorCode(apiError(status), none)).toBe(code);
  });

  it('unwraps the last error after the SDK gave up retrying', () => {
    const err = new RetryError({ message: 'gave up', reason: 'maxRetriesExceeded', errors: [apiError(503), apiError(429)] });
    expect(toErrorCode(err, none)).toBe('LLM_RATE_LIMITED');
  });

  it('treats an unknown error inside a stream as an unavailable model, but keeps a known status', () => {
    expect(toErrorCode(new ModelStreamError(new TypeError('terminated')), none)).toBe('LLM_UNAVAILABLE');
    expect(toErrorCode(new ModelStreamError(apiError(429)), none)).toBe('LLM_RATE_LIMITED');
    expect(toErrorCode(new ModelStreamError(new TypeError('x')), { timedOut: true, cancelled: false })).toBe('LLM_TIMEOUT');
  });

  it('decides timeout vs cancel by which signal fired, whatever was thrown', () => {
    const abort = new DOMException('aborted', 'AbortError');
    expect(toErrorCode(abort, { timedOut: true, cancelled: false })).toBe('LLM_TIMEOUT');
    expect(toErrorCode(abort, { timedOut: true, cancelled: true })).toBe('CANCELLED');
  });

  it('maps invalid model output and unknown errors', () => {
    expect(toErrorCode(new InvalidModelOutputError(['urgency: bad'], '{}'), none)).toBe('LLM_INVALID_OUTPUT');
    expect(toErrorCode(new TypeError('boom'), none)).toBe('INTERNAL');
  });
});

describe('errorBody', () => {
  it('uses the shared UI message and retryable flag, never the raw error', () => {
    expect(errorBody('LLM_TIMEOUT')).toEqual({
      code: 'LLM_TIMEOUT',
      message: 'The AI model took too long to respond. Please try again.',
      retryable: true,
    });
  });
});
