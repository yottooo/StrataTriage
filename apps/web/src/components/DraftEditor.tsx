import { useState } from 'react';
import { TICKET_LIMITS, type Ticket } from '@strata/shared';
import { Check, CheckCircle2, RotateCcw } from 'lucide-react';
import { ApiError } from '@/api';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Textarea } from '@/components/ui/textarea';
import { IncompleteBadge } from './IncompleteBadge';
import { formatTime } from './labels';

interface DraftEditorProps {
  ticket: Ticket;
  /** The agent's edited text, or undefined while the AI draft is untouched. */
  editedDraft: string | undefined;
  onEdit: (text: string) => void;
  onReset: () => void;
  onConfirm: (finalResponse: string) => Promise<void>;
}

export function DraftEditor({ ticket, editedDraft, onEdit, onReset, onConfirm }: DraftEditorProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (ticket.status === 'confirmed') {
    return (
      <Card className="border-emerald-200">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-sm">
            <CheckCircle2 className="size-4 text-emerald-600" aria-hidden />
            Confirmed reply
          </CardTitle>
          <CardAction className="text-xs text-muted-foreground">at {formatTime(ticket.updatedAt)}</CardAction>
        </CardHeader>
        <CardContent>
          <p className="text-sm leading-relaxed whitespace-pre-wrap">{ticket.finalResponse}</p>
        </CardContent>
      </Card>
    );
  }

  const streaming = ticket.status === 'streaming';
  const reviewable = ticket.status === 'ready_for_review';
  if (!reviewable && ticket.draftResponse === '' && !streaming) return null;

  const value = editedDraft ?? ticket.draftResponse;
  const edited = editedDraft !== undefined && editedDraft !== ticket.draftResponse;
  const drafting = streaming && ticket.summary !== '' && ticket.assessment !== null;

  async function handleConfirm() {
    setBusy(true);
    setError(null);
    try {
      await onConfirm(value);
    } catch (err) {
      setError(err instanceof ApiError ? err.body.message : 'Could not confirm the reply. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm">
          <label htmlFor={`draft-${ticket.id}`}>Draft reply</label>
        </CardTitle>
        {ticket.status === 'failed' ? (
          <IncompleteBadge />
        ) : (
          <CardAction className="text-xs text-muted-foreground">
            {drafting ? 'AI is drafting…' : edited ? 'Edited by you' : reviewable ? 'AI draft' : null}
          </CardAction>
        )}
      </CardHeader>
      <CardContent>
        <Textarea
          id={`draft-${ticket.id}`}
          value={value}
          onChange={(e) => onEdit(e.target.value)}
          readOnly={!reviewable}
          maxLength={TICKET_LIMITS.finalResponseMax}
          rows={10}
          className="leading-relaxed"
          placeholder={streaming ? 'The draft appears here once the summary is ready.' : undefined}
        />
        {error && (
          <p role="alert" className="mt-2 text-xs text-destructive">
            {error}
          </p>
        )}
      </CardContent>
      {reviewable && (
        <CardFooter className="justify-between gap-3">
          <p className="text-xs text-muted-foreground">Confirming saves your reply. Nothing is sent to the customer.</p>
          <div className="flex gap-2">
            {edited && (
              <Button variant="ghost" size="sm" onClick={onReset} disabled={busy}>
                <RotateCcw aria-hidden />
                Reset to AI draft
              </Button>
            )}
            <Button size="sm" onClick={handleConfirm} disabled={busy || value.trim() === ''}>
              <Check aria-hidden />
              {busy ? 'Confirming…' : 'Confirm reply'}
            </Button>
          </div>
        </CardFooter>
      )}
    </Card>
  );
}
