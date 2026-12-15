import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { ApiErrorBodySchema, HealthResponseSchema } from '@strata/shared';
import { buildApp } from './app';
import { loadConfig } from './config';
import { PROMPT_VERSION } from './triage/prompt';

describe('api app', () => {
  let app: FastifyInstance;
  afterEach(() => app.close());

  function build() {
    app = buildApp({ config: loadConfig({ LOG_LEVEL: 'silent' }) });
    return app;
  }

  it('GET /api/health reports status, the configured model and the prompt version', async () => {
    const res = await build().inject({ method: 'GET', url: '/api/health' });

    expect(res.statusCode).toBe(200);
    const body = HealthResponseSchema.parse(res.json());
    expect(body).toEqual({
      status: 'ok',
      provider: 'mock',
      model: 'mock-scripted',
      promptVersion: PROMPT_VERSION,
    });
  });

  it('answers unknown routes with the typed NOT_FOUND error body', async () => {
    const res = await build().inject({ method: 'GET', url: '/api/nope' });

    expect(res.statusCode).toBe(404);
    expect(ApiErrorBodySchema.parse(res.json())).toMatchObject({ code: 'NOT_FOUND', retryable: false });
  });

  it('returns a request id, reusing the one the caller sent', async () => {
    const generated = await build().inject({ method: 'GET', url: '/api/health' });
    expect(generated.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);

    const forwarded = await app.inject({
      method: 'GET',
      url: '/api/health',
      headers: { 'x-request-id': 'trace-123' },
    });
    expect(forwarded.headers['x-request-id']).toBe('trace-123');
  });

  it.each([
    ['too long', 'a'.repeat(129)],
    ['with control characters', 'evil\tid'],
    ['with spaces', 'two words'],
  ])('replaces a caller request id that is %s with a fresh one', async (_case, sent) => {
    const res = await build().inject({ method: 'GET', url: '/api/health', headers: { 'x-request-id': sent } });
    expect(res.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });
});
