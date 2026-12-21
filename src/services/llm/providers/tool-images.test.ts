// Tool results can carry images (a snapshot of the surface), and each
// provider sends them in the shape its API accepts.
import { test, describe } from 'node:test';
import assert from 'node:assert';
import type { ChatRequest } from '../types.ts';
import { anthropic } from './anthropic.ts';
import { gemini } from './gemini.ts';
import { openai } from './openai.ts';
import { body, sampleRequest } from './test-helpers.ts';

const image = { mediaType: 'image/jpeg' as const, data: 'QUJD' };

const withImage: ChatRequest = {
  ...sampleRequest,
  messages: [
    ...sampleRequest.messages.slice(0, 2),
    {
      role: 'user',
      parts: [
        {
          type: 'tool_result',
          id: 'call_1',
          name: 'create_panel',
          content: 'Snapshot of the surface',
          images: [image],
        },
      ],
    },
  ],
};

const config = { model: 'm', apiKey: 'k' };

describe('images in tool results', () => {
  test('Anthropic puts them in the tool_result content', () => {
    const sent = body(anthropic.buildRequest(config, withImage).init);
    const messages = sent.messages as { content: unknown[] }[];
    assert.deepStrictEqual(messages.at(-1)!.content, [
      {
        type: 'tool_result',
        tool_use_id: 'call_1',
        is_error: false,
        content: [
          { type: 'text', text: 'Snapshot of the surface' },
          {
            type: 'image',
            source: { type: 'base64', media_type: 'image/jpeg', data: 'QUJD' },
          },
        ],
      },
    ]);
  });

  test('OpenAI follows the tool messages with a user message holding the image', () => {
    const sent = body(openai.buildRequest(config, withImage).init);
    const messages = sent.messages as Record<string, unknown>[];
    assert.deepStrictEqual(messages.at(-2), {
      role: 'tool',
      tool_call_id: 'call_1',
      content: 'Snapshot of the surface',
    });
    assert.deepStrictEqual(messages.at(-1), {
      role: 'user',
      content: [
        { type: 'text', text: 'Image returned by create_panel (call_1):' },
        {
          type: 'image_url',
          image_url: { url: 'data:image/jpeg;base64,QUJD' },
        },
      ],
    });
  });

  test('Gemini adds inline data after the function response', () => {
    const sent = body(gemini.buildRequest(config, withImage).init);
    const contents = sent.contents as { parts: unknown[] }[];
    assert.deepStrictEqual(contents.at(-1)!.parts, [
      {
        functionResponse: {
          id: 'call_1',
          name: 'create_panel',
          response: { result: 'Snapshot of the surface' },
        },
      },
      { inlineData: { mimeType: 'image/jpeg', data: 'QUJD' } },
    ]);
  });

  test('results without images are sent exactly as before', () => {
    const sent = body(anthropic.buildRequest(config, sampleRequest).init);
    const messages = sent.messages as { content: unknown[] }[];
    assert.deepStrictEqual(messages.at(-1)!.content, [
      {
        type: 'tool_result',
        tool_use_id: 'call_1',
        content: '{"id":"p1"}',
        is_error: false,
      },
    ]);
  });
});
