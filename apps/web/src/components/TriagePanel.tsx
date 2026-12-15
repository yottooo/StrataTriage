import type { ReactNode } from 'react';
import type { Ticket } from '@strata/shared';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { Skeleton } from '@/components/ui/skeleton';
import { CATEGORY_LABEL, SENTIMENT_STYLE, URGENCY_STYLE } from './labels';

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-right text-sm">{children}</dd>
    </div>
  );
}

export function TriagePanel({ ticket }: { ticket: Ticket }) {
  const metadata = ticket.assessment?.metadata;

  return (
    <Card role="region" aria-label="Triage" aria-busy={!metadata && ticket.status === 'streaming'}>
      <CardHeader>
        <CardTitle className="text-sm">Triage</CardTitle>
      </CardHeader>
      <CardContent>
        {!metadata ? (
          ticket.status === 'streaming' ? (
            <div className="space-y-3" aria-label="Classifying">
              <Skeleton className="h-4 w-3/4" />
              <Skeleton className="h-4 w-1/2" />
              <Skeleton className="h-4 w-2/3" />
              <Skeleton className="h-2 w-full" />
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">No classification available.</p>
          )
        ) : (
          <dl className="space-y-3">
            <Row label="Urgency">
              <Badge variant="outline" className={URGENCY_STYLE[metadata.urgency].badge}>
                {URGENCY_STYLE[metadata.urgency].label}
              </Badge>
            </Row>
            <Row label="Category">{CATEGORY_LABEL[metadata.category]}</Row>
            <Row label="Sentiment">
              <Badge variant="outline" className={SENTIMENT_STYLE[metadata.sentiment].badge}>
                {SENTIMENT_STYLE[metadata.sentiment].label}
              </Badge>
            </Row>
            <div className="space-y-1.5">
              <dt className="text-xs text-muted-foreground">Affected components</dt>
              <dd className="flex flex-wrap gap-1.5">
                {metadata.affectedComponents.length > 0 ? (
                  metadata.affectedComponents.map((component) => (
                    <Badge key={component} variant="secondary">
                      {component}
                    </Badge>
                  ))
                ) : (
                  <span className="text-sm text-muted-foreground">None identified</span>
                )}
              </dd>
            </div>
            {/* A <div> inside a <dl> may hold only <dt> and <dd>, so the bar sits inside the <dd>. */}
            <div className="flex items-center justify-between gap-3">
              <dt className="text-xs text-muted-foreground">Confidence</dt>
              <dd className="flex items-center gap-2 text-sm tabular-nums">
                <Progress value={metadata.confidence * 100} aria-label="Model confidence" className="w-24" />
                {Math.round(metadata.confidence * 100)}%
              </dd>
            </div>
            <div className="space-y-1 border-t pt-3">
              <dt className="text-xs text-muted-foreground">Reasoning</dt>
              <dd className="text-sm leading-relaxed">{metadata.reasoning}</dd>
            </div>
          </dl>
        )}
        {metadata && ticket.promptVersion && (
          <p className="pt-4 text-[11px] text-muted-foreground">Prompt {ticket.promptVersion}</p>
        )}
      </CardContent>
    </Card>
  );
}
