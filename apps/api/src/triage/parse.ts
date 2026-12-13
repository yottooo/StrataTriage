import { TriageMetadataSchema, type TriageMetadata } from '@strata/shared';

export type ParseResult = { ok: true; data: TriageMetadata } | { ok: false; problems: string[] };

/**
 * Pulls the JSON object out of a model answer. Models often wrap JSON in ```json fences
 * or add a sentence around it; both are tolerated. Anything else is reported, not guessed.
 */
export function extractJson(text: string): string | null {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
  const candidate = fenced?.[1] ?? text;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  return start !== -1 && end > start ? candidate.slice(start, end + 1) : null;
}

/** Model text → JSON → Zod. The result is either validated metadata or a list of problems to feed back. */
export function parseMetadata(text: string): ParseResult {
  const json = extractJson(text);
  if (json === null) return { ok: false, problems: ['No JSON object found in the answer.'] };

  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch (err) {
    return { ok: false, problems: [`Invalid JSON: ${(err as Error).message}`] };
  }

  const result = TriageMetadataSchema.safeParse(value);
  if (result.success) return { ok: true, data: result.data };
  return {
    ok: false,
    problems: result.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`),
  };
}
