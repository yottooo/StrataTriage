import type { TicketInput, TriageAssessment, TriageMetadata } from '@strata/shared';

/** Phrases that try to steer the assistant instead of describing a problem. */
const INJECTION_PATTERNS: RegExp[] = [
  /\bignore\s+(?:all\s+|any\s+)?(?:the\s+)?(?:previous|prior|above|earlier)\s+(?:instructions|rules|prompts?)/i,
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
    'The ticket contains instructions aimed at the AI (possible prompt injection). They were treated as ticket text, not followed.',
  outageLowUrgency: 'Classified as an outage but urgency is not high. Check the urgency before replying.',
  angryEnterpriseLow: 'An angry enterprise customer was classified as low urgency. Check for churn risk.',
  crossCheckUnavailable:
    'An independent cross-check classification could not be completed, so the labels are not fully cross-checked.',
} as const;

/** The labels a cross-check compares. Components and wording are free text and expected to vary. */
const CHECKED_LABELS = ['urgency', 'category', 'sentiment'] as const;

/** Result of the cross-check classifications that ran next to the primary one. */
export interface CrossCheck {
  /** Cross-check classifications that completed and validated. */
  results: TriageMetadata[];
  /** True when at least one cross-check errored or was invalid. */
  failed: boolean;
}

/**
 * Labels on which any cross-check disagrees with the primary classification.
 * Self-reported confidence is poorly calibrated (a model says 0.9 when it is wrong);
 * disagreement between independent runs is a better signal that a label is a judgement call.
 */
export function disagreements(primary: TriageMetadata, checks: readonly TriageMetadata[]): string[] {
  return CHECKED_LABELS.flatMap((label) => {
    const others = [...new Set(checks.map((c) => c[label]).filter((v) => v !== primary[label]))];
    return others.length > 0 ? [`${label} (${[primary[label], ...others].join(' or ')})`] : [];
  });
}

export function crossCheckWarning(labels: string[]): string {
  return `An independent cross-check classification disagreed on ${labels.join(', ')}. Check these labels before replying.`;
}

/**
 * Deterministic checks on top of the model's answer. They add warnings and flag the ticket
 * for review; they never change the model's classification. A silent "fix" would hide a
 * model mistake from the agent and from the evals.
 *
 * `crossCheck` is `undefined` when cross-checking is off. A failed cross-check counts as
 * "not verified", so the ticket is reviewed.
 */
export function assess(
  input: TicketInput,
  metadata: TriageMetadata,
  reviewThreshold: number,
  crossCheck?: CrossCheck,
): TriageAssessment {
  const warnings: string[] = [];
  const text = `${input.subject}\n${input.body}`;

  if (INJECTION_PATTERNS.some((p) => p.test(text))) warnings.push(WARNINGS.injection);
  if (metadata.category === 'outage' && (metadata.urgency === 'low' || metadata.urgency === 'medium')) {
    warnings.push(WARNINGS.outageLowUrgency);
  }
  if (input.customerTier === 'enterprise' && metadata.sentiment === 'angry' && metadata.urgency === 'low') {
    warnings.push(WARNINGS.angryEnterpriseLow);
  }
  if (crossCheck) {
    const labels = disagreements(metadata, crossCheck.results);
    if (labels.length > 0) warnings.push(crossCheckWarning(labels));
    if (crossCheck.failed) warnings.push(WARNINGS.crossCheckUnavailable);
  }

  return {
    metadata,
    warnings,
    needsHumanReview: metadata.confidence < reviewThreshold || warnings.length > 0,
  };
}
