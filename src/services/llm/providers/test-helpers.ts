import type { ChatRequest, SSEMessage, StreamEvent } from '../types.ts';

export async function collect<T>(iterable: AsyncIterable<T>): Promise<T[]> {
  const out: T[] = [];
  for await (const item of iterable) out.push(item);
  return out;
}

/** Server-sent events whose data is each value, JSON-encoded unless a string. */
export async function* sse(
  ...items: (object | string | [string, object])[]
): AsyncIterable<SSEMessage> {
  for (const item of items) {
    if (Array.isArray(item))
      yield { event: item[0], data: JSON.stringify(item[1]) };
    else yield { data: typeof item === 'string' ? item : JSON.stringify(item) };
  }
}

export const textOf = (events: StreamEvent[]) =>
  events.flatMap((e) => (e.type === 'text' ? [e.text] : [])).join('');

/** A conversation with one completed tool round trip. */
export const sampleRequest: ChatRequest = {
  system: 'Be brief.',
  tools: [
    {
      name: 'create_panel',
      description: 'Adds a panel.',
      inputSchema: {
        type: 'object',
        properties: { title: { type: 'string' } },
        required: ['title'],
      },
    },
  ],
  messages: [
    { role: 'user', parts: [{ type: 'text', text: 'Show a panel' }] },
    {
      role: 'assistant',
      parts: [
        { type: 'text', text: 'Sure.' },
        {
          type: 'tool_call',
          id: 'call_1',
          name: 'create_panel',
          args: { title: 'Hi' },
        },
      ],
    },
    {
      role: 'user',
      parts: [
        {
          type: 'tool_result',
          id: 'call_1',
          name: 'create_panel',
          content: '{"id":"p1"}',
        },
      ],
    },
  ],
};

export function body(init: RequestInit): Record<string, unknown> {
  return JSON.parse(String(init.body));
}
