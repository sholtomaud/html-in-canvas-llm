import { test, describe } from 'node:test';
import assert from 'node:assert';
import { demo, showcaseCalls } from './demo.ts';
import { collect, textOf } from './test-helpers.ts';
import { providers, getProvider } from './index.ts';
import { SceneModel } from '../../surface/scene.ts';
import { createSurfaceTools } from '../../surface/surface-tools.ts';
import { ToolRegistry } from '../../tools/registry.ts';

describe('demo provider', () => {
  test('first reply calls tools, the reply after the results ends the turn', async () => {
    const first = await collect(
      demo.stream!(
        { model: 'showcase', apiKey: '' },
        {
          system: '',
          tools: [],
          messages: [{ role: 'user', parts: [{ type: 'text', text: 'hi' }] }],
        }
      )
    );
    assert.strictEqual(
      first.filter((e) => e.type === 'tool_call').length,
      showcaseCalls.length
    );
    assert.deepStrictEqual(first.at(-1), {
      type: 'done',
      stopReason: 'tool_use',
    });

    const second = await collect(
      demo.stream!(
        { model: 'showcase', apiKey: '' },
        {
          system: '',
          tools: [],
          messages: [
            {
              role: 'user',
              parts: [
                { type: 'tool_result', id: 'x', name: 'y', content: 'ok' },
              ],
            },
          ],
        }
      )
    );
    assert.match(textOf(second), /offline demo/);
  });

  test('every showcase call is valid against the real tools', async () => {
    const registry = new ToolRegistry();
    const host = {
      viewport: () => ({ width: 1280, height: 800 }),
      reserved: () => ({ top: 0, right: 400 }),
      renderMode: () => 'test',
      streams: { start: () => 's', stop: () => [], list: () => [] },
    };
    createSurfaceTools(new SceneModel(), host).forEach((t) =>
      registry.register(t)
    );
    for (const call of showcaseCalls) {
      const result = await registry.call(call.name, call.args);
      assert.strictEqual(
        result.isError,
        false,
        `${call.name}: ${result.content}`
      );
    }
  });

  test('providers have unique ids and unknown ids fall back to the demo', () => {
    assert.strictEqual(
      new Set(providers.map((p) => p.id)).size,
      providers.length
    );
    assert.strictEqual(getProvider('nope'), demo);
  });
});
