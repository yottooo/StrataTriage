import type { Ticket } from '@strata/shared';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { CATEGORY_LABEL, URGENCY_STYLE, formatTime } from './labels';
import { StatusBadge } from './StatusBadge';

interface TicketSidebarProps {
  tickets: Ticket[];
  activeId: string | null;
  onSelect: (id: string | null) => void;
}

export function TicketSidebar({ tickets, activeId, onSelect }: TicketSidebarProps) {
  return (
    <aside
      aria-label="Tickets"
      className="flex max-h-72 shrink-0 flex-col border-b bg-background md:max-h-none md:w-72 md:border-r md:border-b-0"
    >
      <div className="flex items-center justify-between px-4 py-3">
        <h2 className="text-sm font-semibold">
          Tickets <span className="font-normal text-muted-foreground">({tickets.length})</span>
        </h2>
        <Button size="sm" variant={activeId === null ? 'secondary' : 'outline'} onClick={() => onSelect(null)}>
          <Plus aria-hidden />
          New ticket
        </Button>
      </div>

      {/* Plain overflow, not Radix ScrollArea: its table-layout viewport grows with long words and defeats truncation. */}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {tickets.length === 0 ? (
          <p className="px-4 pb-4 text-sm text-muted-foreground">
            No tickets in this session yet. Submit one to see it triaged here.
          </p>
        ) : (
          <ul className="space-y-1 px-2 pb-2">
            {tickets.map((ticket) => {
              const metadata = ticket.assessment?.metadata;
              const active = ticket.id === activeId;
              return (
                <li key={ticket.id}>
                  <button
                    type="button"
                    onClick={() => onSelect(ticket.id)}
                    aria-current={active ? 'true' : undefined}
                    className={cn(
                      'w-full rounded-lg px-3 py-2.5 text-left transition-colors hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
                      active && 'bg-accent',
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="min-w-0 truncate text-sm font-medium">{ticket.input.subject}</span>
                      <span className="shrink-0 text-xs text-muted-foreground">{formatTime(ticket.createdAt)}</span>
                    </div>
                    <div className="mt-1.5 flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                        {metadata ? (
                          <>
                            <span className={cn('size-2 rounded-full', URGENCY_STYLE[metadata.urgency].dot)} aria-hidden />
                            {URGENCY_STYLE[metadata.urgency].label} · {CATEGORY_LABEL[metadata.category]}
                          </>
                        ) : (
                          'Not classified'
                        )}
                      </span>
                      <StatusBadge status={ticket.status} />
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </aside>
  );
}
