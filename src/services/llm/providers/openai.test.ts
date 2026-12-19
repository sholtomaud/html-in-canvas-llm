import { test, describe } from 'node:test';
import assert from 'node:assert';
import { openai, ollama } from './openai.ts';
import { body, collect, sampleRequest, sse, textOf } from './test-helpers.ts';

describe('OpenAI-compatible provider', () => {
  test('builds a streaming Chat Completions request', () => {
    const { url, init } = openai.buildRequest(
      { model: 'gpt-x', apiKey: 'k', effort: 'low' },
      sampleRequest
    );
    assert.strictEqual(url, 'https://api.openai.com/v1/chat/completions');
    assert.strictEqual(
      (init.headers as Record<string, string>).authorization,
      'Bearer k'
    );
    const sent = body(init);
    assert.strictEqual(sent.stream, true);
    assert.strictEqual(sent.reasoning_effort, 'low');
    assert.deepStrictEqual(sent.tools, [
      {
        type: 'function',
        function: {
          name: 'create_panel',
          description: 'Adds a panel.',
          parameters: sampleRequest.tools[0].inputSchema,
        },
      },
    ]);
    assert.deepStrictEqual(sent.messages, [
      { role: 'system', content: 'Be brief.' },
      { role: 'user', content: 'Show a panel' },
      {
        role: 'assistant',
        content: 'Sure.',
        tool_calls: [
          {
            id: 'call_1',
            type: 'function',
            function: { name: 'create_panel', arguments: '{"title":"Hi"}' },
          },
        ],
      },
      { role: 'tool', tool_call_id: 'call_1', content: '{"id":"p1"}' },
    ]);
  });

  test('a local server needs no key and uses its own base URL', () => {
    const { url, init } = ollama.buildRequest(
      { model: 'llama', apiKey: '', baseUrl: 'http://localhost:11434/v1/' },
      sampleRequest
    );
    assert.strictEqual(url, 'http://localhost:11434/v1/chat/completions');
    assert.strictEqual(
      (init.headers as Record<string, string>).authorization,
      undefined
    );
  });

  test('assembles tool calls streamed in pieces', async () => {
    const chunk = (delta: object, finish: string | null = null) => ({
      choices: [{ index: 0, delta, finish_reason: finish }],
    });
    const events = await collect(
      openai.parse(
        sse(
          chunk({ role: 'assistant', content: 'On ' }),
          chunk({ content: 'it.' }),
          chunk({ reasoning_content: 'hmm' }),
          chunk({
            tool_calls: [
              {
                index: 0,
                id: 'c1',
                type: 'function',
                function: { name: 'create_panel', arguments: '' },
              },
            ],
          }),
          chunk({
            tool_calls: [{ index: 0, function: { arguments: '{"title"' } }],
          }),
          chunk({
            tool_calls: [{ index: 0, function: { arguments: ':"Hi"}' } }],
          }),
          chunk({}, 'tool_calls'),
          { choices: [], usage: { prompt_tokens: 5, completion_tokens: 9 } },
          '[DONE]'
        )
      )
    );
    assert.strictEqual(textOf(events), 'On it.');
    assert.ok(events.some((e) => e.type === 'thinking' && e.text === 'hmm'));
    assert.deepStrictEqual(
      events.find((e) => e.type === 'tool_call'),
      {
        type: 'tool_call',
        id: 'c1',
        name: 'create_panel',
        args: { title: 'Hi' },
      }
    );
    assert.deepStrictEqual(events.at(-1), {
      type: 'done',
      stopReason: 'tool_use',
      usage: { inputTokens: 5, outputTokens: 9 },
    });
  });

  test('surfaces an error object in the stream', async () => {
    const events = await collect(
      openai.parse(sse({ error: { message: 'bad key' } }))
    );
    assert.deepStrictEqual(events, [{ type: 'error', message: 'bad key' }]);
  });
});
