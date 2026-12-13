import { useCallback, useEffect, useMemo, useReducer, useRef } from 'react';
import type { TicketInput } from '@strata/shared';
import { ApiError, errorBody, type TriageApi } from '../api';
import { initialSessionState, sessionReducer } from '../state/session-reducer';

/**
 * Owns the agent's session: runs one triage stream at a time, feeds its events
 * into the reducer, and exposes the actions the UI needs.
 */
export function useTriageSession(api: TriageApi) {
  const [state, dispatch] = useReducer(sessionReducer, initialSessionState);
  const abortRef = useRef<AbortController | null>(null);

  // Stop any running stream when the workspace unmounts.
  useEffect(() => () => abortRef.current?.abort(), []);

  const submit = useCallback(
    async (input: TicketInput, replaces?: string) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      dispatch({ type: 'submit_started', replaces });

      let ticketId: string | null = null;
      try {
        for await (const event of api.triage(input, controller.signal)) {
          if (event.type === 'ticket') ticketId = event.ticket.id;
          if (ticketId === null) {
            if (event.type === 'error') dispatch({ type: 'submit_failed', error: event.error });
            continue;
          }
          dispatch({ type: 'event', ticketId, event });
        }
        // A stream that closes without `done`/`error` leaves the ticket streaming: mark it failed.
        if (ticketId) {
          dispatch({ type: 'stream_failed', ticketId, error: errorBody('INTERNAL', 'The stream ended unexpectedly.') });
        }
      } catch (err) {
        const error = controller.signal.aborted
          ? errorBody('CANCELLED')
          : err instanceof ApiError
            ? err.body
            : errorBody('INTERNAL');
        if (ticketId) dispatch({ type: 'stream_failed', ticketId, error });
        else dispatch({ type: 'submit_failed', error });
      } finally {
        if (abortRef.current === controller) abortRef.current = null;
      }
    },
    [api],
  );

  const cancel = useCallback(() => abortRef.current?.abort(), []);

  const confirm = useCallback(
    async (ticketId: string, finalResponse: string) => {
      const ticket = await api.confirm(ticketId, finalResponse);
      dispatch({ type: 'confirmed', ticket });
    },
    [api],
  );

  const actions = useMemo(
    () => ({
      submit,
      cancel,
      confirm,
      retry: (ticketId: string) => {
        const ticket = state.tickets[ticketId];
        if (ticket) void submit(ticket.input, ticketId);
      },
      editDraft: (ticketId: string, text: string) => dispatch({ type: 'draft_edited', ticketId, text }),
      resetDraft: (ticketId: string) => dispatch({ type: 'draft_reset', ticketId }),
      select: (id: string | null) => dispatch({ type: 'select', id }),
    }),
    [submit, cancel, confirm, state.tickets],
  );

  const isBusy = state.pending || state.order.some((id) => state.tickets[id]?.status === 'streaming');

  return { state, isBusy, ...actions };
}
