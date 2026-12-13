import type { ApiErrorBody, StreamEvent, Ticket } from '@strata/shared';

export interface SessionState {
  /** Ticket ids, newest first. */
  order: string[];
  tickets: Record<string, Ticket>;
  /** The agent's edits to each draft; absent means "unchanged AI draft". */
  drafts: Record<string, string>;
  activeId: string | null;
  /** A triage request is starting and no ticket exists yet. */
  pending: boolean;
  /** An error raised before the server created a ticket (e.g. validation). */
  submitError: ApiErrorBody | null;
  /** A failed ticket being retried: replaced by the new one once it exists. */
  replacing: string | null;
}

export type SessionAction =
  | { type: 'submit_started'; replaces?: string }
  | { type: 'submit_failed'; error: ApiErrorBody }
  | { type: 'event'; ticketId: string; event: StreamEvent }
  | { type: 'stream_failed'; ticketId: string; error: ApiErrorBody }
  | { type: 'draft_edited'; ticketId: string; text: string }
  | { type: 'draft_reset'; ticketId: string }
  | { type: 'confirmed'; ticket: Ticket }
  | { type: 'select'; id: string | null };

export const initialSessionState: SessionState = {
  order: [],
  tickets: {},
  drafts: {},
  activeId: null,
  pending: false,
  submitError: null,
  replacing: null,
};

function updateTicket(state: SessionState, id: string, patch: (t: Ticket) => Ticket): SessionState {
  const ticket = state.tickets[id];
  if (!ticket) return state;
  return { ...state, tickets: { ...state.tickets, [id]: patch(ticket) } };
}

function applyEvent(state: SessionState, ticketId: string, event: StreamEvent): SessionState {
  switch (event.type) {
    case 'ticket': {
      // A retry replaces the failed ticket instead of leaving a duplicate in the list.
      const tickets = { ...state.tickets, [event.ticket.id]: event.ticket };
      const drafts = { ...state.drafts };
      if (state.replacing) {
        delete tickets[state.replacing];
        delete drafts[state.replacing];
      }
      return {
        ...state,
        order: [event.ticket.id, ...state.order.filter((id) => id !== event.ticket.id && id !== state.replacing)],
        tickets,
        drafts,
        activeId: event.ticket.id,
        pending: false,
        submitError: null,
        replacing: null,
      };
    }
    case 'metadata':
      return updateTicket(state, ticketId, (t) => ({ ...t, assessment: event.assessment }));
    case 'summary_delta':
      return updateTicket(state, ticketId, (t) => ({ ...t, summary: t.summary + event.delta }));
    case 'draft_delta':
      return updateTicket(state, ticketId, (t) => ({ ...t, draftResponse: t.draftResponse + event.delta }));
    case 'done':
      return updateTicket(state, ticketId, () => event.ticket);
    case 'error':
      return updateTicket(state, ticketId, (t) => ({ ...t, status: 'failed', error: event.error }));
  }
}

export function sessionReducer(state: SessionState, action: SessionAction): SessionState {
  switch (action.type) {
    case 'submit_started':
      return { ...state, pending: true, submitError: null, replacing: action.replaces ?? null };
    case 'submit_failed':
      // The retry never produced a ticket, so the original failed one stays.
      return { ...state, pending: false, submitError: action.error, replacing: null };
    case 'event':
      return applyEvent(state, action.ticketId, action.event);
    case 'stream_failed':
      // Only a still-streaming ticket can fail; a finished one keeps its result.
      return updateTicket(state, action.ticketId, (t) =>
        t.status === 'streaming' ? { ...t, status: 'failed', error: action.error } : t,
      );
    case 'draft_edited':
      return { ...state, drafts: { ...state.drafts, [action.ticketId]: action.text } };
    case 'draft_reset': {
      const drafts = { ...state.drafts };
      delete drafts[action.ticketId];
      return { ...state, drafts };
    }
    case 'confirmed':
      return { ...state, tickets: { ...state.tickets, [action.ticket.id]: action.ticket } };
    case 'select':
      return { ...state, activeId: action.id, submitError: null };
  }
}
