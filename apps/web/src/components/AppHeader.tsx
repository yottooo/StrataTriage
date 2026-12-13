import { Inbox } from 'lucide-react';
import { Badge } from '@/components/ui/badge';

export function AppHeader() {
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
      {/* Interim: replaced by the provider/model reported by GET /api/health once the API exists. */}
      <Badge variant="secondary">Demo data · in-browser fake</Badge>
    </header>
  );
}
