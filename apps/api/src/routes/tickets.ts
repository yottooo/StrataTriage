import type { FastifyPluginAsync } from 'fastify';
import {
  ConfirmRequestSchema,
  TicketInputSchema,
  type TicketListResponse,
} from '@strata/shared';
import { sendError } from '../lib/http-errors';
import { redact } from '../lib/redact';
import { errorBody } from '../llm/errors';
import { openSse } from '../lib/sse';
import type { TicketStore } from '../store/ticket-store';
import type { TriageService } from '../triage/triage-service';

export interface TicketRoutesOptions {
  triage: TriageService;
  store: TicketStore;
}

/** First Zod issue as a readable message, e.g. "body: Describe the issue in at least 10 characters". */
function firstIssue(error: { issues: { path: PropertyKey[]; message: string }[] }): string {
  const issue = error.issues[0];
  if (!issue) return 'The request is invalid.';
  return issue.path.length ? `${issue.path.join('.')}: ${issue.message}` : issue.message;
}

/** Route handlers stay thin: validate → call the store or the triage service → respond. */
export const ticketRoutes: FastifyPluginAsync<TicketRoutesOptions> = async (app, { triage, store }) => {
  /**
   * Streams one triage run as SSE: ticket → metadata → summary_delta* → draft_delta* → done,
   * or an `error` event that ends the stream. The store is updated as events pass through,
   * so GET /tickets/:id always reflects what the client has seen.
   */
  app.post('/tickets/triage', async (request, reply) => {
    const parsed = TicketInputSchema.safeParse(request.body);
    // Invalid input fails as plain JSON 400, before any stream starts.
    if (!parsed.success) return sendError(reply, 'VALIDATION_FAILED', firstIssue(parsed.error));

    let ticket = store.create(parsed.data, triage.promptVersion);
    const sse = openSse(reply);

    // The client closed the tab or pressed Cancel: stop the model calls instead of paying for them.
    const controller = new AbortController();
    reply.raw.on('close', () => {
      if (!reply.raw.writableFinished) controller.abort();
    });

    sse.send({ type: 'ticket', ticket });
    let failed = false;
    try {
      for await (const event of triage.triage(parsed.data, { signal: controller.signal, requestId: request.id })) {
        switch (event.type) {
          case 'metadata':
            ticket = store.update(ticket.id, { assessment: event.assessment });
            break;
          case 'summary_delta':
            ticket = store.update(ticket.id, { summary: ticket.summary + event.delta });
            break;
          case 'draft_delta':
            ticket = store.update(ticket.id, { draftResponse: ticket.draftResponse + event.delta });
            break;
          case 'error':
            failed = true;
            ticket = store.update(ticket.id, { status: 'failed', error: event.error });
            break;
        }
        sse.send(event);
      }

      if (!failed) {
        ticket = store.update(ticket.id, { status: 'ready_for_review' });
        sse.send({ type: 'done', ticket });
      }
    } catch (err) {
      // After hijack() Fastify's error handler can no longer answer, so a bug here is
      // turned into the same typed error event the service would send.
      request.log.error({ event: 'triage_stream_failed', error: redact(err instanceof Error ? err.message : String(err)) });
      const error = errorBody('INTERNAL');
      ticket = store.update(ticket.id, { status: 'failed', error });
      sse.send({ type: 'error', error });
    }
    request.log.info({ event: 'triage_finished', ticketId: ticket.id, status: ticket.status, code: ticket.error?.code });
    sse.end();
  });

  app.get('/tickets', async (): Promise<TicketListResponse> => ({ tickets: store.list() }));

  app.get<{ Params: { id: string } }>('/tickets/:id', async (request, reply) => {
    const ticket = store.get(request.params.id);
    return ticket ?? sendError(reply, 'NOT_FOUND', 'Ticket not found.');
  });

  /** The agent's explicit approval. It only records the final reply: nothing is sent automatically. */
  app.post<{ Params: { id: string } }>('/tickets/:id/confirm', async (request, reply) => {
    const ticket = store.get(request.params.id);
    if (!ticket) return sendError(reply, 'NOT_FOUND', 'Ticket not found.');
    if (ticket.status !== 'ready_for_review') {
      return sendError(reply, 'INVALID_STATE', `Only a ticket that is ready for review can be confirmed (status: ${ticket.status}).`);
    }
    const parsed = ConfirmRequestSchema.safeParse(request.body);
    if (!parsed.success) return sendError(reply, 'VALIDATION_FAILED', firstIssue(parsed.error));

    return store.update(ticket.id, { status: 'confirmed', finalResponse: parsed.data.finalResponse });
  });
};
