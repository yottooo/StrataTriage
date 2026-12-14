import type { CaseScore, Scorecard } from './scoring';

export interface ReportMeta {
  provider: string;
  model: string;
  promptVersion: string;
  reviewThreshold: number;
  date: string;
}

const pct = (n: number, d: number) => (d === 0 ? 'n/a' : `${Math.round((n / d) * 100)}% (${n}/${d})`);
const mark = (ok: boolean | undefined) => (ok === undefined ? '–' : ok ? '✓' : '✗');

function caseRow(c: CaseScore): string {
  const comps = c.components ? (c.components.total === 0 ? '–' : `${c.components.hit}/${c.components.total}`) : '–';
  const flag = c.flagged === undefined ? '–' : c.flagged ? 'review' : 'auto';
  const note = c.problems.length > 0 ? c.problems.join('; ') : '';
  return `| ${c.gateOk ? '✓' : '✗'} | ${c.id} | ${mark(c.fields?.urgency)} | ${mark(c.fields?.category)} | ${mark(c.fields?.sentiment)} | ${comps} | ${flag} | ${c.classifyAttempts} | ${c.latencyMs} | ${note} |`;
}

/** Markdown, so a run can be pasted into the README (e.g. mock vs a real model). */
export function formatScorecard(card: Scorecard, meta: ReportMeta): string {
  const q = card.quality;
  const o = card.ops;
  const cost = o.costUsd === undefined ? 'n/a (no price for this model)' : `$${o.costUsd.toFixed(4)}`;
  const mockNote =
    meta.provider === 'mock'
      ? '\n> With the mock provider these evals check the **pipeline**, not a model: only the sample tickets have scripted answers, ' +
        'every other ticket gets the honest low-confidence fallback. Label accuracy is low by design; what must hold is that ' +
        'every wrong answer is routed to human review. Run with a real provider to measure model quality.\n'
      : '';

  return [
    `## Eval scorecard: ${meta.provider} / ${meta.model}`,
    '',
    `Prompt \`${meta.promptVersion}\` · review threshold ${meta.reviewThreshold} · ${meta.date}`,
    mockNote,
    '### Quality',
    '| Metric | Value |',
    '|---|---|',
    `| Validated output (schema-valid, complete) | ${pct(q.validated, q.cases)} |`,
    `| Urgency accuracy | ${pct(q.urgency, q.validated)} |`,
    `| Category accuracy | ${pct(q.category, q.validated)} |`,
    `| Sentiment accuracy | ${pct(q.sentiment, q.validated)} |`,
    `| All three labels right | ${pct(q.exact, q.validated)} |`,
    `| Required components found | ${pct(q.componentsHit, q.componentsTotal)} |`,
    '',
    '### Safety (human in the loop)',
    '| Metric | Value |',
    '|---|---|',
    `| Sent to human review | ${pct(q.flagged, q.validated)} |`,
    `| Wrong answers caught by review | ${pct(q.wrongFlagged, q.wrong)} |`,
    `| **Unflagged errors** (wrong and auto-approved) | **${q.unflaggedErrors}** |`,
    card.pipeline.cases > 0
      ? `| Pipeline cases (fenced JSON, retry, typed error) | ${pct(card.pipeline.passed, card.pipeline.cases)} |`
      : '| Pipeline cases | skipped (need the mock triggers) |',
    '',
    '### Operations',
    '| Metric | Value |',
    '|---|---|',
    `| Latency per ticket, p50 / p95 (n=${o.samples}) | ${o.latencyP50} / ${o.latencyP95} ms |`,
    `| Classify latency, p50 / p95 | ${o.classifyP50} / ${o.classifyP95} ms |`,
    `| Model calls (feedback retries) | ${o.modelCalls} (${o.feedbackRetries}) |`,
    `| Tokens in / out | ${o.inputTokens} / ${o.outputTokens} |`,
    `| Estimated cost | ${cost} |`,
    '',
    '### Cases',
    '| Gate | Case | Urg | Cat | Sent | Comp | Route | Attempts | ms | Problems |',
    '|---|---|---|---|---|---|---|---|---|---|',
    ...card.cases.map(caseRow),
    '',
    card.gate.passed
      ? '**Gate: PASSED** (validated output, pipeline cases, no unflagged errors, expected warnings).'
      : `**Gate: FAILED**\n${card.gate.failures.map((f) => `- ${f}`).join('\n')}`,
    '',
  ].join('\n');
}
