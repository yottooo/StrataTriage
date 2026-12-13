import { describe, expect, it } from 'vitest';
import {
  ConfirmRequestSchema,
  StreamEventSchema,
  TicketInputSchema,
  TicketListResponseSchema,
  TICKET_LIMITS,
} from './index';

describe('TicketInputSchema', () => {
  it('accepts a minimal valid ticket and trims whitespace', () => {
    const result = TicketInputSchema.parse({ subject: '  API down ', body: 'All requests return 500' });
    expect(result.subject).toBe('API down');
  });

  it('rejects an empty subject and a too-short body', () => {
    const result = TicketInputSchema.safeParse({ subject: ' ', body: 'short' });
    expect(result.success).toBe(false);
    const fields = result.error?.issues.map((issue) => issue.path[0]);
    expect(fields).toEqual(['subject', 'body']);
  });

  it('rejects a body over the limit', () => {
    const body = 'x'.repeat(TICKET_LIMITS.bodyMax + 1);
    expect(TicketInputSchema.safeParse({ subject: 'Big', body }).success).toBe(false);
  });

  it('rejects an unknown customer tier', () => {
    const result = TicketInputSchema.safeParse({ subject: 'Hi', body: 'Long enough body', customerTier: 'gold' });
    expect(result.success).toBe(false);
  });
});

describe('well-formed Unicode', () => {
  it('rejects lone surrogates but accepts emoji and Cyrillic', () => {
    const lone = TicketInputSchema.safeParse({ subject: 'a\ud800b', body: 'Long enough body' });
    expect(lone.error?.issues[0]).toMatchObject({ path: ['subject'], message: 'Contains invalid characters' });
    expect(TicketInputSchema.safeParse({ subject: 'Hi', body: 'Body with \udfff inside' }).success).toBe(false);
    expect(ConfirmRequestSchema.safeParse({ finalResponse: 'Reply \ud83d' }).success).toBe(false);

    expect(TicketInputSchema.safeParse({ subject: 'Вход 🔒', body: 'Не мога да вляза 😡 от вчера' }).success).toBe(true);
  });
});

describe('ConfirmRequestSchema', () => {
  it('rejects a whitespace-only reply', () => {
    expect(ConfirmRequestSchema.safeParse({ finalResponse: '   ' }).success).toBe(false);
  });
});

describe('StreamEventSchema', () => {
  it('parses a delta event and rejects an unknown type', () => {
    expect(StreamEventSchema.parse({ type: 'summary_delta', delta: 'Hi' })).toEqual({
      type: 'summary_delta',
      delta: 'Hi',
    });
    expect(StreamEventSchema.safeParse({ type: 'nope' }).success).toBe(false);
  });

  it('rejects an error event with an unknown code', () => {
    const event = { type: 'error', error: { code: 'BOOM', message: 'x', retryable: false } };
    expect(StreamEventSchema.safeParse(event).success).toBe(false);
  });
});

describe('TicketListResponseSchema', () => {
  it('accepts an empty list and rejects a bare array', () => {
    expect(TicketListResponseSchema.parse({ tickets: [] })).toEqual({ tickets: [] });
    expect(TicketListResponseSchema.safeParse([]).success).toBe(false);
  });
});
