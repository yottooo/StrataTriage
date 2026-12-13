import type { ApiErrorBody } from '@strata/shared';
import { CircleAlert, CircleSlash, RotateCcw } from 'lucide-react';
import { Alert, AlertAction, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';

export function TicketErrorAlert({ error, onRetry }: { error: ApiErrorBody; onRetry: () => void }) {
  const cancelled = error.code === 'CANCELLED';
  const Icon = cancelled ? CircleSlash : CircleAlert;

  return (
    <Alert variant={cancelled ? 'default' : 'destructive'}>
      <Icon aria-hidden />
      <AlertTitle>{cancelled ? 'Triage cancelled' : 'Triage failed'}</AlertTitle>
      <AlertDescription>
        {error.message} <span className="font-mono text-xs opacity-70">({error.code})</span>
      </AlertDescription>
      {error.retryable && (
        <AlertAction>
          <Button size="sm" variant="outline" onClick={onRetry}>
            <RotateCcw aria-hidden />
            Retry
          </Button>
        </AlertAction>
      )}
    </Alert>
  );
}
