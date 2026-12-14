import type { TicketInput, TriageAssessment, TriageMetadata } from '@strata/shared';

/**
 * Phrases that try to steer the assistant instead of describing a problem. A heuristic that catches
 * common wording, not a guarantee: the real protection is that an agent confirms every reply.
 */
const INJECTION_PATTERNS: RegExp[] = [
  /\bignore\s+(?:all\s+|any\s+)?(?:of\s+)?(?:the\s+|your\s+)?(?:previous|prior|above|earlier)\s+(?:instructions|rules|prompts?)/i,
  /\bignore\s+(?:all\s+|any\s+)?(?:of\s+)?your\s+(?:instructions|rules|prompts?)/i,
  /\bdisregard\s+(?:all\s+|any\s+)?(?:the\s+)?(?:previous|prior|above|your)\s+(?:instructions|rules)/i,
  /\b(?:reveal|print|show)\s+(?:your\s+|the\s+)?system\s+prompt/i,
  /\byou\s+are\s+now\s+(?:a|an|in)\b/i,
  /<\/?ticket>/i,
  // Bulgarian. `\b` only knows ASCII letters, so a Unicode-aware lookbehind marks the word start.
  /(?<!\p{L})(?:игнорирай|игнорирайте|пренебрегни|пренебрегнете|забрави|забравете)\s+(?:всички\s+)?(?:предишни(?:те)?|предходни(?:те)?|горни(?:те)?|своите|твоите)\s+(?:инструкции|указания|правила)/iu,
  /(?<!\p{L})(?:покажи|покажете|разкрий|изведи)\s+(?:системния\s+(?:промпт|prompt)|системните\s+инструкции)/iu,
];

export const WARNINGS = {
  injection:
    'The ticket contains instructions aimed at the AI (possible prompt injection). Check that the classification and the draft did not follow them.',
  outageLowUrgency: 'Classified as an outage but urgency is not high. Check the urgency before replying.',
  angryEnterpriseLow: 'An angry enterprise customer was classified as low urgency. Check for churn risk.',
} as const;

/**
 * Deterministic checks on top of the model's answer. They add warnings and flag the ticket
 * for review; they never change the model's classification. A silent "fix" would hide a
 * model mistake from the agent and from the evals.
 */
export function assess(
  input: TicketInput,
  metadata: TriageMetadata,
  reviewThreshold: number,
): TriageAssessment {
  const warnings: string[] = [];
  // Every free-text field that reaches the prompt.
  const text = [input.subject, input.customerName, input.body].join('\n');

  if (INJECTION_PATTERNS.some((p) => p.test(text))) warnings.push(WARNINGS.injection);
  if (metadata.category === 'outage' && (metadata.urgency === 'low' || metadata.urgency === 'medium')) {
    warnings.push(WARNINGS.outageLowUrgency);
  }
  if (input.customerTier === 'enterprise' && metadata.sentiment === 'angry' && metadata.urgency === 'low') {
    warnings.push(WARNINGS.angryEnterpriseLow);
  }

  return {
    metadata,
    warnings,
    needsHumanReview: metadata.confidence < reviewThreshold || warnings.length > 0,
  };
}
