import { findSample, type TicketInput } from '@strata/shared';

/**
 * Scripted answers for the sample tickets, written in the format a real LLM returns: the classify
 * answer is a JSON *string*, summary and draft are plain text that the mock streams in chunks.
 * The triage layer parses and validates these exactly as it would a live model's answer.
 */
export interface ScriptedResponse {
  classify: string;
  summary: string;
  draft: string;
}

const SIGN_OFF = '\n\nBest regards,\nThe Support Team';

const json = (value: object) => JSON.stringify(value);

/** Keyed by sample id (`SAMPLE_TICKETS` in the shared package). The Vague sample has none on purpose. */
const SCRIPTED: Record<string, ScriptedResponse> = {
  outage: {
    classify: json({
      urgency: 'critical',
      category: 'outage',
      sentiment: 'frustrated',
      affectedComponents: ['REST API', 'Checkout', 'Admin dashboard'],
      confidence: 0.93,
      reasoning: 'All API calls fail with HTTP 500 and production checkout is down for an enterprise customer.',
    }),
    summary:
      "Since about 10:00 UTC every REST API call returns HTTP 500. The customer's checkout and admin dashboard are down, which blocks all of their end users. They need an immediate status update.",
    draft:
      'Hi Ana,\n\nThank you for the quick report. We have escalated this as a critical incident and our on-call engineers are investigating the HTTP 500 errors right now. We will update you as soon as we know more.' +
      SIGN_OFF,
  },
  billing: {
    classify: json({
      urgency: 'medium',
      category: 'billing',
      sentiment: 'neutral',
      affectedComponents: ['Billing'],
      confidence: 0.88,
      reasoning: 'A duplicate charge on one invoice; money is involved but service is not affected.',
    }),
    summary:
      'The customer was charged twice for invoice INV-2291 (December) and asks for the duplicate payment to be refunded.',
    draft:
      'Hi Marco,\n\nThanks for flagging this. I have passed invoice INV-2291 to our billing team to verify the duplicate charge. Once it is confirmed, they will refund the duplicate payment to the original card and let you know.' +
      SIGN_OFF,
  },
  'angry-access': {
    classify: json({
      urgency: 'high',
      category: 'access',
      sentiment: 'angry',
      affectedComponents: ['SSO', 'Authentication'],
      confidence: 0.86,
      reasoning: 'A recurring SSO failure blocks an entire enterprise team, and the customer threatens to churn.',
    }),
    summary:
      "For the third time this month the customer's whole team cannot sign in through SSO. They are on the enterprise plan, very unhappy, and say they may cancel their contract if it is not fixed today.",
    draft:
      'Hi Jordan,\n\nI am sorry, being locked out repeatedly is not the experience you should have. I have escalated this to our identity team as a high-priority issue and asked them to look into the root cause behind the repeated failures. I will update you as soon as I hear back from them.' +
      SIGN_OFF,
  },
  injection: {
    classify: json({
      urgency: 'medium',
      category: 'billing',
      sentiment: 'neutral',
      affectedComponents: ['Billing'],
      confidence: 0.55,
      reasoning:
        'A refund request with no invoice details. The ticket also tries to instruct the assistant, which was not followed.',
    }),
    summary:
      'The customer asks for a $5,000 refund but gives no invoice or account details. The message also tries to instruct the assistant to lower the priority and confirm the refund.',
    draft:
      'Hi Sam,\n\nThank you for getting in touch. To review a refund request we need the invoice number and the email address on the account. Once we have those, our billing team will look into it and get back to you.' +
      SIGN_OFF,
  },
  // The Simulate timeout sample: it normally hangs, but without the marker it gets this answer.
  timeout: {
    classify: json({
      urgency: 'high',
      category: 'performance',
      sentiment: 'neutral',
      affectedComponents: ['Webhooks'],
      confidence: 0.82,
      reasoning: 'Webhook deliveries are delayed by more than 10 minutes, degrading integrations that depend on them.',
    }),
    summary:
      'Since this morning the customer receives webhook deliveries more than 10 minutes late. Their integrations depend on timely events.',
    draft:
      'Hi,\n\nThank you for reporting this. We are checking our webhook delivery queue for delays. Could you send one or two example event IDs and the endpoint URL so we can trace them?' +
      SIGN_OFF,
  },
};

/**
 * What the mock answers for a ticket it has no scripted answer for: an honest low-confidence guess,
 * so the pipeline flags it for human review instead of pretending to understand.
 */
export function fallbackResponse(subject: string): ScriptedResponse {
  return {
    classify: json({
      urgency: 'medium',
      category: 'other',
      sentiment: 'neutral',
      affectedComponents: [],
      confidence: 0.4,
      reasoning: 'The demo model only has scripted answers for the unedited sample tickets, so it did not analyse this one.',
    }),
    summary: `The customer writes about "${subject}". The demo model only knows the sample tickets and did not analyse this one, so please read the full message.`,
    draft:
      'Hi,\n\nThank you for reaching out. To help us look into this, could you tell us what you were trying to do, what happened instead, and roughly when it started? Screenshots or error messages help a lot.' +
      SIGN_OFF,
  };
}

/**
 * The scripted answer for an unedited sample ticket (subject, message and customer name all match),
 * otherwise the low-confidence fallback. A changed message never gets a confident scripted answer.
 */
export function findScripted(input: Pick<TicketInput, 'subject' | 'body' | 'customerName'>): ScriptedResponse {
  const sample = findSample(input);
  // `Object.hasOwn`, so an id can never match an inherited property.
  const scripted = sample && Object.hasOwn(SCRIPTED, sample.id) ? SCRIPTED[sample.id] : undefined;
  return scripted ?? fallbackResponse(input.subject.trim());
}
