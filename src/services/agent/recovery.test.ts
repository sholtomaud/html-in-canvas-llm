// A model must not end its turn on a failed tool call as if it had worked.
import { test, describe } from 'node:test';
import assert from 'node:assert';
import { Agent, type AgentEvent } from './agent.ts';
import { ToolRegistry } from '../tools/registry.ts';
import type { ChatRequest, Provider, StreamEvent } from '../llm/types.ts';

function scripted(replies: StreamEvent[][]) {
  const requests: ChatRequest[] = [];
  const provider: Provider = {
    id: 'scripted',
    label: 'Scripted',
    models: ['m'],
    defaultModel: 'm',
    defaultBaseUrl: '',
    needsKey: false,
    buildRequest: () => ({ url: '', init: {} }),
    parse: async function* () {},
    stream: async function* (_config, request) {
      requests.push(structuredClone(request));
      yield* (
        replies[requests.length - 1] ?? [
          { type: 'text', text: 'Done.' },
          { type: 'done', stopReason: 'end' },
        ]
      );
    },
  };
  return { provider, requests };
}

function registry() {
  const tools = new ToolRegistry();
  tools.register({
    name: 'create_panel',
    description: 'Adds a panel.',
    inputSchema: {
      type: 'object',
      required: ['kind'],
      properties: { kind: { type: 'string' } },
    },
    run: () => ({ id: 'p1' }),
  });
  return tools;
}

const call = (id: string, args: Record<string, unknown>): StreamEvent => ({
  type: 'tool_call',
  id,
  name: 'create_panel',
  args,
});
const config = { model: 'm', apiKey: '' };
const lastUserText = (request: ChatRequest) => {
  const part = request.messages.at(-1)?.parts.at(-1);
  return part?.type === 'text' ? part.text : '';
};

describe('Agent recovery', () => {
  test('a reply that follows a failed call is sent back once to be fixed', async () => {
    const { provider, requests } = scripted([
      [call('a', {}), { type: 'done', stopReason: 'tool_use' }],
      [
        { type: 'text', text: 'I have showcased the surface.' },
        { type: 'done', stopReason: 'end' },
      ],
      [call('b', { kind: 'html' }), { type: 'done', stopReason: 'tool_use' }],
    ]);
    const events: AgentEvent[] = [];
    await new Agent({ tools: registry(), system: () => '' }).send(
      'Show me',
      provider,
      config,
      (e) => events.push(e)
    );
    assert.strictEqual(requests.length, 4);
    assert.match(lastUserText(requests[2]), /create_panel failed/);
    assert.match(lastUserText(requests[2]), /kind/);
    assert.ok(events.some((e) => e.type === 'notice'));
    assert.deepStrictEqual(events.at(-1), { type: 'done', reason: 'end' });
  });

  test('it is sent back only once per message', async () => {
    const failing = [call('a', {}), { type: 'done', stopReason: 'tool_use' }];
    const ending = [
      { type: 'text', text: 'Done.' },
      { type: 'done', stopReason: 'end' },
    ] as StreamEvent[];
    const { provider, requests } = scripted([
      failing as StreamEvent[],
      ending,
      failing as StreamEvent[],
      ending,
    ]);
    await new Agent({ tools: registry(), system: () => '' }).send(
      'Show me',
      provider,
      config,
      () => {}
    );
    assert.strictEqual(requests.length, 4);
  });

  test('a reply after successful calls ends the turn', async () => {
    const { provider, requests } = scripted([
      [call('a', { kind: 'html' }), { type: 'done', stopReason: 'tool_use' }],
    ]);
    await new Agent({ tools: registry(), system: () => '' }).send(
      'Show me',
      provider,
      config,
      () => {}
    );
    assert.strictEqual(requests.length, 2);
  });

  test('a function call the provider could not parse is asked for again', async () => {
    const { provider, requests } = scripted([
      [
        {
          type: 'done',
          stopReason: 'malformed_call',
          detail: 'Malformed function call: create_panel(html=...',
        },
      ],
    ]);
    const events: AgentEvent[] = [];
    await new Agent({ tools: registry(), system: () => '' }).send(
      'Show me',
      provider,
      config,
      (e) => events.push(e)
    );
    assert.strictEqual(requests.length, 2);
    assert.match(lastUserText(requests[1]), /could not be read/);
    assert.match(lastUserText(requests[1]), /Malformed function call/);
    assert.deepStrictEqual(events.at(-1), { type: 'done', reason: 'end' });
  });
});
