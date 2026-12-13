import type { Category, CustomerTier, Sentiment, TicketStatus, Urgency } from '@strata/shared';

// Full class strings (never built by concatenation) so Tailwind can find them at build time.

export const URGENCY_STYLE: Record<Urgency, { label: string; badge: string; dot: string }> = {
  low: { label: 'Low', badge: 'border-slate-200 bg-slate-50 text-slate-700', dot: 'bg-slate-400' },
  medium: { label: 'Medium', badge: 'border-amber-200 bg-amber-50 text-amber-800', dot: 'bg-amber-400' },
  high: { label: 'High', badge: 'border-orange-200 bg-orange-50 text-orange-800', dot: 'bg-orange-500' },
  critical: { label: 'Critical', badge: 'border-red-200 bg-red-50 text-red-700', dot: 'bg-red-600' },
};

export const SENTIMENT_STYLE: Record<Sentiment, { label: string; badge: string }> = {
  positive: { label: 'Positive', badge: 'border-emerald-200 bg-emerald-50 text-emerald-800' },
  neutral: { label: 'Neutral', badge: 'border-slate-200 bg-slate-50 text-slate-700' },
  frustrated: { label: 'Frustrated', badge: 'border-amber-200 bg-amber-50 text-amber-800' },
  angry: { label: 'Angry', badge: 'border-red-200 bg-red-50 text-red-700' },
};

export const STATUS_STYLE: Record<TicketStatus, { label: string; badge: string }> = {
  streaming: { label: 'Triaging', badge: 'border-sky-200 bg-sky-50 text-sky-800' },
  ready_for_review: { label: 'Ready for review', badge: 'border-violet-200 bg-violet-50 text-violet-800' },
  confirmed: { label: 'Confirmed', badge: 'border-emerald-200 bg-emerald-50 text-emerald-800' },
  failed: { label: 'Failed', badge: 'border-red-200 bg-red-50 text-red-700' },
};

export const CANCELLED_STYLE = { label: 'Cancelled', badge: 'border-slate-200 bg-slate-50 text-slate-700' };

export const CATEGORY_LABEL: Record<Category, string> = {
  outage: 'Outage',
  bug: 'Bug',
  billing: 'Billing',
  access: 'Access',
  performance: 'Performance',
  feature_request: 'Feature request',
  how_to: 'How-to',
  other: 'Other',
};

export const TIER_LABEL: Record<CustomerTier, string> = {
  free: 'Free',
  pro: 'Pro',
  enterprise: 'Enterprise',
};

export function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}
