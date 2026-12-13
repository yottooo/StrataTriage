/**
 * `npm run eval [-- path/to/golden.json]`: runs the golden set through the real triage
 * pipeline (same prompt, parsing, validation and retries as the server) and prints a
 * Markdown scorecard. Exit code 1 when the safety gate fails, 2 on a setup error.
 */
import { existsSync } from 'node:fs';
import { loadConfig } from '../src/config';
import { createModel } from '../src/llm/model';
import { createTriageService } from '../src/triage/triage-service';
import { DEFAULT_GOLDEN_PATH, loadGoldenSet } from './golden-schema';
import { formatScorecard } from './report';
import { createRecordingLogger, runEvals } from './runner';
import { aggregate } from './scoring';

// Same as the server: local runs read the repo-root .env; variables already set in the shell win.
const envFile = new URL('../../../.env', import.meta.url);
if (existsSync(envFile)) process.loadEnvFile(envFile);

function parsePace(raw: string | undefined, fallback: number): number {
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0) throw new Error(`EVAL_PACE_MS must be a non-negative integer, got "${raw}"`);
  return value;
}

async function main(): Promise<number> {
  // Streaming delays only matter for the UI; evals always run the mock at full speed
  // (forced, because the .env loaded above usually sets a UI-friendly delay).
  const config = loadConfig({ ...process.env, MOCK_CHUNK_DELAY_MS: '0' });
  const golden = await loadGoldenSet(process.argv[2] ?? DEFAULT_GOLDEN_PATH);
  const { model, provider, modelId } = createModel(config);
  const { logger, records } = createRecordingLogger();
  const service = createTriageService({
    model,
    provider,
    modelId,
    logger,
    timeoutMs: config.LLM_TIMEOUT_MS,
    maxRetries: config.LLM_MAX_RETRIES,
    reviewThreshold: config.REVIEW_CONFIDENCE_THRESHOLD,
    crossCheck: config.LLM_CROSS_CHECK,
  });

  // Real providers: default pause sized for Groq's free tier (8K tokens/min, ~3.5K tokens per ticket).
  const paceMs = parsePace(process.env.EVAL_PACE_MS, provider === 'mock' ? 0 : 30_000);
  console.error(
    `Running ${golden.cases.length} cases against ${provider}/${modelId}${paceMs ? ` (${paceMs / 1000} s between cases)` : ''}…`,
  );
  const runs = await runEvals(golden.cases, {
    service,
    records,
    includePipeline: provider === 'mock',
    paceMs,
    onCaseDone: ({ case: c, outcome }) =>
      console.error(`  ${c.id}: ${outcome.error ? outcome.error.code : 'ok'} (${outcome.latencyMs} ms)`),
  });

  const card = aggregate(runs, modelId);
  console.log(
    formatScorecard(card, {
      provider,
      model: modelId,
      promptVersion: service.promptVersion,
      reviewThreshold: config.REVIEW_CONFIDENCE_THRESHOLD,
      date: new Date().toISOString().slice(0, 10),
    }),
  );
  return card.gate.passed ? 0 : 1;
}

// The per-call timeout uses AbortSignal.timeout, an unref'd timer: without something holding
// the event loop open, a hung model call would let Node exit mid-run instead of timing out.
const keepAlive = setInterval(() => {}, 60_000);
main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 2;
  })
  .finally(() => clearInterval(keepAlive));
