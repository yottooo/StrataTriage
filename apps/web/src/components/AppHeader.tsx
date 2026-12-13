import { Inbox } from 'lucide-react';
import type { HealthResponse } from '@strata/shared';
import { Badge } from '@/components/ui/badge';

/** `undefined` while loading, `null` when the API could not be reached. */
export type HealthState = HealthResponse | null | undefined;

function HealthBadge({ health }: { health: HealthState }) {
  if (health === undefined) return <Badge variant="outline">Connecting…</Badge>;
  if (health === null) return <Badge variant="destructive">API unreachable</Badge>;
  return (
    <Badge variant="secondary" title="AI provider · model · prompt version">
      {health.provider} · {health.model} · {health.promptVersion}
    </Badge>
  );
}

export function AppHeader({ health }: { health: HealthState }) {
  return (
    <header className="flex h-14 shrink-0 items-center justify-between border-b bg-background px-4">
      <div className="flex items-center gap-2.5">
        <div className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
          <Inbox className="size-4" aria-hidden />
        </div>
        <div className="leading-tight">
          <h1 className="text-sm font-semibold">StrataTriage</h1>
          <p className="text-xs text-muted-foreground">AI-assisted ticket triage</p>
        </div>
      </div>
      <div role="status" aria-label="Backend status">
        <HealthBadge health={health} />
      </div>
    </header>
  );
}
