import type { TicketStatus } from '@strata/shared';
import { CheckCircle2, CircleAlert, Loader2, PencilLine } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { STATUS_STYLE } from './labels';

const ICONS = {
  streaming: Loader2,
  ready_for_review: PencilLine,
  confirmed: CheckCircle2,
  failed: CircleAlert,
} as const;

export function StatusBadge({ status, className }: { status: TicketStatus; className?: string }) {
  const Icon = ICONS[status];
  const style = STATUS_STYLE[status];
  return (
    <Badge variant="outline" className={cn(style.badge, className)}>
      <Icon className={cn(status === 'streaming' && 'animate-spin')} aria-hidden />
      {style.label}
    </Badge>
  );
}
