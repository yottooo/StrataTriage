import { StreamEventSchema, type StreamEvent, type TicketInput } from '@strata/shared';
import { SAMPLE_TICKETS } from '@/samples';
import { ApiError } from '../triage-api';
import { createFakeApi } from './fake-api';

const fast = () => createFakeApi({ chunkDelayMs: 0, classifyDelayMs: 0 });

async function collect(events: AsyncIterable<StreamEvent>): Promise<StreamEvent[]> {
  const out: StreamEvent[] = [];
  for await (const event of events) out.push(event);
  return out;
}

const sample = (id: string): TicketInput => {
  const found = SAMPLE_TICKETS.find((s) => s.id === id);
  if (!found) throw new Error(`Unknown sample ${id}`);
  return found.input;
};

describe('fake triage stream', () => {
  it('emits the contract sequence: ticket → metadata → summary → draft → done', async () => {
    const events = await collect(fast().triage(sample('outage'), new AbortController().signal));

    // Every event must satisfy the shared schema, exactly like the real SSE stream will.
    for (const event of events) expect(() => StreamEventSchema.parse(event)).not.toThrow();

    const types = events.map((e) => e.type);
    expect(types[0]).toBe('ticket');
    expect(types[1]).toBe('metadata');
    expect(types.at(-1)).toBe('done');
    expect(types.lastIndexOf('summary_delta')).toBeLessThan(types.indexOf('draft_delta'));

    const done = events.at(-1);
    if (done?.type !== 'done') throw new Error('expected done');
    expect(done.ticket.status).toBe('ready_for_review');
    expect(done.ticket.assessment?.metadata.urgency).toBe('critical');
    const summary = events.flatMap((e) => (e.type === 'summary_delta' ? [e.delta] : [])).join('');
    expect(summary).toBe(done.ticket.summary);
  });

  it('falls back to low confidence for unknown tickets and flags them for review', async () => {
    const events = await collect(
      fast().triage({ subject: 'Something odd', body: 'Not sure what is going on here.' }, new AbortController().signal),
    );
    const metadata = events.find((e) => e.type === 'metadata');
    if (metadata?.type !== 'metadata') throw new Error('expected metadata');
    expect(metadata.assessment.metadata.confidence).toBeLessThan(0.6);
    expect(metadata.assessment.needsHumanReview).toBe(true);
  });

  it('flags the prompt-injection sample with a warning', async () => {
    const events = await collect(fast().triage(sample('injection'), new AbortController().signal));
    const metadata = events.find((e) => e.type === 'metadata');
    if (metadata?.type !== 'metadata') throw new Error('expected metadata');
    expect(metadata.assessment.warnings[0]).toMatch(/prompt injection/i);
  });

  it.each([
    ['timeout', 'LLM_TIMEOUT'],
    ['ratelimit', 'LLM_RATE_LIMITED'],
    ['invalid-always', 'LLM_INVALID_OUTPUT'],
    ['error', 'LLM_UNAVAILABLE'],
  ])('[simulate:%s] ends with a typed %s error', async (trigger, code) => {
    const input = { subject: 'Test', body: `Something broke [simulate:${trigger}]` };
    const events = await collect(fast().triage(input, new AbortController().signal));
    const last = events.at(-1);
    expect(last?.type).toBe('error');
    if (last?.type === 'error') expect(last.error.code).toBe(code);
  });

  it('[simulate:invalid] succeeds because the server recovers with a retry', async () => {
    const input = { subject: 'Test', body: 'Something broke [simulate:invalid]' };
    const events = await collect(fast().triage(input, new AbortController().signal));
    expect(events.at(-1)?.type).toBe('done');
  });

  it('stops when the signal is aborted', async () => {
    const api = createFakeApi({ chunkDelayMs: 5, classifyDelayMs: 5 });
    const controller = new AbortController();
    const seen: string[] = [];
    await expect(async () => {
      for await (const event of api.triage(sample('outage'), controller.signal)) {
        seen.push(event.type);
        if (event.type === 'metadata') controller.abort();
      }
    }).rejects.toThrow();
    expect(seen).toEqual(['ticket', 'metadata']);
  });
});

describe('fake confirm', () => {
  async function readyTicketId(api: ReturnType<typeof fast>) {
    const events = await collect(api.triage(sample('billing'), new AbortController().signal));
    const first = events[0];
    if (first?.type !== 'ticket') throw new Error('expected ticket');
    return first.ticket.id;
  }

  it('confirms once, then rejects a second confirm with INVALID_STATE', async () => {
    const api = fast();
    const id = await readyTicketId(api);

    const confirmed = await api.confirm(id, 'Final reply');
    expect(confirmed.status).toBe('confirmed');
    expect(confirmed.finalResponse).toBe('Final reply');

    await expect(api.confirm(id, 'Again')).rejects.toMatchObject({ body: { code: 'INVALID_STATE' } });
  });

  it('rejects unknown tickets and empty replies with typed errors', async () => {
    const api = fast();
    await expect(api.confirm('missing', 'x')).rejects.toBeInstanceOf(ApiError);
    await expect(api.confirm('missing', 'x')).rejects.toMatchObject({ body: { code: 'NOT_FOUND' } });

    const id = await readyTicketId(api);
    await expect(api.confirm(id, '   ')).rejects.toMatchObject({ body: { code: 'VALIDATION_FAILED' } });
  });
});
