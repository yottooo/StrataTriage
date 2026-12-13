import { describe, expect, it } from 'vitest';
import { extractJson, parseMetadata } from './parse';

const VALID = {
  urgency: 'high',
  category: 'bug',
  sentiment: 'frustrated',
  affectedComponents: ['Export'],
  confidence: 0.8,
  reasoning: 'CSV export fails for every user.',
};

describe('parseMetadata', () => {
  it('accepts a bare JSON object', () => {
    expect(parseMetadata(JSON.stringify(VALID))).toEqual({ ok: true, data: VALID });
  });

  it('extracts JSON from a ```json fence with prose around it', () => {
    const text = `Sure! Here it is:\n\`\`\`json\n${JSON.stringify(VALID)}\n\`\`\`\nLet me know.`;
    expect(parseMetadata(text)).toMatchObject({ ok: true });
  });

  it('reports the failing field so it can be fed back to the model', () => {
    const result = parseMetadata(JSON.stringify({ ...VALID, urgency: 'urgent' }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.problems.join()).toMatch(/^urgency:/);
  });

  it('reports missing JSON and broken JSON without throwing', () => {
    expect(parseMetadata('I cannot classify this.')).toEqual({
      ok: false,
      problems: ['No JSON object found in the answer.'],
    });
    const broken = parseMetadata('{"urgency": "high",}');
    expect(broken.ok).toBe(false);
    if (!broken.ok) expect(broken.problems[0]).toMatch(/^Invalid JSON/);
  });

  it('rejects out-of-range confidence and too many components', () => {
    const result = parseMetadata(
      JSON.stringify({ ...VALID, confidence: 1.4, affectedComponents: ['a', 'b', 'c', 'd', 'e', 'f'] }),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.problems).toHaveLength(2);
  });
});

describe('extractJson', () => {
  it('returns null when there is no object', () => {
    expect(extractJson('no braces here')).toBeNull();
  });
});
