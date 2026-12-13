import { z } from 'zod';
import { ApiErrorBodySchema } from './errors';
import { TicketSchema, TriageAssessmentSchema } from './ticket';

/**
 * Server-sent events emitted by POST /api/tickets/triage, in this order:
 * ticket → metadata → summary_delta* → draft_delta* → done
 * An `error` event can replace any step after `ticket` and ends the stream.
 */
export const StreamEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('ticket'), ticket: TicketSchema }),
  z.object({ type: z.literal('metadata'), assessment: TriageAssessmentSchema }),
  z.object({ type: z.literal('summary_delta'), delta: z.string() }),
  z.object({ type: z.literal('draft_delta'), delta: z.string() }),
  z.object({ type: z.literal('done'), ticket: TicketSchema }),
  z.object({ type: z.literal('error'), error: ApiErrorBodySchema }),
]);
export type StreamEvent = z.infer<typeof StreamEventSchema>;
export type StreamEventType = StreamEvent['type'];
