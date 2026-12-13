import type { StreamEvent, Ticket } from '@strata/shared';
import { createHttpApi } from './http-api';
import { ApiError } from './triage-api';

const input = { subject: 'API down', body: 'All requests return 500' };

const ticket: Ticket = {
  id: 'tkt_1',
  input,
  status: 'ready_for_review',
  assessment: null,
  summary: 'S',
  draftResponse: 'D',
  finalResponse: null,
  promptVersion: 'triage-v1',
  createdAt: '2026-12-13T00:00:00.000Z',
  updatedAt: '2026-12-13T00:00:00.000Z',
  error: null,
};

function sse(frames: string[]): Response {
  return new Response(frames.join(''), { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

const frame = (event: StreamEvent) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

function apiWith(response: Response | Error | DOMException) {
  const fetchFn = vi.fn<typeof fetch>(async () => {
    if (!(response instanceof Response)) throw response;
    return response;
  });
  return { api: createHttpApi({ fetchFn }), fetchFn };
}

async function collect(events: AsyncIterable<StreamEvent>): Promise<StreamEvent[]> {
  const out: StreamEvent[] = [];
  for await (const event of events) out.push(event);
  return out;
}

async function apiErrorFrom(promise: Promise<unknown>): Promise<ApiError> {
  const err = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(ApiError);
  return err as ApiError;
}

const signal = () => new AbortController().signal;

describe('createHttpApi', () => {
  it('POSTs the ticket and yields validated stream events', async () => {
    const events: StreamEvent[] = [
      { type: 'ticket', ticket: { ...ticket, status: 'streaming' } },
      { type: 'summary_delta', delta: 'S' },
      { type: 'done', ticket },
    ];
    const { api, fetchFn } = apiWith(sse(events.map(frame)));

    expect(await collect(api.triage(input, signal()))).toEqual(events);
    const [url, init] = fetchFn.mock.calls[0]!;
    expect(url).toBe('/api/tickets/triage');
    expect(init).toMatchObject({ method: 'POST', body: JSON.stringify(input) });
  });

  it('turns a typed 400 into an ApiError with the server body', async () => {
    const body = { code: 'VALIDATION_FAILED', message: 'body: too short', retryable: false };
    const { api } = apiWith(json(400, body));

    const err = await apiErrorFrom(collect(api.triage(input, signal())));
    expect(err.body).toEqual(body);
  });

  it('maps an untyped proxy error page to INTERNAL', async () => {
    const { api } = apiWith(new Response('<html>Bad Gateway</html>', { status: 502 }));
    const err = await apiErrorFrom(collect(api.triage(input, signal())));
    expect(err.body).toMatchObject({ code: 'INTERNAL', retryable: true, message: /cannot reach the server/i });
  });

  it('rejects an event that breaks the contract instead of passing it to the UI', async () => {
    const { api } = apiWith(sse(['data: {"type":"metadata","assessment":{"urgency":"extreme"}}\n\n']));
    const err = await apiErrorFrom(collect(api.triage(input, signal())));
    expect(err.body.code).toBe('INTERNAL');
  });

  it('reports a network failure as a typed error but lets an abort through', async () => {
    const offline = apiWith(new TypeError('Failed to fetch'));
    expect((await apiErrorFrom(collect(offline.api.triage(input, signal())))).body.code).toBe('INTERNAL');

    const aborted = apiWith(new DOMException('The operation was aborted.', 'AbortError'));
    await expect(collect(aborted.api.triage(input, signal()))).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('confirms and returns the validated ticket; a 409 becomes INVALID_STATE', async () => {
    const confirmed = { ...ticket, status: 'confirmed', finalResponse: 'Hi' } satisfies Ticket;
    const ok = apiWith(json(200, confirmed));
    expect(await ok.api.confirm('tkt_1', 'Hi')).toEqual(confirmed);
    expect(ok.fetchFn.mock.calls[0]![0]).toBe('/api/tickets/tkt_1/confirm');

    const conflict = apiWith(json(409, { code: 'INVALID_STATE', message: 'Already confirmed', retryable: false }));
    expect((await apiErrorFrom(conflict.api.confirm('tkt_1', 'Hi'))).body.code).toBe('INVALID_STATE');
  });

  it('reads health', async () => {
    const health = { status: 'ok', provider: 'mock', model: 'mock-recorded', promptVersion: 'triage-v1' };
    expect(await apiWith(json(200, health)).api.health()).toEqual(health);
  });
});
