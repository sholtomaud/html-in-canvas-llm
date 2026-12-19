import { test, describe } from 'node:test';
import assert from 'node:assert';
import { streamChat } from './client.ts';
import { openai } from './providers/openai.ts';
import { collect, sampleRequest } from './providers/test-helpers.ts';

const config = { model: 'm', apiKey: 'k' };

function bodyOf(text: string, status = 200) {
  return new Response(text, {
    status,
    headers: { 'content-type': 'text/event-stream' },
  });
}

describe('streamChat', () => {
  test('sends the provider request and parses the streamed body', async () => {
    let seen: { url: string; init?: RequestInit } | undefined;
    const fetchFn = async (url: string | URL | Request, init?: RequestInit) => {
      seen = { url: String(url), init };
      return bodyOf(
        'data: {"choices":[{"delta":{"content":"hi"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n'
      );
    };
    const events = await collect(
      streamChat(openai, config, sampleRequest, { fetch: fetchFn })
    );
    assert.strictEqual(seen?.url, 'https://api.openai.com/v1/chat/completions');
    assert.deepStrictEqual(events, [
      { type: 'text', text: 'hi' },
      { type: 'done', stopReason: 'end', usage: {} },
    ]);
  });

  test('turns an HTTP error into an error event with the API message', async () => {
    const fetchFn = async () =>
      bodyOf(
        '{"error":{"type":"authentication_error","message":"invalid x-api-key"}}',
        401
      );
    const events = await collect(
      streamChat(openai, config, sampleRequest, { fetch: fetchFn })
    );
    assert.deepStrictEqual(events, [
      { type: 'error', message: 'HTTP 401: invalid x-api-key' },
    ]);
  });

  test('turns a network failure into an error event', async () => {
    const fetchFn = async () => {
      throw new TypeError('Failed to fetch');
    };
    const [event] = await collect(
      streamChat(openai, config, sampleRequest, { fetch: fetchFn })
    );
    assert.strictEqual(event.type, 'error');
    assert.match(
      (event as { message: string }).message,
      /Failed to fetch.*CORS/s
    );
  });

  test('asks for a key when the provider needs one', async () => {
    const events = await collect(
      streamChat(openai, { model: 'm', apiKey: '' }, sampleRequest, {
        fetch: async () => bodyOf(''),
      })
    );
    assert.deepStrictEqual(events, [
      {
        type: 'error',
        message: 'OpenAI needs an API key. Add one in settings.',
      },
    ]);
  });
});
