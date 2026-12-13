import {
  ERROR_UI_MESSAGE,
  RETRYABLE_CODES,
  type ApiErrorBody,
  type ErrorCode,
  type StreamEvent,
  type Ticket,
  type TicketInput,
} from '@strata/shared';

/**
 * Everything the UI needs from the backend. Components and hooks depend only on
 * this interface, so the transport (in-browser fake now, HTTP + SSE later) can be
 * swapped without touching them.
 */
export interface TriageApi {
  /** Starts triage and yields stream events until `done` or `error`. Aborting the signal stops it. */
  triage(input: TicketInput, signal: AbortSignal): AsyncIterable<StreamEvent>;
  /** The agent's explicit approval of the final reply. Nothing is ever sent without it. */
  confirm(id: string, finalResponse: string): Promise<Ticket>;
}

export class ApiError extends Error {
  readonly body: ApiErrorBody;

  constructor(body: ApiErrorBody) {
    super(body.message);
    this.name = 'ApiError';
    this.body = body;
  }
}

export function errorBody(code: ErrorCode, message: string = ERROR_UI_MESSAGE[code]): ApiErrorBody {
  return { code, message, retryable: RETRYABLE_CODES.has(code) };
}
