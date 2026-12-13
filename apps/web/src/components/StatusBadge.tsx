import type { Ticket } from '@strata/shared';
import { Ban, CheckCircle2, CircleAlert, Loader2, PencilLine } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { CANCELLED_STYLE, STATUS_STYLE } from './labels';

const ICONS = {
  streaming: Loader2,
  ready_for_review: PencilLine,
  confirmed: CheckCircle2,
  failed: CircleAlert,
} as const;

// The contract keeps a cancelled ticket as `failed` with error code CANCELLED (ADR-007).
// Only the label differs, so the agent does not read their own cancel as a model failure.
export function StatusBadge({
  ticket,
  className,
}: {
  ticket: Pick<Ticket, 'status' | 'error'>;
  className?: string;
}) {
  const cancelled = ticket.status === 'failed' && ticket.error?.code === 'CANCELLED';
  const Icon = cancelled ? Ban : ICONS[ticket.status];
  const style = cancelled ? CANCELLED_STYLE : STATUS_STYLE[ticket.status];
  return (
    <Badge variant="outline" className={cn(style.badge, className)}>
      <Icon className={cn(ticket.status === 'streaming' && 'animate-spin')} aria-hidden />
      {style.label}
    </Badge>
  );
}
