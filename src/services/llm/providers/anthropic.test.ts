import { test, describe } from 'node:test';
import assert from 'node:assert';
import { anthropic } from './anthropic.ts';
import { body, collect, sampleRequest, sse, textOf } from './test-helpers.ts';

const config = {
  model: 'claude-opus-5-5',
  apiKey: 'sk-test',
  effort: 'high' as const,
};

describe('anthropic provider', () => {
  test('builds a streaming Messages request a browser may send', () => {
    const { url, init } = anthropic.buildRequest(config, sampleRequest);
    assert.strictEqual(url, 'https://api.anthropic.com/v1/messages');
    const headers = init.headers as Record<string, string>;
    assert.strictEqual(headers['x-api-key'], 'sk-test');
    assert.strictEqual(headers['anthropic-version'], '2023-06-01');
    assert.strictEqual(
      headers['anthropic-dangerous-direct-browser-access'],
      'true'
    );

    const sent = body(init);
    assert.strictEqual(sent.model, 'claude-opus-5-5');
    assert.strictEqual(sent.stream, true);
    assert.strictEqual(sent.system, 'Be brief.');
    assert.deepStrictEqual(sent.output_config, { effort: 'high' });
    assert.deepStrictEqual(sent.tools, [
      {
        name: 'create_panel',
        description: 'Adds a panel.',
        input_schema: sampleRequest.tools[0].inputSchema,
        eager_input_streaming: true,
      },
    ]);
    assert.deepStrictEqual(sent.messages, [
      { role: 'user', content: [{ type: 'text', text: 'Show a panel' }] },
      {
        role: 'assistant',
        content: [
          { type: 'text', text: 'Sure.' },
          {
            type: 'tool_use',
            id: 'call_1',
            name: 'create_panel',
            input: { title: 'Hi' },
          },
        ],
      },
      {
        role: 'user',
        content: [
          {
            type: 'tool_result',
            tool_use_id: 'call_1',
            content: '{"id":"p1"}',
            is_error: false,
          },
        ],
      },
    ]);
  });

  test('replays its own raw assistant content unchanged', () => {
    const raw = [
      { type: 'thinking', thinking: '', signature: 'sig' },
      { type: 'text', text: 'Sure.' },
    ];
    const request = {
      ...sampleRequest,
      messages: sampleRequest.messages.map((m, i) =>
        i === 1 ? { ...m, raw: { provider: 'anthropic', data: raw } } : m
      ),
    };
    const sent = body(anthropic.buildRequest(config, request).init);
    assert.deepStrictEqual(
      (sent.messages as { content: unknown }[])[1].content,
      raw
    );
  });

  test('streams text, thinking and a tool call, then reports the raw turn', async () => {
    const events = await collect(
      anthropic.parse(
        sse(
          [
            'message_start',
            { type: 'message_start', message: { usage: { input_tokens: 12 } } },
          ],
          [
            'content_block_start',
            {
              type: 'content_block_start',
              index: 0,
              content_block: { type: 'thinking', thinking: '' },
            },
          ],
          [
            'content_block_delta',
            {
              type: 'content_block_delta',
              index: 0,
              delta: { type: 'thinking_delta', thinking: 'Plan.' },
            },
          ],
          [
            'content_block_delta',
            {
              type: 'content_block_delta',
              index: 0,
              delta: { type: 'signature_delta', signature: 'sig' },
            },
          ],
          ['content_block_stop', { type: 'content_block_stop', index: 0 }],
          [
            'content_block_start',
            {
              type: 'content_block_start',
              index: 1,
              content_block: { type: 'text', text: '' },
            },
          ],
          [
            'content_block_delta',
            {
              type: 'content_block_delta',
              index: 1,
              delta: { type: 'text_delta', text: 'Hel' },
            },
          ],
          [
            'content_block_delta',
            {
              type: 'content_block_delta',
              index: 1,
              delta: { type: 'text_delta', text: 'lo' },
            },
          ],
          ['content_block_stop', { type: 'content_block_stop', index: 1 }],
          [
            'content_block_start',
            {
              type: 'content_block_start',
              index: 2,
              content_block: {
                type: 'tool_use',
                id: 'tu_1',
                name: 'create_panel',
                input: {},
              },
            },
          ],
          [
            'content_block_delta',
            {
              type: 'content_block_delta',
              index: 2,
              delta: { type: 'input_json_delta', partial_json: '{"title":' },
            },
          ],
          [
            'content_block_delta',
            {
              type: 'content_block_delta',
              index: 2,
              delta: { type: 'input_json_delta', partial_json: '"Hi"}' },
            },
          ],
          ['content_block_stop', { type: 'content_block_stop', index: 2 }],
          [
            'message_delta',
            {
              type: 'message_delta',
              delta: { stop_reason: 'tool_use' },
              usage: { output_tokens: 30 },
            },
          ],
          ['message_stop', { type: 'message_stop' }]
        )
      )
    );
    assert.strictEqual(textOf(events), 'Hello');
    assert.deepStrictEqual(
      events.find((e) => e.type === 'thinking'),
      { type: 'thinking', text: 'Plan.' }
    );
    assert.deepStrictEqual(
      events.find((e) => e.type === 'tool_call'),
      {
        type: 'tool_call',
        id: 'tu_1',
        name: 'create_panel',
        args: { title: 'Hi' },
      }
    );
    const done = events.at(-1);
    assert.deepStrictEqual(done, {
      type: 'done',
      stopReason: 'tool_use',
      usage: { inputTokens: 12, outputTokens: 30 },
      raw: [
        { type: 'thinking', thinking: 'Plan.', signature: 'sig' },
        { type: 'text', text: 'Hello' },
        {
          type: 'tool_use',
          id: 'tu_1',
          name: 'create_panel',
          input: { title: 'Hi' },
        },
      ],
    });
  });

  test('reports truncated tool input as an error instead of guessing', async () => {
    const events = await collect(
      anthropic.parse(
        sse(
          [
            'content_block_start',
            {
              type: 'content_block_start',
              index: 0,
              content_block: {
                type: 'tool_use',
                id: 't',
                name: 'x',
                input: {},
              },
            },
          ],
          [
            'content_block_delta',
            {
              type: 'content_block_delta',
              index: 0,
              delta: { type: 'input_json_delta', partial_json: '{"a":' },
            },
          ],
          ['content_block_stop', { type: 'content_block_stop', index: 0 }],
          [
            'message_delta',
            { type: 'message_delta', delta: { stop_reason: 'max_tokens' } },
          ],
          ['message_stop', { type: 'message_stop' }]
        )
      )
    );
    const call = events.find((e) => e.type === 'tool_call');
    assert.ok(call && call.type === 'tool_call' && call.error);
    assert.deepStrictEqual(events.at(-1)?.type === 'done' && events.at(-1), {
      type: 'done',
      stopReason: 'max_tokens',
      usage: {},
      raw: [{ type: 'tool_use', id: 't', name: 'x', input: {} }],
    });
  });

  test('surfaces stream errors', async () => {
    const events = await collect(
      anthropic.parse(
        sse([
          'error',
          {
            type: 'error',
            error: { type: 'overloaded_error', message: 'Overloaded' },
          },
        ])
      )
    );
    assert.deepStrictEqual(events, [
      { type: 'error', message: 'overloaded_error: Overloaded' },
    ]);
  });
});
