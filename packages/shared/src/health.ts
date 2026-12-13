import { z } from 'zod';

export const LLM_PROVIDERS = ['mock'] as const;
export const LlmProviderSchema = z.enum(LLM_PROVIDERS);
export type LlmProvider = z.infer<typeof LlmProviderSchema>;

/** GET /api/health: liveness plus which model the API is wired to, so the UI can show it. */
export const HealthResponseSchema = z.object({
  status: z.literal('ok'),
  provider: LlmProviderSchema,
  model: z.string(),
});
export type HealthResponse = z.infer<typeof HealthResponseSchema>;
