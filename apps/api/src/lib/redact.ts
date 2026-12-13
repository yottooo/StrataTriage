/**
 * Masks personal data and secrets in text before it goes anywhere near a log line.
 * Order matters: secrets and cards first, so their digits are not half-matched as phone numbers.
 */
const RULES: ReadonlyArray<[RegExp, string]> = [
  [/\bBearer\s+[\w.~+/=-]+/gi, '[secret]'],
  [/\b(?:sk|pk|gsk|api)[-_][\w-]{12,}\b/gi, '[secret]'],
  [/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '[email]'],
  // 13–19 digits, optionally grouped by spaces or dashes: card numbers.
  [/\b\d(?:[ -]?\d){12,18}\b/g, '[card]'],
  // 7+ digits with optional +, spaces, dashes, dots or brackets: phone numbers.
  [/(?:\+|\b)\d[\d ().-]{5,}\d\b/g, '[phone]'],
];

export function redact(text: string): string {
  return RULES.reduce((acc, [pattern, replacement]) => acc.replace(pattern, replacement), text);
}

/** A short, redacted preview: enough to recognise a ticket in the logs, never the whole body. */
export function preview(text: string, max = 60): string {
  const clean = redact(text).replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max)}…` : clean;
}
