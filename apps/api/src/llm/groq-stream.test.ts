import { createGroq } from '@ai-sdk/groq';
import { describe, expect, it, vi } from 'vitest';
import { MAX_OUTPUT_TOKENS, createTriageService, type TriageEvent } from '../triage/triage-service';

/**
 * The real Groq adapter over a fake `fetch`. The mock model can only fail the way we scripted it;
 * these tests check the errors the adapter itself raises when the HTTP stream goes wrong.
 */
const CLASSIFICATION = {
  urgency: 'high',
  category: 'bug',
  sentiment: 'neutral',
  affectedComponents: ['Export'],
  confidence: 0.9,
  reasoning: 'The export is broken.',
};

const base = { id: 'c1', created: 1, model: 'm' };
const textChunk = (content: string) => `data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: { content } }] })}\n\n`;
const finishChunk = (reason: string) =>
  `data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: {}, finish_reason: reason }] })}\n\ndata: [DONE]\n\n`;

/** An SSE response that sends the frames, then closes normally or breaks like a dropped socket. */
function sse(frames: string[], end: 'close' | 'break' = 'close'): Response {
  const pending = [...frames];
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const frame = pending.shift();
      if (frame !== undefined) controller.enqueue(new TextEncoder().encode(frame));
      else if (end === 'break') {
        // Erroring a stream drops its queued chunks, so let the reader take the text first, as on a real network.
        await new Promise((resolve) => setTimeout(resolve, 20));
        controller.error(new TypeError('terminated'));
      } else controller.close();
    },
  });
  return new Response(body, { headers: { 'content-type': 'text/event-stream' } });
}

async function triageWith(stream: () => Response) {
  const fetch = vi.fn(async (_url: unknown, init?: RequestInit) => {
    const request = JSON.parse(String(init?.body)) as { stream?: boolean };
    if (request.stream) return stream();
    return Response.json({
      ...base,
      choices: [{ index: 0, message: { role: 'assistant', content: JSON.stringify(CLASSIFICATION) }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
    });
  });
  const service = createTriageService({
    model: createGroq({ apiKey: 'test-key', fetch: fetch as unknown as typeof globalThis.fetch })('test-model'),
    provider: 'groq',
    modelId: 'test-model',
    logger: { info: vi.fn(), warn: vi.fn() },
    timeoutMs: 2_000,
    maxRetries: 0,
    reviewThreshold: 0.6,
  });
  const events: TriageEvent[] = [];
  const input = { subject: 'Export fails', body: 'The CSV export stops at 50%.' };
  for await (const event of service.triage(input, { signal: new AbortController().signal, requestId: 'req-1' })) {
    events.push(event);
  }
  return { events, requests: fetch.mock.calls.map(([, init]) => JSON.parse(String(init?.body)) as Record<string, unknown>) };
}

const errorCode = (events: TriageEvent[]) => {
  const last = events.at(-1);
  return last?.type === 'error' ? last.error.code : undefined;
};

describe('Groq adapter stream failures', () => {
  it('finishes without an error when the stream ends with "stop"', async () => {
    const { events } = await triageWith(() => sse([textChunk('All good.'), finishChunk('stop')]));
    expect(events.map((e) => e.type)).toEqual(['metadata', 'summary_delta', 'draft_delta']);
  });

  it('sends the output cap to Groq on every call', async () => {
    const { requests } = await triageWith(() => sse([textChunk('All good.'), finishChunk('stop')]));
    expect(requests).toHaveLength(3);
    expect(requests.every((r) => r.max_tokens === MAX_OUTPUT_TOKENS)).toBe(true);
  });

  it('maps a connection dropped mid-stream to LLM_UNAVAILABLE and keeps the partial text', async () => {
    const { events } = await triageWith(() => sse([textChunk('The export')], 'break'));
    expect(events).toContainEqual({ type: 'summary_delta', delta: 'The export' });
    expect(errorCode(events)).toBe('LLM_UNAVAILABLE');
  });

  it('maps an error reported inside the stream to LLM_UNAVAILABLE', async () => {
    const error = `data: ${JSON.stringify({ error: { message: 'overloaded', type: 'server_error' } })}\n\n`;
    expect(errorCode((await triageWith(() => sse([textChunk('The export'), error]))).events)).toBe('LLM_UNAVAILABLE');
  });

  it.each([
    ['the token limit', [textChunk('The export'), finishChunk('length')]],
    ['no finish reason', [textChunk('The export')]],
    ['no text', [finishChunk('stop')]],
  ])('never presents a stream that ends with %s as a finished answer', async (_case, frames) => {
    const { events } = await triageWith(() => sse(frames));
    expect(errorCode(events)).toBe('LLM_INVALID_OUTPUT');
    expect(events.some((e) => e.type === 'draft_delta')).toBe(false);
  });

  it.each([
    [429, 'LLM_RATE_LIMITED'],
    [401, 'INTERNAL'],
  ])('keeps the code of a %i answered before the stream starts', async (status, code) => {
    const { events } = await triageWith(() => Response.json({ error: { message: 'no', type: 'x' } }, { status }));
    expect(errorCode(events)).toBe(code);
  });
});
