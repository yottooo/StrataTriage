import type { Ticket, TriageAssessment } from '@strata/shared';
import { initialSessionState, sessionReducer, type SessionAction, type SessionState } from './session-reducer';

const ticket: Ticket = {
  id: 't1',
  input: { subject: 'API down', body: 'All requests fail with 500' },
  status: 'streaming',
  assessment: null,
  summary: '',
  draftResponse: '',
  finalResponse: null,
  promptVersion: 'v1',
  createdAt: '2026-12-13T10:00:00.000Z',
  updatedAt: '2026-12-13T10:00:00.000Z',
  error: null,
};

const assessment: TriageAssessment = {
  metadata: {
    urgency: 'critical',
    category: 'outage',
    sentiment: 'frustrated',
    affectedComponents: ['API'],
    confidence: 0.9,
    reasoning: 'Service down',
  },
  needsHumanReview: false,
  warnings: [],
};

const run = (actions: SessionAction[], state: SessionState = initialSessionState) =>
  actions.reduce(sessionReducer, state);

describe('sessionReducer', () => {
  it('builds a ticket from the stream events and selects it', () => {
    const state = run([
      { type: 'submit_started' },
      { type: 'event', ticketId: 't1', event: { type: 'ticket', ticket } },
      { type: 'event', ticketId: 't1', event: { type: 'metadata', assessment } },
      { type: 'event', ticketId: 't1', event: { type: 'summary_delta', delta: 'API ' } },
      { type: 'event', ticketId: 't1', event: { type: 'summary_delta', delta: 'is down.' } },
      { type: 'event', ticketId: 't1', event: { type: 'draft_delta', delta: 'Hi,' } },
    ]);

    expect(state.pending).toBe(false);
    expect(state.activeId).toBe('t1');
    expect(state.order).toEqual(['t1']);
    expect(state.tickets.t1).toMatchObject({ summary: 'API is down.', draftResponse: 'Hi,', assessment });
  });

  it('marks the ticket failed on an error event', () => {
    const error = { code: 'LLM_TIMEOUT' as const, message: 'Too slow', retryable: true };
    const state = run([
      { type: 'event', ticketId: 't1', event: { type: 'ticket', ticket } },
      { type: 'event', ticketId: 't1', event: { type: 'error', error } },
    ]);
    expect(state.tickets.t1).toMatchObject({ status: 'failed', error });
  });

  it('does not let a late stream failure overwrite a finished ticket', () => {
    const done = { ...ticket, status: 'ready_for_review' as const };
    const state = run([
      { type: 'event', ticketId: 't1', event: { type: 'ticket', ticket } },
      { type: 'event', ticketId: 't1', event: { type: 'done', ticket: done } },
      { type: 'stream_failed', ticketId: 't1', error: { code: 'CANCELLED', message: 'x', retryable: true } },
    ]);
    expect(state.tickets.t1?.status).toBe('ready_for_review');
    expect(state.tickets.t1?.error).toBeNull();
  });

  it('keeps draft edits separate from the AI draft and can reset them', () => {
    const edited = run([
      { type: 'event', ticketId: 't1', event: { type: 'ticket', ticket } },
      { type: 'draft_edited', ticketId: 't1', text: 'My reply' },
    ]);
    expect(edited.drafts.t1).toBe('My reply');
    expect(edited.tickets.t1?.draftResponse).toBe('');

    const reset = sessionReducer(edited, { type: 'draft_reset', ticketId: 't1' });
    expect(reset.drafts).not.toHaveProperty('t1');
  });

  it('replaces a failed ticket on retry instead of duplicating it', () => {
    const error = { code: 'LLM_TIMEOUT' as const, message: 'Too slow', retryable: true };
    const retried = { ...ticket, id: 't2' };
    const state = run([
      { type: 'event', ticketId: 't1', event: { type: 'ticket', ticket } },
      { type: 'event', ticketId: 't1', event: { type: 'error', error } },
      { type: 'draft_edited', ticketId: 't1', text: 'stale' },
      { type: 'submit_started', replaces: 't1' },
      { type: 'event', ticketId: 't2', event: { type: 'ticket', ticket: retried } },
    ]);
    expect(state.order).toEqual(['t2']);
    expect(state.tickets).not.toHaveProperty('t1');
    expect(state.drafts).not.toHaveProperty('t1');
    expect(state).toMatchObject({ activeId: 't2', replacing: null });
  });

  it('keeps the failed ticket when the retry fails before creating a new one', () => {
    const error = { code: 'LLM_UNAVAILABLE' as const, message: 'Down', retryable: true };
    const state = run([
      { type: 'event', ticketId: 't1', event: { type: 'ticket', ticket } },
      { type: 'submit_started', replaces: 't1' },
      { type: 'submit_failed', error },
    ]);
    expect(state.order).toEqual(['t1']);
    expect(state.replacing).toBeNull();
  });

  it('records an error raised before any ticket exists', () => {
    const error = { code: 'VALIDATION_FAILED' as const, message: 'Bad input', retryable: false };
    const state = run([{ type: 'submit_started' }, { type: 'submit_failed', error }]);
    expect(state).toMatchObject({ pending: false, submitError: error, order: [] });
  });
});
