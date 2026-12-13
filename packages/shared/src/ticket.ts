import { z } from 'zod';
import { ApiErrorBodySchema } from './errors';

export const URGENCIES = ['low', 'medium', 'high', 'critical'] as const;
export const CATEGORIES = [
  'outage',
  'bug',
  'billing',
  'access',
  'performance',
  'feature_request',
  'how_to',
  'other',
] as const;
export const SENTIMENTS = ['positive', 'neutral', 'frustrated', 'angry'] as const;
export const CUSTOMER_TIERS = ['free', 'pro', 'enterprise'] as const;

export const UrgencySchema = z.enum(URGENCIES);
export const CategorySchema = z.enum(CATEGORIES);
export const SentimentSchema = z.enum(SENTIMENTS);
export const CustomerTierSchema = z.enum(CUSTOMER_TIERS);

export type Urgency = z.infer<typeof UrgencySchema>;
export type Category = z.infer<typeof CategorySchema>;
export type Sentiment = z.infer<typeof SentimentSchema>;
export type CustomerTier = z.infer<typeof CustomerTierSchema>;

export const TICKET_LIMITS = {
  subjectMax: 200,
  bodyMin: 10,
  bodyMax: 5000,
  customerNameMax: 100,
  finalResponseMax: 5000,
} as const;

/**
 * Lone UTF-16 surrogates are allowed in a JS string and in JSON ("\ud800") but are not valid
 * Unicode: they cannot be encoded as UTF-8 and break model providers, logs and databases downstream.
 * With the `u` flag, \p{Surrogate} matches only unpaired halves, so emoji still pass.
 */
const LONE_SURROGATE = /\p{Surrogate}/u;
const wellFormed = (value: string) => !LONE_SURROGATE.test(value);
const MALFORMED = { message: 'Contains invalid characters' };

/** What an agent submits. Enforced at the API boundary and in the form. */
export const TicketInputSchema = z.object({
  subject: z.string().trim().min(1, 'Subject is required').max(TICKET_LIMITS.subjectMax).refine(wellFormed, MALFORMED),
  body: z
    .string()
    .trim()
    .min(TICKET_LIMITS.bodyMin, `Describe the issue in at least ${TICKET_LIMITS.bodyMin} characters`)
    .max(TICKET_LIMITS.bodyMax)
    .refine(wellFormed, MALFORMED),
  customerName: z.string().trim().max(TICKET_LIMITS.customerNameMax).refine(wellFormed, MALFORMED).optional(),
  customerTier: CustomerTierSchema.optional(),
});
export type TicketInput = z.infer<typeof TicketInputSchema>;

/** Structured classification the model must return (validated before use). */
export const TriageMetadataSchema = z.object({
  urgency: UrgencySchema,
  category: CategorySchema,
  sentiment: SentimentSchema,
  affectedComponents: z.array(z.string().min(1).max(60)).max(5),
  confidence: z.number().min(0).max(1),
  reasoning: z.string().max(500),
});
export type TriageMetadata = z.infer<typeof TriageMetadataSchema>;

/** Metadata plus fields derived by the service, never by the model. */
export const TriageAssessmentSchema = z.object({
  metadata: TriageMetadataSchema,
  needsHumanReview: z.boolean(),
  warnings: z.array(z.string()),
});
export type TriageAssessment = z.infer<typeof TriageAssessmentSchema>;

export const TicketStatusSchema = z.enum(['streaming', 'ready_for_review', 'confirmed', 'failed']);
export type TicketStatus = z.infer<typeof TicketStatusSchema>;

export const TicketSchema = z.object({
  id: z.string(),
  input: TicketInputSchema,
  status: TicketStatusSchema,
  assessment: TriageAssessmentSchema.nullable(),
  summary: z.string(),
  draftResponse: z.string(),
  finalResponse: z.string().nullable(),
  promptVersion: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  error: ApiErrorBodySchema.nullable(),
});
export type Ticket = z.infer<typeof TicketSchema>;

export const ConfirmRequestSchema = z.object({
  finalResponse: z
    .string()
    .trim()
    .min(1, 'The reply cannot be empty')
    .max(TICKET_LIMITS.finalResponseMax)
    .refine(wellFormed, MALFORMED),
});
export type ConfirmRequest = z.infer<typeof ConfirmRequestSchema>;

/** GET /api/tickets: newest first. Wrapped in an object so fields (e.g. paging) can be added later. */
export const TicketListResponseSchema = z.object({ tickets: z.array(TicketSchema) });
export type TicketListResponse = z.infer<typeof TicketListResponseSchema>;
