import {
  ConfirmRequestSchema,
  type ErrorCode,
  type HealthResponse,
  type StreamEvent,
  type Ticket,
  type TicketInput,
} from '@strata/shared';
import { ApiError, errorBody, type TriageApi } from '../triage-api';
import { getFakeTriage } from './fixtures';

export interface FakeApiOptions {
  /** Delay between streamed text chunks. Use 0 in tests. */
  chunkDelayMs?: number;
  /** Delay before the classification result ("thinking" time). */
  classifyDelayMs?: number;
  reviewConfidenceThreshold?: number;
}

const FAKE_PROMPT_VERSION = 'fake-ui-0';

/**
 * `[simulate:…]` triggers, with the outcome the UI sees. `fenced` and `invalid`
 * are recovered by the server (tolerant parsing, retry with feedback), so they
 * succeed here; the rest end in a typed error.
 */
const SIMULATED: Record<string, ErrorCode> = {
  timeout: 'LLM_TIMEOUT',
  ratelimit: 'LLM_RATE_LIMITED',
  'invalid-always': 'LLM_INVALID_OUTPUT',
  error: 'LLM_UNAVAILABLE',
};

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    function onAbort() {
      clearTimeout(timer);
      reject(signal.reason);
    }
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

/** Splits text into word-sized chunks, keeping whitespace, like a token stream. */
function chunk(text: string): string[] {
  return text.match(/\S+\s*|\s+/g) ?? [];
}

/**
 * In-browser stand-in for the API: emits the same StreamEvent sequence as the
 * real SSE endpoint. The UI was built against it before the backend existed; now
 * it backs the web tests, which need no server.
 */
export function createFakeApi(options: FakeApiOptions = {}): TriageApi {
  const chunkDelayMs = options.chunkDelayMs ?? 35;
  const classifyDelayMs = options.classifyDelayMs ?? 700;
  const threshold = options.reviewConfidenceThreshold ?? 0.6;
  const store = new Map<string, Ticket>();
  let counter = 0;

  function save(ticket: Ticket): Ticket {
    const updated = { ...ticket, updatedAt: new Date().toISOString() };
    store.set(updated.id, updated);
    return updated;
  }

  async function* triage(input: TicketInput, signal: AbortSignal): AsyncGenerator<StreamEvent> {
    const now = new Date().toISOString();
    let ticket: Ticket = save({
      id: `tkt_${Date.now().toString(36)}_${++counter}`,
      input,
      status: 'streaming',
      assessment: null,
      summary: '',
      draftResponse: '',
      finalResponse: null,
      promptVersion: FAKE_PROMPT_VERSION,
      createdAt: now,
      updatedAt: now,
      error: null,
    });
    yield { type: 'ticket', ticket };

    const simulated = /\[simulate:([\w-]+)\]/i.exec(input.body)?.[1]?.toLowerCase();
    const simulatedCode = simulated ? SIMULATED[simulated] : undefined;

    const fail = (code: ErrorCode): StreamEvent => {
      const error = errorBody(code);
      ticket = save({ ...ticket, status: 'failed', error });
      return { type: 'error', error };
    };

    await sleep(simulatedCode === 'LLM_TIMEOUT' ? classifyDelayMs * 3 : classifyDelayMs, signal);
    if (simulatedCode && simulatedCode !== 'LLM_UNAVAILABLE') {
      yield fail(simulatedCode);
      return;
    }

    const result = getFakeTriage(input);
    const assessment = {
      metadata: result.metadata,
      warnings: result.warnings,
      needsHumanReview: result.metadata.confidence < threshold || result.warnings.length > 0,
    };
    ticket = save({ ...ticket, assessment });
    yield { type: 'metadata', assessment };

    const summaryChunks = chunk(result.summary);
    for (const [index, delta] of summaryChunks.entries()) {
      // `[simulate:error]` fails mid-stream to exercise partial-output handling.
      if (simulatedCode === 'LLM_UNAVAILABLE' && index === Math.floor(summaryChunks.length / 2)) {
        yield fail('LLM_UNAVAILABLE');
        return;
      }
      await sleep(chunkDelayMs, signal);
      ticket = save({ ...ticket, summary: ticket.summary + delta });
      yield { type: 'summary_delta', delta };
    }

    for (const delta of chunk(result.draft)) {
      await sleep(chunkDelayMs, signal);
      ticket = save({ ...ticket, draftResponse: ticket.draftResponse + delta });
      yield { type: 'draft_delta', delta };
    }

    ticket = save({ ...ticket, status: 'ready_for_review' });
    yield { type: 'done', ticket };
  }

  async function confirm(id: string, finalResponse: string): Promise<Ticket> {
    await new Promise((resolve) => setTimeout(resolve, Math.min(chunkDelayMs * 5, 300)));
    const ticket = store.get(id);
    if (!ticket) throw new ApiError(errorBody('NOT_FOUND'));
    if (ticket.status !== 'ready_for_review') throw new ApiError(errorBody('INVALID_STATE'));

    const parsed = ConfirmRequestSchema.safeParse({ finalResponse });
    if (!parsed.success) {
      throw new ApiError(errorBody('VALIDATION_FAILED', parsed.error.issues[0]?.message));
    }
    return save({ ...ticket, status: 'confirmed', finalResponse: parsed.data.finalResponse });
  }

  async function health(): Promise<HealthResponse> {
    return { status: 'ok', provider: 'mock', model: 'in-browser-fake', promptVersion: FAKE_PROMPT_VERSION };
  }

  return { triage, confirm, health };
}
