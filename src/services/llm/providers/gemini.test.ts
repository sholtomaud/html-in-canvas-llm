import { test, describe } from 'node:test';
import assert from 'node:assert';
import { gemini } from './gemini.ts';
import { body, collect, sampleRequest, sse, textOf } from './test-helpers.ts';

describe('gemini provider', () => {
  test('builds a streamGenerateContent request', () => {
    const { url, init } = gemini.buildRequest(
      { model: 'gemini-x', apiKey: 'g' },
      sampleRequest
    );
    assert.strictEqual(
      url,
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-x:streamGenerateContent?alt=sse'
    );
    assert.strictEqual(
      (init.headers as Record<string, string>)['x-goog-api-key'],
      'g'
    );
    const sent = body(init);
    assert.deepStrictEqual(sent.systemInstruction, {
      parts: [{ text: 'Be brief.' }],
    });
    assert.deepStrictEqual(sent.tools, [
      {
        functionDeclarations: [
          {
            name: 'create_panel',
            description: 'Adds a panel.',
            parametersJsonSchema: sampleRequest.tools[0].inputSchema,
          },
        ],
      },
    ]);
    assert.deepStrictEqual(sent.contents, [
      { role: 'user', parts: [{ text: 'Show a panel' }] },
      {
        role: 'model',
        parts: [
          { text: 'Sure.' },
          {
            functionCall: {
              id: 'call_1',
              name: 'create_panel',
              args: { title: 'Hi' },
            },
          },
        ],
      },
      {
        role: 'user',
        parts: [
          {
            functionResponse: {
              id: 'call_1',
              name: 'create_panel',
              response: { result: '{"id":"p1"}' },
            },
          },
        ],
      },
    ]);
  });

  test('streams text and function calls and keeps the raw parts', async () => {
    const events = await collect(
      gemini.parse(
        sse(
          {
            candidates: [
              {
                content: {
                  role: 'model',
                  parts: [{ text: 'why', thought: true }],
                },
              },
            ],
          },
          {
            candidates: [
              { content: { role: 'model', parts: [{ text: 'Here ' }] } },
            ],
          },
          {
            candidates: [
              {
                content: {
                  role: 'model',
                  parts: [
                    {
                      functionCall: {
                        name: 'create_panel',
                        args: { title: 'Hi' },
                      },
                      thoughtSignature: 's',
                    },
                  ],
                },
                finishReason: 'STOP',
              },
            ],
            usageMetadata: { promptTokenCount: 3, candidatesTokenCount: 4 },
          }
        )
      )
    );
    assert.strictEqual(textOf(events), 'Here ');
    assert.ok(events.some((e) => e.type === 'thinking' && e.text === 'why'));
    const call = events.find((e) => e.type === 'tool_call');
    assert.ok(call && call.type === 'tool_call');
    assert.strictEqual(call.name, 'create_panel');
    assert.deepStrictEqual(call.args, { title: 'Hi' });
    const done = events.at(-1);
    assert.ok(done && done.type === 'done');
    assert.strictEqual(done.stopReason, 'tool_use');
    assert.deepStrictEqual(done.usage, { inputTokens: 3, outputTokens: 4 });
    assert.strictEqual((done.raw as unknown[]).length, 3);
  });
});
