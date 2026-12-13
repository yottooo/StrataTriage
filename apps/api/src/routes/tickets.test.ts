import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  ApiErrorBodySchema,
  StreamEventSchema,
  TicketListResponseSchema,
  TicketSchema,
  type StreamEvent,
  type TicketInput,
} from '@strata/shared';
import { buildApp } from '../app';
import { loadConfig } from '../config';
import { createMockModel } from '../llm/mock-model';
import { silentLogger } from '../lib/model-call-logger';
import { InMemoryTicketStore } from '../store/ticket-store';
import { createTriageService } from '../triage/triage-service';

const OUTAGE: TicketInput = {
  subject: 'API returning 500 for all requests',
  body: 'Since about 10:00 UTC every call to your REST API returns HTTP 500.',
  customerName: 'Ana Petrova',
  customerTier: 'enterprise',
};

const withTrigger = (trigger: string): TicketInput => ({ ...OUTAGE, body: `${OUTAGE.body} [simulate:${trigger}]` });

function triageService(timeoutMs = 2_000) {
  return createTriageService({
    model: createMockModel({ chunkDelayMs: 0 }),
    provider: 'mock',
    modelId: 'mock-recorded',
    logger: silentLogger,
    timeoutMs,
    maxRetries: 0,
    reviewThreshold: 0.6,
    crossCheck: true,
  });
}

/** Splits an SSE body into frames and validates each against the shared contract. */
function parseEvents(body: string): StreamEvent[] {
  return body
    .split('\n\n')
    .filter((frame) => frame.trim() !== '')
    .map((frame) => {
      const data = frame
        .split('\n')
        .filter((line) => line.startsWith('data: '))
        .map((line) => line.slice('data: '.length))
        .join('\n');
      const event = StreamEventSchema.parse(JSON.parse(data));
      // The SSE `event:` name always matches the JSON `type`.
      expect(frame).toMatch(new RegExp(`^event: ${event.type}\n`));
      return event;
    });
}

describe('ticket routes', () => {
  let app: FastifyInstance;
  let store: InMemoryTicketStore;
  afterEach(() => app.close());

  function build(timeoutMs?: number) {
    store = new InMemoryTicketStore();
    app = buildApp({ config: loadConfig({ LOG_LEVEL: 'silent' }), triage: triageService(timeoutMs), store });
    return app;
  }

  function triage(payload: unknown) {
    return app.inject({ method: 'POST', url: '/api/tickets/triage', payload: payload as object });
  }

  async function readyTicketId(): Promise<string> {
    const events = parseEvents((await triage(OUTAGE)).body);
    const done = events.at(-1);
    if (done?.type !== 'done') throw new Error(`expected done, got ${done?.type}`);
    return done.ticket.id;
  }

  describe('POST /api/tickets/triage', () => {
    it('streams ticket → metadata → summary → draft → done and stores the result', async () => {
      const res = await build().inject({
        method: 'POST',
        url: '/api/tickets/triage',
        payload: OUTAGE,
        headers: { 'x-request-id': 'trace-sse' },
      });

      expect(res.statusCode).toBe(200);
      expect(res.headers['content-type']).toMatch(/^text\/event-stream/);
      expect(res.headers['x-request-id']).toBe('trace-sse');

      const events = parseEvents(res.body);
      const types = events.map((e) => e.type);
      expect(types[0]).toBe('ticket');
      expect(types[1]).toBe('metadata');
      expect(types.at(-1)).toBe('done');
      const firstDraft = types.indexOf('draft_delta');
      expect(types.slice(2, firstDraft).every((t) => t === 'summary_delta')).toBe(true);
      expect(types.slice(firstDraft, -1).every((t) => t === 'draft_delta')).toBe(true);

      const first = events[0];
      expect(first?.type === 'ticket' && first.ticket.status).toBe('streaming');

      const summary = events.flatMap((e) => (e.type === 'summary_delta' ? [e.delta] : [])).join('');
      const draft = events.flatMap((e) => (e.type === 'draft_delta' ? [e.delta] : [])).join('');
      const done = events.at(-1);
      if (done?.type !== 'done') throw new Error('expected done');
      expect(done.ticket).toMatchObject({ status: 'ready_for_review', summary, draftResponse: draft, error: null });
      expect(done.ticket.assessment?.metadata.category).toBe('outage');

      const stored = await app.inject({ method: 'GET', url: `/api/tickets/${done.ticket.id}` });
      expect(TicketSchema.parse(stored.json())).toEqual(done.ticket);
    });

    it('rejects invalid input with a JSON 400 before any stream starts', async () => {
      const res = await build().inject({ method: 'POST', url: '/api/tickets/triage', payload: { subject: '', body: 'x' } });

      expect(res.statusCode).toBe(400);
      expect(res.headers['content-type']).toMatch(/^application\/json/);
      const body = ApiErrorBodySchema.parse(res.json());
      expect(body).toMatchObject({ code: 'VALIDATION_FAILED', retryable: false });
      expect(body.message).toMatch(/^subject:/);
      expect(store.list()).toHaveLength(0);
    });

    it('answers malformed JSON with the typed error body, not a raw parser message', async () => {
      const res = await build().inject({
        method: 'POST',
        url: '/api/tickets/triage',
        headers: { 'content-type': 'application/json' },
        payload: '{"subject": ',
      });

      expect(res.statusCode).toBe(400);
      expect(ApiErrorBodySchema.parse(res.json())).toEqual({
        code: 'VALIDATION_FAILED',
        message: 'The request body is not valid JSON.',
        retryable: false,
      });
    });

    it('ends with a typed error event and stores the ticket as failed when the model fails', async () => {
      build();
      const events = parseEvents((await triage(withTrigger('error'))).body);

      const last = events.at(-1);
      expect(last).toMatchObject({ type: 'error', error: { code: 'LLM_UNAVAILABLE', retryable: true } });
      expect(events.some((e) => e.type === 'done')).toBe(false);

      const first = events[0];
      if (first?.type !== 'ticket') throw new Error('expected ticket first');
      expect(store.get(first.ticket.id)).toMatchObject({ status: 'failed', error: { code: 'LLM_UNAVAILABLE' } });
    });

    it('reports a hung model as LLM_TIMEOUT', async () => {
      build(50);
      const events = parseEvents((await triage(withTrigger('timeout'))).body);
      expect(events.map((e) => e.type)).toEqual(['ticket', 'error']);
      expect(events[1]).toMatchObject({ error: { code: 'LLM_TIMEOUT' } });
    });

    it('stops the model and stores CANCELLED when the client disconnects mid-stream', async () => {
      // A real socket: closing a connection is the one thing inject() cannot simulate.
      build(10_000);
      const address = await app.listen({ port: 0, host: '127.0.0.1' });
      const controller = new AbortController();
      const res = await fetch(`${address}/api/tickets/triage`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(withTrigger('timeout')), // hangs until aborted
        signal: controller.signal,
      });
      const reader = res.body!.getReader();
      await reader.read(); // the `ticket` frame
      controller.abort();

      await vi.waitFor(() => expect(store.list()[0]).toMatchObject({ status: 'failed', error: { code: 'CANCELLED' } }));
    });
  });

  describe('GET /api/tickets', () => {
    it('lists tickets newest first and 404s an unknown id', async () => {
      build();
      const first = await readyTicketId();
      const second = await readyTicketId();

      const list = TicketListResponseSchema.parse((await app.inject({ method: 'GET', url: '/api/tickets' })).json());
      expect(list.tickets.map((t) => t.id)).toEqual([second, first]);

      const missing = await app.inject({ method: 'GET', url: '/api/tickets/tkt_nope' });
      expect(missing.statusCode).toBe(404);
      expect(ApiErrorBodySchema.parse(missing.json()).code).toBe('NOT_FOUND');
    });
  });

  describe('POST /api/tickets/:id/confirm', () => {
    function confirm(id: string, payload: unknown) {
      return app.inject({ method: 'POST', url: `/api/tickets/${id}/confirm`, payload: payload as object });
    }

    it('records the edited reply once, then refuses a second confirm with 409', async () => {
      build();
      const id = await readyTicketId();

      const ok = await confirm(id, { finalResponse: '  Edited reply  ' });
      expect(ok.statusCode).toBe(200);
      expect(TicketSchema.parse(ok.json())).toMatchObject({ status: 'confirmed', finalResponse: 'Edited reply' });

      const again = await confirm(id, { finalResponse: 'Another reply' });
      expect(again.statusCode).toBe(409);
      expect(ApiErrorBodySchema.parse(again.json()).code).toBe('INVALID_STATE');
      expect(store.get(id)?.finalResponse).toBe('Edited reply');
    });

    it('returns 404 for an unknown ticket and 400 for an empty reply', async () => {
      build();
      expect((await confirm('tkt_nope', { finalResponse: 'Hi' })).statusCode).toBe(404);

      const id = await readyTicketId();
      const empty = await confirm(id, { finalResponse: '   ' });
      expect(empty.statusCode).toBe(400);
      expect(ApiErrorBodySchema.parse(empty.json()).code).toBe('VALIDATION_FAILED');
      expect(store.get(id)?.status).toBe('ready_for_review');
    });

    it('refuses to confirm a failed ticket', async () => {
      build();
      const events = parseEvents((await triage(withTrigger('error'))).body);
      const first = events[0];
      if (first?.type !== 'ticket') throw new Error('expected ticket first');

      const res = await confirm(first.ticket.id, { finalResponse: 'Hi' });
      expect(res.statusCode).toBe(409);
      expect(ApiErrorBodySchema.parse(res.json()).code).toBe('INVALID_STATE');
    });
  });
});
