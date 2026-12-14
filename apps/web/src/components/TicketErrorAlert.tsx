import type { ApiErrorBody } from '@strata/shared';
import { CircleAlert, CircleSlash, RotateCcw } from 'lucide-react';
import { Alert, AlertAction, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';

interface TicketErrorAlertProps {
  error: ApiErrorBody;
  onRetry: () => void;
  /** Another ticket is streaming. Only one triage runs at a time, so a retry now would cancel it. */
  retryDisabled: boolean;
}

export function TicketErrorAlert({ error, onRetry, retryDisabled }: TicketErrorAlertProps) {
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
          <Button
            size="sm"
            variant="outline"
            onClick={onRetry}
            disabled={retryDisabled}
            title={retryDisabled ? 'Another ticket is being triaged' : undefined}
          >
            <RotateCcw aria-hidden />
            Retry
          </Button>
        </AlertAction>
      )}
    </Alert>
  );
}
