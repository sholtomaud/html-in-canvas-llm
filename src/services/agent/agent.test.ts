import { test, describe } from 'node:test';
import assert from 'node:assert';
import { Agent, type AgentEvent } from './agent.ts';
import { ToolRegistry } from '../tools/registry.ts';
import type { ChatRequest, Provider, StreamEvent } from '../llm/types.ts';

/** A provider that plays back one scripted reply per request. */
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
        replies[requests.length - 1] ?? [{ type: 'done', stopReason: 'end' }]
      );
    },
  };
  return { provider, requests };
}

function tools() {
  const registry = new ToolRegistry();
  const calls: unknown[] = [];
  registry.register({
    name: 'create_panel',
    description: 'Adds a panel.',
    inputSchema: {
      type: 'object',
      required: ['title'],
      properties: { title: { type: 'string' } },
    },
    run: (input) => {
      calls.push(input);
      return { id: 'p1' };
    },
  });
  return { registry, calls };
}

const config = { model: 'm', apiKey: '' };

describe('Agent', () => {
  test('runs tool calls and feeds results back until the model stops', async () => {
    const { provider, requests } = scripted([
      [
        { type: 'text', text: 'Making it.' },
        {
          type: 'tool_call',
          id: 't1',
          name: 'create_panel',
          args: { title: 'Hi' },
        },
        { type: 'done', stopReason: 'tool_use', raw: ['raw-1'] },
      ],
      [
        { type: 'text', text: 'Done.' },
        { type: 'done', stopReason: 'end' },
      ],
    ]);
    const { registry, calls } = tools();
    const agent = new Agent({ tools: registry, system: () => 'sys' });
    const events: AgentEvent[] = [];
    await agent.send('Show a panel', provider, config, (e) => events.push(e));

    assert.deepStrictEqual(calls, [{ title: 'Hi' }]);
    assert.strictEqual(requests.length, 2);
    assert.strictEqual(requests[0].system, 'sys');
    assert.deepStrictEqual(
      requests[0].tools.map((t) => t.name),
      ['create_panel']
    );
    assert.deepStrictEqual(agent.history, [
      { role: 'user', parts: [{ type: 'text', text: 'Show a panel' }] },
      {
        role: 'assistant',
        parts: [
          { type: 'text', text: 'Making it.' },
          {
            type: 'tool_call',
            id: 't1',
            name: 'create_panel',
            args: { title: 'Hi' },
          },
        ],
        raw: { provider: 'scripted', data: ['raw-1'] },
      },
      {
        role: 'user',
        parts: [
          {
            type: 'tool_result',
            id: 't1',
            name: 'create_panel',
            content: '{"id":"p1"}',
            isError: false,
          },
        ],
      },
      { role: 'assistant', parts: [{ type: 'text', text: 'Done.' }] },
    ]);
    assert.deepStrictEqual(
      events.filter((e) => e.type === 'tool_result'),
      [
        {
          type: 'tool_result',
          id: 't1',
          name: 'create_panel',
          content: '{"id":"p1"}',
          isError: false,
        },
      ]
    );
    assert.deepStrictEqual(events.at(-1), { type: 'done', reason: 'end' });
  });

  test('answers a tool call with broken arguments with an error, without running it', async () => {
    const { provider } = scripted([
      [
        {
          type: 'tool_call',
          id: 't1',
          name: 'create_panel',
          args: {},
          error: 'not valid JSON',
        },
        { type: 'done', stopReason: 'max_tokens' },
      ],
    ]);
    const { registry, calls } = tools();
    const agent = new Agent({ tools: registry, system: () => '' });
    await agent.send('x', provider, config, () => {});
    assert.deepStrictEqual(calls, []);
    const result = agent.history[2].parts[0];
    assert.ok(result.type === 'tool_result' && result.isError);
    assert.match(result.content, /not valid JSON/);
  });

  test('stops after the step limit', async () => {
    const loop: StreamEvent[] = [
      {
        type: 'tool_call',
        id: 't',
        name: 'create_panel',
        args: { title: 'a' },
      },
      { type: 'done', stopReason: 'tool_use' },
    ];
    const { provider, requests } = scripted([loop, loop, loop, loop]);
    const agent = new Agent({
      tools: tools().registry,
      system: () => '',
      maxSteps: 2,
    });
    const events: AgentEvent[] = [];
    await agent.send('x', provider, config, (e) => events.push(e));
    assert.strictEqual(requests.length, 2);
    assert.deepStrictEqual(events.at(-1), {
      type: 'done',
      reason: 'max_steps',
    });
  });

  test('reports a provider error and keeps the history valid', async () => {
    const { provider } = scripted([
      [
        { type: 'text', text: 'par' },
        { type: 'error', message: 'HTTP 500: x' },
      ],
    ]);
    const agent = new Agent({ tools: tools().registry, system: () => '' });
    const events: AgentEvent[] = [];
    await agent.send('x', provider, config, (e) => events.push(e));
    assert.deepStrictEqual(agent.history, [
      { role: 'user', parts: [{ type: 'text', text: 'x' }] },
    ]);
    assert.deepStrictEqual(events.slice(-2), [
      { type: 'error', message: 'HTTP 500: x' },
      { type: 'done', reason: 'error' },
    ]);
  });

  test('when aborted, answers pending tool calls so the next turn is valid', async () => {
    const controller = new AbortController();
    const { provider } = scripted([
      [
        {
          type: 'tool_call',
          id: 't1',
          name: 'create_panel',
          args: { title: 'a' },
        },
        {
          type: 'tool_call',
          id: 't2',
          name: 'create_panel',
          args: { title: 'b' },
        },
        { type: 'done', stopReason: 'tool_use' },
      ],
    ]);
    const registry = new ToolRegistry();
    registry.register({
      name: 'create_panel',
      description: '',
      inputSchema: { type: 'object' },
      run: () => controller.abort(),
    });
    const agent = new Agent({ tools: registry, system: () => '' });
    const events: AgentEvent[] = [];
    await agent.send(
      'x',
      provider,
      config,
      (e) => events.push(e),
      controller.signal
    );
    const results = agent.history[2].parts;
    assert.deepStrictEqual(
      results.map((p) => p.type === 'tool_result' && [p.id, p.isError]),
      [
        ['t1', false],
        ['t2', true],
      ]
    );
    assert.deepStrictEqual(events.at(-1), { type: 'done', reason: 'aborted' });
  });

  test('reset clears the conversation', async () => {
    const { provider } = scripted([
      [
        { type: 'text', text: 'hi' },
        { type: 'done', stopReason: 'end' },
      ],
    ]);
    const agent = new Agent({ tools: tools().registry, system: () => '' });
    await agent.send('x', provider, config, () => {});
    agent.reset();
    assert.deepStrictEqual(agent.history, []);
  });
});
