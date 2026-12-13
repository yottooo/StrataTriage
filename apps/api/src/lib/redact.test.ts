import { describe, expect, it } from 'vitest';
import { preview, redact } from './redact';

describe('redact', () => {
  it.each([
    ['Write to finance@example.com today', 'Write to [email] today'],
    ['Card 4111 1111 1111 1111 was charged', 'Card [card] was charged'],
    ['Call me at +1 (415) 555-0100', 'Call me at [phone]'],
    ['Authorization: Bearer abc.def-123', 'Authorization: [secret]'],
    ['key sk-proj-1234567890abcdef leaked', 'key [secret] leaked'],
  ])('%s', (input, expected) => {
    expect(redact(input)).toBe(expected);
  });

  it('leaves ordinary numbers alone', () => {
    expect(redact('Invoice INV-2291, 3 users, since 10:00 UTC, HTTP 500')).toBe(
      'Invoice INV-2291, 3 users, since 10:00 UTC, HTTP 500',
    );
  });
});

describe('preview', () => {
  it('redacts, collapses whitespace and truncates', () => {
    expect(preview('Hi   from a@b.co\n\n' + 'x'.repeat(100), 20)).toBe('Hi from [email] xxxx…');
  });
});
