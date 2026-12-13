import {
  ApiErrorBodySchema,
  HealthResponseSchema,
  StreamEventSchema,
  TicketSchema,
  type HealthResponse,
  type StreamEvent,
  type Ticket,
  type TicketInput,
} from '@strata/shared';
import { parseSse } from './sse-parser';
import { ApiError, errorBody, type TriageApi } from './triage-api';

export interface HttpApiOptions {
  /** Same origin by default: Vite (dev) and nginx (Docker) proxy /api to the server. */
  baseUrl?: string;
  /** Injected in tests. */
  fetchFn?: typeof fetch;
}

const UNREACHABLE = 'Cannot reach the server. Check your connection and try again.';

function isAbort(err: unknown): boolean {
  // By name, not instanceof: DOMException can come from another realm (e.g. jsdom in tests).
  return typeof err === 'object' && err !== null && (err as { name?: unknown }).name === 'AbortError';
}

/**
 * The real transport: HTTP + SSE against the Fastify API. Implements the same `TriageApi`
 * as the in-browser fake, so no component or hook changes when it is swapped in.
 * Everything that arrives is validated against the shared Zod contract before the UI sees it.
 */
export function createHttpApi({ baseUrl = '/api', fetchFn = (...args) => fetch(...args) }: HttpApiOptions = {}): TriageApi {
  async function request(path: string, init: RequestInit): Promise<Response> {
    let res: Response;
    try {
      res = await fetchFn(`${baseUrl}${path}`, init);
    } catch (err) {
      // An abort is the caller's own decision: let it through so the UI shows "cancelled".
      if (isAbort(err)) throw err;
      throw new ApiError(errorBody('INTERNAL', UNREACHABLE));
    }
    if (!res.ok) throw new ApiError(await readErrorBody(res));
    return res;
  }

  /** The typed error body, or a generic one if a proxy answered with HTML or nothing. */
  async function readErrorBody(res: Response) {
    const parsed = ApiErrorBodySchema.safeParse(await res.json().catch(() => null));
    if (parsed.success) return parsed.data;
    // A 5xx without our body means the proxy could not reach the API (e.g. nginx 502 while it restarts).
    return errorBody('INTERNAL', res.status >= 500 ? UNREACHABLE : undefined);
  }

  async function* triage(input: TicketInput, signal: AbortSignal): AsyncGenerator<StreamEvent> {
    const res = await request('/tickets/triage', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'text/event-stream' },
      body: JSON.stringify(input),
      signal,
    });
    if (!res.body || !res.headers.get('content-type')?.startsWith('text/event-stream')) {
      throw new ApiError(errorBody('INTERNAL', 'The server answered with an unexpected response.'));
    }

    for await (const frame of parseSse(res.body)) {
      let json: unknown;
      try {
        json = JSON.parse(frame.data);
      } catch {
        json = undefined;
      }
      const parsed = StreamEventSchema.safeParse(json);
      if (!parsed.success) throw new ApiError(errorBody('INTERNAL', 'The server sent an event the app does not understand.'));
      yield parsed.data;
      if (parsed.data.type === 'done' || parsed.data.type === 'error') return;
    }
  }

  async function confirm(id: string, finalResponse: string): Promise<Ticket> {
    const res = await request(`/tickets/${encodeURIComponent(id)}/confirm`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ finalResponse }),
    });
    const parsed = TicketSchema.safeParse(await res.json().catch(() => null));
    if (!parsed.success) throw new ApiError(errorBody('INTERNAL', 'The server sent a ticket the app does not understand.'));
    return parsed.data;
  }

  async function health(): Promise<HealthResponse> {
    const res = await request('/health', { method: 'GET' });
    const parsed = HealthResponseSchema.safeParse(await res.json().catch(() => null));
    if (!parsed.success) throw new ApiError(errorBody('INTERNAL', 'Unexpected health response.'));
    return parsed.data;
  }

  return { triage, confirm, health };
}
