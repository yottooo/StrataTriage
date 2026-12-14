import { useEffect, useState } from 'react';
import { defaultApi, type TriageApi } from '@/api';
import { AppHeader, type HealthState } from '@/components/AppHeader';
import { NewTicketForm } from '@/components/NewTicketForm';
import { TicketSidebar } from '@/components/TicketSidebar';
import { TicketWorkspace } from '@/components/TicketWorkspace';
import { useTriageSession } from '@/hooks/useTriageSession';

export function App({ api = defaultApi }: { api?: TriageApi }) {
  const session = useTriageSession(api);
  const [health, setHealth] = useState<HealthState>(undefined);

  // Once per mount: shows which provider, model and prompt version produced the output.
  useEffect(() => {
    let current = true;
    api.health().then(
      (value) => {
        if (current) setHealth(value);
      },
      () => {
        if (current) setHealth(null);
      },
    );
    return () => {
      current = false;
    };
  }, [api]);

  const { state } = session;
  const tickets = state.order.flatMap((id) => state.tickets[id] ?? []);
  const active = state.activeId ? state.tickets[state.activeId] : undefined;

  return (
    <div className="flex h-dvh flex-col bg-muted/40">
      <AppHeader health={health} />
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <TicketSidebar tickets={tickets} activeId={state.activeId} onSelect={session.select} />
        <main className="min-w-0 flex-1 overflow-y-auto">
          {active ? (
            <TicketWorkspace
              // Fresh local state (confirm spinner, errors) per ticket.
              key={active.id}
              ticket={active}
              editedDraft={state.drafts[active.id]}
              retryDisabled={session.isBusy}
              onCancel={session.cancel}
              onRetry={() => session.retry(active.id)}
              onEditDraft={(text) => session.editDraft(active.id, text)}
              onResetDraft={() => session.resetDraft(active.id)}
              onConfirm={(text) => session.confirm(active.id, text)}
            />
          ) : (
            <NewTicketForm
              onSubmit={(input) => void session.submit(input)}
              busy={session.isBusy}
              submitError={state.submitError}
              demoModel={health?.provider === 'mock'}
            />
          )}
        </main>
      </div>
    </div>
  );
}
