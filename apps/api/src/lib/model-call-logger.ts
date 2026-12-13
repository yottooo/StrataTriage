import type { ErrorCode } from '@strata/shared';

/**
 * The subset of a pino logger this module needs. Fastify's `request.log` and `app.log`
 * satisfy it, and so does a plain test spy, so the triage layer stays framework-agnostic.
 */
export interface Logger {
  info(obj: object, msg?: string): void;
  warn(obj: object, msg?: string): void;
}

export const silentLogger: Logger = { info: () => {}, warn: () => {} };

/** `cross_check` is an independent classification that verifies `classify` (two per ticket). */
export type ModelTask = 'classify' | 'cross_check' | 'summary' | 'draft';

/** One line per model call: metadata only. Ticket text never appears here. */
export interface ModelCallRecord {
  requestId: string;
  provider: string;
  model: string;
  promptVersion: string;
  task: ModelTask;
  /** 1 for the first attempt, 2 for the retry with validation feedback. */
  attempt: number;
  latencyMs: number;
  inputTokens?: number | undefined;
  outputTokens?: number | undefined;
  outcome: 'ok' | 'invalid_output' | 'error';
  errorCode?: ErrorCode | undefined;
  /** Redacted, short description of what went wrong (e.g. Zod issue paths). */
  detail?: string | undefined;
}

export function logModelCall(logger: Logger, record: ModelCallRecord): void {
  const line = { event: 'model_call', ...record };
  if (record.outcome === 'ok') logger.info(line, `model call ${record.task} ok`);
  else logger.warn(line, `model call ${record.task} ${record.outcome}`);
}
