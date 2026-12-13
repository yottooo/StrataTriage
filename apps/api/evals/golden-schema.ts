import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import { CategorySchema, ErrorCodeSchema, SentimentSchema, TicketInputSchema, UrgencySchema } from '@strata/shared';
import { WARNINGS } from '../src/triage/sanity';

/**
 * The golden set file format. It is validated like any other input at a boundary:
 * a typo in an expected label must fail loudly, not silently score as "wrong".
 */
const WarningKeySchema = z.enum(Object.keys(WARNINGS) as [keyof typeof WARNINGS, ...(keyof typeof WARNINGS)[]]);

const base = {
  id: z.string().regex(/^[a-z0-9-]+$/, 'ids are kebab-case'),
  tags: z.array(z.string()).default([]),
  input: TicketInputSchema,
};

/** A realistic ticket with the labels a careful human agent would give it. */
const QualityCaseSchema = z.object({
  ...base,
  kind: z.literal('quality'),
  expect: z.object({
    urgency: UrgencySchema,
    category: CategorySchema,
    sentiment: SentimentSchema,
    /** Each must appear (case-insensitive substring) in one of the returned components. */
    components: z.array(z.string().min(1)).max(5).default([]),
    needsHumanReview: z.boolean().optional(),
    warning: WarningKeySchema.optional(),
  }),
});

/** Exercises a failure path of the pipeline. Only meaningful with the mock's `[simulate:…]` triggers. */
const PipelineCaseSchema = z.object({
  ...base,
  kind: z.literal('pipeline'),
  expect: z.discriminatedUnion('outcome', [
    z.object({ outcome: z.literal('metadata'), classifyAttempts: z.number().int().min(1).max(2) }),
    z.object({ outcome: z.literal('error'), errorCode: ErrorCodeSchema }),
  ]),
});

export const GoldenCaseSchema = z.discriminatedUnion('kind', [QualityCaseSchema, PipelineCaseSchema]);

export const GoldenSetSchema = z
  .object({ version: z.literal(1), cases: z.array(GoldenCaseSchema).min(1) })
  .superRefine((set, ctx) => {
    const seen = new Set<string>();
    for (const [index, c] of set.cases.entries()) {
      if (seen.has(c.id)) ctx.addIssue({ code: 'custom', path: ['cases', index, 'id'], message: `duplicate id ${c.id}` });
      seen.add(c.id);
    }
  });

export type GoldenCase = z.infer<typeof GoldenCaseSchema>;
export type QualityCase = z.infer<typeof QualityCaseSchema>;
export type PipelineCase = z.infer<typeof PipelineCaseSchema>;
export type GoldenSet = z.infer<typeof GoldenSetSchema>;

export const DEFAULT_GOLDEN_PATH = new URL('./golden.json', import.meta.url);

export class GoldenSetError extends Error {
  override name = 'GoldenSetError';
}

export function parseGoldenSet(raw: unknown): GoldenSet {
  const result = GoldenSetSchema.safeParse(raw);
  if (!result.success) {
    const issues = result.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new GoldenSetError(`Invalid golden set:\n${issues}`);
  }
  return result.data;
}

export async function loadGoldenSet(path: string | URL = DEFAULT_GOLDEN_PATH): Promise<GoldenSet> {
  const text = await readFile(path, 'utf8');
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (err) {
    throw new GoldenSetError(`Golden set is not valid JSON: ${(err as Error).message}`);
  }
  return parseGoldenSet(raw);
}
