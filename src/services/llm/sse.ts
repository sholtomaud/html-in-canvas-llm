import type { SSEMessage } from './types.ts';

/**
 * Parses a server-sent event stream (text/event-stream) into messages.
 * Accepts the body's byte chunks or already-decoded strings.
 */
export async function* parseSSE(
  chunks: AsyncIterable<Uint8Array | string>
): AsyncIterable<SSEMessage> {
  const decoder = new TextDecoder();
  let buffer = '';
  let event: string | undefined;
  let data: string[] = [];

  function* flush(): Generator<SSEMessage> {
    if (data.length) yield { event, data: data.join('\n') };
    event = undefined;
    data = [];
  }

  function* lines(final: boolean): Generator<SSEMessage> {
    const parts = buffer.split(/\r\n|\r|\n/);
    buffer = final ? '' : (parts.pop() ?? '');
    for (const line of parts) {
      if (line === '') {
        yield* flush();
      } else if (!line.startsWith(':')) {
        const colon = line.indexOf(':');
        const field = colon === -1 ? line : line.slice(0, colon);
        let value = colon === -1 ? '' : line.slice(colon + 1);
        if (value.startsWith(' ')) value = value.slice(1);
        if (field === 'data') data.push(value);
        else if (field === 'event') event = value;
      }
    }
  }

  for await (const chunk of chunks) {
    buffer +=
      typeof chunk === 'string'
        ? chunk
        : decoder.decode(chunk, { stream: true });
    yield* lines(false);
  }
  buffer += decoder.decode();
  yield* lines(true);
  yield* flush();
}
