import type { FastifyReply } from 'fastify';
import type { StreamEvent } from '@strata/shared';

export interface SseStream {
  send(event: StreamEvent): void;
  end(): void;
  /** True once the client has gone away or the stream was ended. */
  readonly closed: boolean;
}

/** One SSE frame. The JSON has no raw newlines, so a single `data:` line is enough. */
export function formatSseFrame(event: StreamEvent): string {
  return `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
}

/**
 * Takes the response over from Fastify and opens a Server-Sent Events stream.
 * After `hijack()` Fastify no longer sends a reply for this request: we write to the
 * raw Node response ourselves, like `res.write()` in Express.
 */
export function openSse(reply: FastifyReply): SseStream {
  reply.hijack();
  const res = reply.raw;
  // Headers set earlier through `reply.header()` (e.g. x-request-id) are not sent after hijack: copy them.
  for (const [name, value] of Object.entries(reply.getHeaders())) {
    if (value !== undefined) res.setHeader(name, value);
  }
  res.writeHead(200, {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-cache, no-transform',
    connection: 'keep-alive',
    // Tells nginx (and similar proxies) not to buffer, so each delta reaches the browser at once.
    'x-accel-buffering': 'no',
  });

  const isClosed = () => res.writableEnded || res.destroyed;

  return {
    send(event) {
      if (!isClosed()) res.write(formatSseFrame(event));
    },
    end() {
      if (!isClosed()) res.end();
    },
    get closed() {
      return isClosed();
    },
  };
}
