import { randomUUID } from 'node:crypto';
import type { Ticket, TicketInput } from '@strata/shared';

/** Fields the server may change after a ticket is created. */
export type TicketPatch = Partial<Omit<Ticket, 'id' | 'input' | 'createdAt' | 'updatedAt'>>;

/**
 * Where tickets live. Routes depend on this interface only, so the in-memory
 * version can be swapped for a database without touching them.
 */
export interface TicketStore {
  create(input: TicketInput, promptVersion: string): Ticket;
  get(id: string): Ticket | undefined;
  /** Newest first. */
  list(): Ticket[];
  /** Applies the patch and bumps `updatedAt`. Throws if the id is unknown (a bug, not a client error). */
  update(id: string, patch: TicketPatch): Ticket;
}

/** Process memory: lost on restart, fine for a single-instance demo. Returns copies, never live objects. */
export class InMemoryTicketStore implements TicketStore {
  private readonly tickets = new Map<string, Ticket>();

  create(input: TicketInput, promptVersion: string): Ticket {
    const now = new Date().toISOString();
    const ticket: Ticket = {
      id: `tkt_${randomUUID()}`,
      input,
      status: 'streaming',
      assessment: null,
      summary: '',
      draftResponse: '',
      finalResponse: null,
      promptVersion,
      createdAt: now,
      updatedAt: now,
      error: null,
    };
    this.tickets.set(ticket.id, ticket);
    return structuredClone(ticket);
  }

  get(id: string): Ticket | undefined {
    const ticket = this.tickets.get(id);
    return ticket && structuredClone(ticket);
  }

  list(): Ticket[] {
    // Map keeps insertion order, so reversing gives newest first without comparing timestamps.
    return [...this.tickets.values()].reverse().map((t) => structuredClone(t));
  }

  update(id: string, patch: TicketPatch): Ticket {
    const current = this.tickets.get(id);
    if (!current) throw new Error(`Unknown ticket ${id}`);
    const next: Ticket = { ...current, ...patch, updatedAt: new Date().toISOString() };
    this.tickets.set(id, next);
    return structuredClone(next);
  }
}
