import { parseSse, type SseFrame } from './sse-parser';

/** A body that arrives in exactly these byte chunks, like packets on the wire. */
function streamOf(chunks: (string | Uint8Array)[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(typeof chunk === 'string' ? encoder.encode(chunk) : chunk);
      controller.close();
    },
  });
}

async function collect(body: ReadableStream<Uint8Array>): Promise<SseFrame[]> {
  const frames: SseFrame[] = [];
  for await (const frame of parseSse(body)) frames.push(frame);
  return frames;
}

describe('parseSse', () => {
  it('reads named frames', async () => {
    const frames = await collect(streamOf(['event: ticket\ndata: {"a":1}\n\nevent: done\ndata: {"b":2}\n\n']));
    expect(frames).toEqual([
      { event: 'ticket', data: '{"a":1}' },
      { event: 'done', data: '{"b":2}' },
    ]);
  });

  it('reassembles frames split mid-line and across chunks', async () => {
    const frames = await collect(streamOf(['eve', 'nt: summary_delta\nda', 'ta: {"delta":"Hel', 'lo"}\n', '\n']));
    expect(frames).toEqual([{ event: 'summary_delta', data: '{"delta":"Hello"}' }]);
  });

  it('keeps a multi-byte character that is split between chunks', async () => {
    const bytes = new TextEncoder().encode('data: Здравей ✓\n\n');
    const cut = 9; // inside the first Cyrillic letter (2 bytes each)
    const frames = await collect(streamOf([bytes.slice(0, cut), bytes.slice(cut)]));
    expect(frames).toEqual([{ data: 'Здравей ✓' }]);
  });

  it('handles CRLF and CR line endings, including a CRLF split between chunks', async () => {
    const frames = await collect(streamOf(['data: one\r', '\n\r\ndata: two\r\r']));
    expect(frames).toEqual([{ data: 'one' }, { data: 'two' }]);
  });

  it('joins multi-line data, ignores comments and drops an unterminated last frame', async () => {
    const frames = await collect(streamOf([': keep-alive\n\ndata: line 1\ndata: line 2\n\ndata: cut off']));
    expect(frames).toEqual([{ data: 'line 1\nline 2' }]);
  });
});
