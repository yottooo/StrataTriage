import { useEffect, useRef } from 'react';
import type { Ticket } from '@strata/shared';
import { Square } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { DraftEditor } from './DraftEditor';
import { TIER_LABEL, formatTime } from './labels';
import { NeedsReviewBanner } from './NeedsReviewBanner';
import { StatusBadge } from './StatusBadge';
import { SummaryCard } from './SummaryCard';
import { TicketErrorAlert } from './TicketErrorAlert';
import { TriagePanel } from './TriagePanel';

interface TicketWorkspaceProps {
  ticket: Ticket;
  editedDraft: string | undefined;
  retryDisabled: boolean;
  onCancel: () => void;
  onRetry: () => void;
  onEditDraft: (text: string) => void;
  onResetDraft: () => void;
  onConfirm: (finalResponse: string) => Promise<void>;
}

export function TicketWorkspace({
  ticket,
  editedDraft,
  retryDisabled,
  onCancel,
  onRetry,
  onEditDraft,
  onResetDraft,
  onConfirm,
}: TicketWorkspaceProps) {
  const { input } = ticket;
  const headingRef = useRef<HTMLHeadingElement>(null);

  // The workspace is remounted per ticket (see App), so this runs once per opened ticket: after a submit
  // the form that held focus is gone, and without this focus would fall back to <body>.
  useEffect(() => headingRef.current?.focus(), []);
  const customer = [input.customerName, input.customerTier && TIER_LABEL[input.customerTier]]
    .filter(Boolean)
    .join(' · ');

  return (
    <div className="mx-auto w-full max-w-6xl space-y-4 p-4 md:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          {/* overflow-wrap:anywhere breaks long unbroken strings (pasted URLs, IDs) instead of clipping them. */}
          <h2 ref={headingRef} tabIndex={-1} className="text-lg font-semibold tracking-tight outline-none [overflow-wrap:anywhere]">{input.subject}</h2>
          <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">
            {customer || 'Unknown customer'} · received {formatTime(ticket.createdAt)}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <StatusBadge ticket={ticket} />
          {ticket.status === 'streaming' && (
            <Button size="sm" variant="outline" onClick={onCancel}>
              <Square aria-hidden />
              Cancel
            </Button>
          )}
        </div>
      </div>

      {/* Status first, on every screen size: a failure or a review flag matters more than the classification. */}
      {(ticket.error || ticket.assessment?.needsHumanReview) && (
        <div className="space-y-4">
          {ticket.error && <TicketErrorAlert error={ticket.error} onRetry={onRetry} retryDisabled={retryDisabled} />}
          {ticket.assessment && <NeedsReviewBanner assessment={ticket.assessment} />}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        {/* Context column: first on small screens so the classification is seen before the draft. */}
        <div className="space-y-4 lg:order-last">
          <TriagePanel ticket={ticket} />
          <Card>
            <CardHeader>
              <CardTitle className="text-sm">Original message</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="max-h-64 overflow-y-auto text-sm leading-relaxed whitespace-pre-wrap text-muted-foreground [overflow-wrap:anywhere]">
                {input.body}
              </p>
            </CardContent>
          </Card>
        </div>

        <div className="min-w-0 space-y-4">
          <SummaryCard ticket={ticket} />
          <DraftEditor
            ticket={ticket}
            editedDraft={editedDraft}
            onEdit={onEditDraft}
            onReset={onResetDraft}
            onConfirm={onConfirm}
          />
        </div>
      </div>
    </div>
  );
}
