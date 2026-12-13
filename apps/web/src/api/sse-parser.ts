export interface SseFrame {
  /** The `event:` field, if the server sent one. */
  event?: string;
  /** All `data:` lines of the frame, joined with "\n". */
  data: string;
}

/**
 * Reads a Server-Sent Events body into frames. `EventSource` only supports GET, and
 * triage is a POST with a JSON body, so the stream is read with `fetch` and parsed here.
 *
 * Network chunks do not respect frame boundaries: a chunk can end mid-line or even in the
 * middle of a multi-byte character, so text is decoded in streaming mode and buffered
 * until a blank line closes the frame.
 */
export async function* parseSse(body: ReadableStream<Uint8Array>): AsyncGenerator<SseFrame> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let event: string | undefined;
  let data: string[] = [];

  function* takeLines(final = false): Generator<SseFrame> {
    let newline: number;
    while ((newline = buffer.search(/\r\n|\r|\n/)) !== -1) {
      // A lone "\r" at the end of the buffer may be the first half of "\r\n": wait for more,
      // unless the stream has ended.
      if (!final && buffer[newline] === '\r' && newline === buffer.length - 1) return;
      const line = buffer.slice(0, newline);
      buffer = buffer.slice(newline + (buffer.startsWith('\r\n', newline) ? 2 : 1));

      if (line === '') {
        // A blank line ends the frame. Frames without data (e.g. only a comment) are skipped.
        if (data.length > 0) yield { ...(event !== undefined ? { event } : {}), data: data.join('\n') };
        event = undefined;
        data = [];
        continue;
      }
      if (line.startsWith(':')) continue; // comment / keep-alive
      const colon = line.indexOf(':');
      const field = colon === -1 ? line : line.slice(0, colon);
      let value = colon === -1 ? '' : line.slice(colon + 1);
      if (value.startsWith(' ')) value = value.slice(1);
      if (field === 'data') data.push(value);
      else if (field === 'event') event = value;
      // `id` and `retry` are not used by this API.
    }
  }

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      yield* takeLines();
    }
    // Flush the decoder; a final frame without its trailing blank line is incomplete and dropped.
    buffer += decoder.decode();
    yield* takeLines(true);
  } finally {
    // Stops the download if the consumer breaks out early (e.g. after an `error` event).
    reader.releaseLock();
    await body.cancel().catch(() => {});
  }
}
