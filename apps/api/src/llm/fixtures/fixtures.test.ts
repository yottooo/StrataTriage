import { describe, expect, it } from 'vitest';
import { SAMPLE_TICKETS } from '@strata/shared';
import { fallbackResponse, findScripted } from './index';

describe('scripted answers', () => {
  it.each(SAMPLE_TICKETS.filter((s) => s.id !== 'vague'))('has one for the $label sample', (sample) => {
    expect(findScripted(sample.input)).not.toEqual(fallbackResponse(sample.input.subject));
  });

  it('has none for the Vague sample, so it shows the low-confidence fallback', () => {
    const vague = SAMPLE_TICKETS.find((s) => s.id === 'vague')!;
    expect(findScripted(vague.input)).toEqual(fallbackResponse(vague.input.subject));
  });

  it('ignores [simulate:…] markers and surrounding whitespace when matching', () => {
    const outage = SAMPLE_TICKETS.find((s) => s.id === 'outage')!.input;
    const marked = { ...outage, body: `  ${outage.body} [simulate:fenced]\n` };
    expect(findScripted(marked)).toEqual(findScripted(outage));
  });
});
