import { z } from 'zod';
import { LlmProviderSchema } from '@strata/shared';

/** Free-tier friendly default: strong enough for structured triage, within Groq's free rate limits. */
export const DEFAULT_GROQ_MODEL = 'openai/gpt-oss-120b';

/**
 * Every setting the API reads from the environment, validated once at startup.
 * A bad value stops the process with a clear message instead of failing on the first request.
 */
const ConfigSchema = z
  .object({
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    HOST: z.string().min(1).default('0.0.0.0'),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
    LLM_PROVIDER: LlmProviderSchema.default('mock'),
    /** Model id for a real provider (ignored by the mock). */
    LLM_MODEL: z.string().min(1).default(DEFAULT_GROQ_MODEL),
    /** Required when LLM_PROVIDER=groq. Secret: never logged, never sent to the client. */
    GROQ_API_KEY: z.string().min(1).optional(),
    /** Delay between streamed chunks of the mock model, so streaming is visible in the UI. */
    MOCK_CHUNK_DELAY_MS: z.coerce.number().int().min(0).max(2000).default(30),
    LLM_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120_000).default(15_000),
    LLM_MAX_RETRIES: z.coerce.number().int().min(0).max(5).default(2),
    /** Below this model confidence a ticket is flagged "Needs human review". */
    REVIEW_CONFIDENCE_THRESHOLD: z.coerce.number().min(0).max(1).default(0.6),
    /** Second, independent classification; disagreement sends the ticket to human review. */
    LLM_CROSS_CHECK: z
      .enum(['true', 'false'])
      .default('true')
      .transform((v) => v === 'true'),
  })
  .superRefine((c, ctx) => {
    if (c.LLM_PROVIDER === 'groq' && !c.GROQ_API_KEY) {
      ctx.addIssue({
        code: 'custom',
        path: ['GROQ_API_KEY'],
        message: 'is required when LLM_PROVIDER=groq (create one at https://console.groq.com/keys)',
      });
    }
  });

export type Config = z.infer<typeof ConfigSchema>;

export class ConfigError extends Error {
  override name = 'ConfigError';
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  // Empty strings (e.g. `PORT=` in a .env file) mean "not set", so the default applies.
  const cleaned = Object.fromEntries(Object.entries(env).filter(([, value]) => value !== ''));
  const result = ConfigSchema.safeParse(cleaned);
  if (!result.success) {
    const issues = result.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new ConfigError(`Invalid environment configuration:\n${issues}`);
  }
  return result.data;
}

/** Model name reported by /api/health and in logs. */
export function modelName(config: Config): string {
  switch (config.LLM_PROVIDER) {
    case 'mock':
      return 'mock-recorded';
    case 'groq':
      return config.LLM_MODEL;
  }
}
