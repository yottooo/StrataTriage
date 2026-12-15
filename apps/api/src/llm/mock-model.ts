import { APICallError, simulateReadableStream } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import type {
  LanguageModelV4,
  LanguageModelV4CallOptions,
  LanguageModelV4Prompt,
  LanguageModelV4StreamPart,
  LanguageModelV4Usage,
} from '@ai-sdk/provider';
import { findScripted } from './fixtures';

/**
 * A scripted model: a real AI SDK provider (MockLanguageModelV4) that replays prepared raw text.
 * It reads the same messages a live model would get and answers with unvalidated text,
 * so prompt building, JSON parsing, Zod validation and retries run exactly as with Groq.
 * It holds no classification logic: that would be testing a fake brain, not our pipeline.
 *
 * `[simulate:<trigger>]` in the ticket body makes it fail the way real models fail.
 */
export const MOCK_MODEL_ID = 'mock-scripted';

export type SimulateTrigger = 'fenced' | 'invalid' | 'invalid-always' | 'timeout' | 'ratelimit' | 'error' | 'truncated';

export interface MockModelOptions {
  /** Delay between streamed chunks, so streaming is visible in the UI. Use 0 in tests. */
  chunkDelayMs: number;
}

interface ReadTicket {
  subject: string;
  customerName: string | undefined;
  body: string;
  trigger: SimulateTrigger | undefined;
  /** True when the prompt carries a classification, i.e. this is the draft call. */
  isDraft: boolean;
  /** True when the model already answered once in this conversation (the feedback retry). */
  isRetry: boolean;
  promptChars: number;
}

const TRIGGERS: readonly SimulateTrigger[] = ['fenced', 'invalid', 'invalid-always', 'timeout', 'ratelimit', 'error', 'truncated'];

function promptText(prompt: LanguageModelV4Prompt): string {
  return prompt
    .map((m) =>
      typeof m.content === 'string'
        ? m.content
        : m.content.map((part) => ('text' in part && typeof part.text === 'string' ? part.text : '')).join(''),
    )
    .join('\n');
}

function readTicket(prompt: LanguageModelV4Prompt): ReadTicket {
  const text = promptText(prompt);
  const ticket = /<ticket>([\s\S]*?)<\/ticket>/.exec(text)?.[1] ?? '';
  const raw = /\[simulate:([\w-]+)\]/i.exec(ticket)?.[1]?.toLowerCase();
  return {
    subject: /^Subject: (.*)$/m.exec(ticket)?.[1] ?? '',
    customerName: /^Customer: (.*)$/m.exec(ticket)?.[1],
    body: /\nBody:\n([\s\S]*)$/.exec(ticket)?.[1] ?? '',
    trigger: TRIGGERS.find((t) => t === raw),
    isDraft: text.includes('<classification>'),
    isRetry: prompt.some((m) => m.role === 'assistant'),
    promptChars: text.length,
  };
}

/** Rough token estimate (~4 characters per token), so usage logging has realistic numbers. */
function usage(promptChars: number, outputChars: number): LanguageModelV4Usage {
  const input = Math.ceil(promptChars / 4);
  const output = Math.ceil(outputChars / 4);
  return {
    inputTokens: { total: input, noCache: input, cacheRead: 0, cacheWrite: 0 },
    outputTokens: { total: output, text: output, reasoning: 0 },
  };
}

/** Splits text into word-sized chunks, keeping whitespace, like a token stream. */
export function chunkText(text: string): string[] {
  return text.match(/\S+\s*|\s+/g) ?? [];
}

function providerError(statusCode: 429 | 503): APICallError {
  return new APICallError({
    message: statusCode === 429 ? 'Rate limit exceeded' : 'Service unavailable',
    url: 'mock://scripted-model',
    requestBodyValues: {},
    statusCode,
    isRetryable: true,
  });
}

/** Hangs like a stuck provider until the caller gives up, then fails with the abort reason. */
function waitForAbort(signal: AbortSignal | undefined): Promise<never> {
  return new Promise((_, reject) => {
    if (!signal) return; // Never settles: only safe because the triage layer always passes a signal.
    if (signal.aborted) return reject(signal.reason);
    signal.addEventListener('abort', () => reject(signal.reason), { once: true });
  });
}

/** Breaks the JSON the way models do: an enum value outside the allowed set. */
function corrupt(classifyJson: string): string {
  return classifyJson.replace(/"urgency":"[a-z]+"/, '"urgency":"urgent"');
}

async function doGenerate(options: LanguageModelV4CallOptions) {
  const ticket = readTicket(options.prompt);
  if (ticket.trigger === 'timeout') await waitForAbort(options.abortSignal);
  if (ticket.trigger === 'ratelimit') throw providerError(429);

  let text = findScripted(ticket).classify;
  if (ticket.trigger === 'invalid-always' || (ticket.trigger === 'invalid' && !ticket.isRetry)) {
    text = corrupt(text);
  }
  if (ticket.trigger === 'fenced') text = `Here is the classification:\n\`\`\`json\n${text}\n\`\`\``;

  return {
    content: [{ type: 'text' as const, text }],
    finishReason: { unified: 'stop' as const, raw: 'stop' },
    usage: usage(ticket.promptChars, text.length),
    warnings: [],
  };
}

function streamFor(options: LanguageModelV4CallOptions, chunkDelayMs: number) {
  const ticket = readTicket(options.prompt);
  const scripted = findScripted(ticket);
  const fullText = ticket.isDraft ? scripted.draft : scripted.summary;
  // `[simulate:truncated]` stops the draft halfway, like a model that hits its token limit.
  const truncated = ticket.trigger === 'truncated' && ticket.isDraft;
  const text = truncated ? fullText.slice(0, Math.floor(fullText.length / 2)) : fullText;
  const deltas = chunkText(text);

  const parts: LanguageModelV4StreamPart[] = [
    { type: 'stream-start', warnings: [] },
    { type: 'text-start', id: 'text-1' },
  ];
  // `[simulate:error]` drops the summary stream halfway, like a provider connection reset.
  const failAt = ticket.trigger === 'error' && !ticket.isDraft ? Math.floor(deltas.length / 2) : -1;
  for (const [index, delta] of deltas.entries()) {
    if (index === failAt) {
      parts.push({ type: 'error', error: providerError(503) });
      break;
    }
    parts.push({ type: 'text-delta', id: 'text-1', delta });
  }
  if (failAt === -1) {
    parts.push(
      { type: 'text-end', id: 'text-1' },
      {
        type: 'finish',
        finishReason: truncated ? { unified: 'length', raw: 'length' } : { unified: 'stop', raw: 'stop' },
        usage: usage(ticket.promptChars, text.length),
      },
    );
  }

  // `null` skips the timer entirely; `0` would still schedule a setTimeout per chunk (~5 ms each on Windows).
  const delay = chunkDelayMs > 0 ? chunkDelayMs : null;
  return { stream: simulateReadableStream({ chunks: parts, initialDelayInMs: delay, chunkDelayInMs: delay }) };
}

export function createMockModel({ chunkDelayMs }: MockModelOptions): LanguageModelV4 {
  return new MockLanguageModelV4({
    provider: 'mock',
    modelId: MOCK_MODEL_ID,
    doGenerate,
    doStream: async (options) => streamFor(options, chunkDelayMs),
  });
}
