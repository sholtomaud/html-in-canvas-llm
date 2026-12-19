import { test, describe } from 'node:test';
import assert from 'node:assert';
import { parseSSE } from './sse.ts';

async function collect<T>(iterable: AsyncIterable<T>): Promise<T[]> {
  const out: T[] = [];
  for await (const item of iterable) out.push(item);
  return out;
}

async function* chunks(...parts: string[]) {
  for (const part of parts) yield part;
}

describe('parseSSE', () => {
  test('parses events split across chunks', async () => {
    const events = await collect(
      parseSSE(chunks('event: a\nda', 'ta: {"x":1}\n\n', 'data: two\n\n'))
    );
    assert.deepStrictEqual(events, [
      { event: 'a', data: '{"x":1}' },
      { event: undefined, data: 'two' },
    ]);
  });

  test('joins multi-line data, ignores comments and handles CRLF', async () => {
    const events = await collect(
      parseSSE(chunks(': ping\r\ndata: a\r\ndata: b\r\n\r\n'))
    );
    assert.deepStrictEqual(events, [{ event: undefined, data: 'a\nb' }]);
  });

  test('flushes a final event without a trailing blank line', async () => {
    const events = await collect(parseSSE(chunks('data: last')));
    assert.deepStrictEqual(events, [{ event: undefined, data: 'last' }]);
  });

  test('decodes byte chunks, including a character split between them', async () => {
    const bytes = new TextEncoder().encode('data: é\n\n');
    async function* split() {
      yield bytes.slice(0, 7); // "data: " plus the first byte of é
      yield bytes.slice(7);
    }
    const events = await collect(parseSSE(split()));
    assert.deepStrictEqual(events, [{ event: undefined, data: 'é' }]);
  });
});
