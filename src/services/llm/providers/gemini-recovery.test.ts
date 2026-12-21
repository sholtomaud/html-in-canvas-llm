import { test, describe } from 'node:test';
import assert from 'node:assert';
import { gemini } from './gemini.ts';
import { collect, sse } from './test-helpers.ts';

const callChunk = () => ({
  candidates: [
    {
      content: {
        role: 'model',
        parts: [{ functionCall: { name: 'create_panel', args: {} } }],
      },
      finishReason: 'STOP',
    },
  ],
});

describe('gemini provider recovery', () => {
  // Ids are made up when Gemini sends none; the chat matches results to calls
  // by id across a whole message, so they must not repeat between requests.
  test('made-up call ids differ between replies', async () => {
    const ids = [];
    for (let i = 0; i < 2; i++) {
      const events = await collect(gemini.parse(sse(callChunk())));
      const call = events.find((e) => e.type === 'tool_call');
      assert.ok(call && call.type === 'tool_call');
      ids.push(call.id);
    }
    assert.notStrictEqual(ids[0], ids[1]);
  });

  test('a malformed function call is reported, not taken as the end', async () => {
    const events = await collect(
      gemini.parse(
        sse({
          candidates: [
            {
              finishReason: 'MALFORMED_FUNCTION_CALL',
              finishMessage: 'Malformed function call: create_panel(',
            },
          ],
        })
      )
    );
    const done = events.at(-1);
    assert.ok(done && done.type === 'done');
    assert.strictEqual(done.stopReason, 'malformed_call');
    assert.match(String(done.detail), /Malformed function call/);
  });
});
