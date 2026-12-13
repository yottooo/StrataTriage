import type { Ticket } from '@strata/shared';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { IncompleteBadge } from './IncompleteBadge';

export function SummaryCard({ ticket }: { ticket: Ticket }) {
  // The summary is "typing" while it streams and before the draft starts.
  const typing = ticket.status === 'streaming' && ticket.assessment !== null && ticket.draftResponse === '';
  const waiting = ticket.status === 'streaming' && ticket.summary === '';
  // Failed before the draft started: whatever summary text exists was cut off.
  const incomplete = ticket.status === 'failed' && ticket.summary !== '' && ticket.draftResponse === '';

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm">Summary</CardTitle>
        {incomplete && <IncompleteBadge />}
      </CardHeader>
      {/* aria-busy makes screen readers wait for the full text instead of reading every chunk. */}
      <CardContent aria-live="polite" aria-busy={ticket.status === 'streaming'}>
        {waiting ? (
          <div className="space-y-2">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-5/6" />
          </div>
        ) : ticket.summary ? (
          <p className="text-sm leading-relaxed [overflow-wrap:anywhere]">
            {ticket.summary}
            {typing && <span className="ml-0.5 inline-block h-4 w-1.5 animate-pulse bg-foreground/60 align-text-bottom" aria-hidden />}
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">No summary available.</p>
        )}
      </CardContent>
    </Card>
  );
}
