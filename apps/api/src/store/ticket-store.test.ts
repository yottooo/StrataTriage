import { describe, expect, it } from 'vitest';
import { InMemoryTicketStore } from './ticket-store';

const input = { subject: 'API down', body: 'All requests return 500' };

describe('InMemoryTicketStore', () => {
  it('creates a streaming ticket and lists newest first', () => {
    const store = new InMemoryTicketStore();
    const first = store.create(input, 'v1');
    const second = store.create(input, 'v1');

    expect(first).toMatchObject({ status: 'streaming', summary: '', promptVersion: 'v1', error: null });
    expect(first.id).toMatch(/^tkt_/);
    expect(store.list().map((t) => t.id)).toEqual([second.id, first.id]);
  });

  it('applies patches and returns copies that cannot change stored state', () => {
    const store = new InMemoryTicketStore();
    const { id } = store.create(input, 'v1');
    const updated = store.update(id, { summary: 'Hello' });
    expect(updated.summary).toBe('Hello');

    updated.summary = 'mutated';
    store.get(id)!.input.subject = 'mutated';
    expect(store.get(id)).toMatchObject({ summary: 'Hello', input: { subject: 'API down' } });
  });

  it('returns undefined for an unknown id and throws when updating one', () => {
    const store = new InMemoryTicketStore();
    expect(store.get('nope')).toBeUndefined();
    expect(() => store.update('nope', {})).toThrow(/Unknown ticket/);
  });
});
