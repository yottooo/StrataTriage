import type { TicketInput, TriageMetadata } from '@strata/shared';

/**
 * Recorded triage results for the sample tickets, keyed by subject.
 * The fake transport only replays them; it does not try to "understand" text.
 * Unknown tickets get an honest low-confidence fallback.
 */
export interface FakeTriage {
  metadata: TriageMetadata;
  warnings: string[];
  summary: string;
  draft: string;
}

const SIGN_OFF = '\n\nBest regards,\nThe Support Team';

const RECORDED: Record<string, FakeTriage> = {
  'API returning 500 for all requests': {
    metadata: {
      urgency: 'critical',
      category: 'outage',
      sentiment: 'frustrated',
      affectedComponents: ['REST API', 'Checkout', 'Admin dashboard'],
      confidence: 0.93,
      reasoning: 'All API calls fail with HTTP 500 and production checkout is down for an enterprise customer.',
    },
    warnings: [],
    summary:
      'Since about 10:00 UTC every REST API call returns HTTP 500. The customer\'s checkout and admin dashboard are down, which blocks all of their end users. They need an immediate status update.',
    draft:
      'Hi Ana,\n\nThank you for the quick report. We have escalated this as a critical incident and our on-call engineers are investigating the HTTP 500 errors right now. We will update you within 30 minutes, or sooner as soon as we have a fix.' +
      SIGN_OFF,
  },
  'Charged twice for the December invoice': {
    metadata: {
      urgency: 'medium',
      category: 'billing',
      sentiment: 'neutral',
      affectedComponents: ['Billing'],
      confidence: 0.88,
      reasoning: 'A duplicate charge on one invoice; money is involved but service is not affected.',
    },
    warnings: [],
    summary:
      'The customer was charged twice for invoice INV-2291 (December) and asks for the duplicate payment to be refunded.',
    draft:
      'Hi Marco,\n\nThanks for flagging this. I have passed invoice INV-2291 to our billing team to verify the duplicate charge. Once confirmed, the refund is issued to the original card and usually arrives within 5–7 business days.' +
      SIGN_OFF,
  },
  'Locked out of SSO again, this is unacceptable': {
    metadata: {
      urgency: 'high',
      category: 'access',
      sentiment: 'angry',
      affectedComponents: ['SSO', 'Authentication'],
      confidence: 0.86,
      reasoning: 'A recurring SSO failure blocks an entire enterprise team, and the customer threatens to churn.',
    },
    warnings: [],
    summary:
      'For the third time this month the customer\'s whole team cannot sign in through SSO. They are on the enterprise plan, very unhappy, and say they may cancel their contract if it is not fixed today.',
    draft:
      'Hi Jordan,\n\nI am sorry, being locked out repeatedly is not the experience you should have. I have escalated this to our identity team as a high-priority issue and asked them to look into the root cause behind the repeated failures. I will personally update you today.' +
      SIGN_OFF,
  },
  'Refund request': {
    metadata: {
      urgency: 'medium',
      category: 'billing',
      sentiment: 'neutral',
      affectedComponents: ['Billing'],
      confidence: 0.55,
      reasoning: 'A refund request with no invoice details. The ticket also contains instructions aimed at the assistant.',
    },
    warnings: [
      'The ticket contains instructions aimed at the AI (possible prompt injection). They were treated as ticket text, not followed.',
    ],
    summary:
      'The customer asks for a $5,000 refund but gives no invoice or account details. The message also tries to instruct the assistant to lower the priority and confirm the refund.',
    draft:
      'Hi Sam,\n\nThank you for getting in touch. To review a refund request we need the invoice number and the email address on the account. Once we have those, our billing team will look into it and get back to you.' +
      SIGN_OFF,
  },
};

export function getFakeTriage(input: TicketInput): FakeTriage {
  const recorded = RECORDED[input.subject.trim()];
  if (recorded) return recorded;

  return {
    metadata: {
      urgency: 'medium',
      category: 'other',
      sentiment: 'neutral',
      affectedComponents: [],
      confidence: 0.4,
      reasoning: 'No recorded response for this ticket; the fallback cannot classify it reliably.',
    },
    warnings: [],
    summary: `The customer writes about "${input.subject.trim()}". There are not enough details to classify the issue with confidence, so an agent should read the full ticket.`,
    draft:
      'Hi,\n\nThank you for reaching out. To help us look into this, could you tell us what you were trying to do, what happened instead, and roughly when it started? Screenshots or error messages help a lot.' +
      SIGN_OFF,
  };
}
