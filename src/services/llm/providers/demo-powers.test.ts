import { test, describe } from 'node:test';
import assert from 'node:assert';
import { demo, powersCalls, showcaseCalls } from './demo.ts';
import { collect, textOf } from './test-helpers.ts';
import { SceneModel } from '../../surface/scene.ts';
import { createSurfaceTools } from '../../surface/surface-tools.ts';
import { createCanvasTools } from '../../surface/canvas-tools.ts';
import { ToolRegistry } from '../../tools/registry.ts';

const ask = (text: string) => ({
  system: '',
  tools: [],
  messages: [
    { role: 'user' as const, parts: [{ type: 'text' as const, text }] },
  ],
});

describe('demo provider: canvas powers', () => {
  test('asking for the canvas powers plays the powers script', async () => {
    const events = await collect(
      demo.stream!(
        { model: 'showcase', apiKey: '' },
        ask('Show me the canvas powers.')
      )
    );
    const names = events.flatMap((e) =>
      e.type === 'tool_call' ? [e.name] : []
    );
    assert.deepStrictEqual(
      names,
      powersCalls.map((c) => c.name)
    );
    assert.notDeepStrictEqual(
      names,
      showcaseCalls.map((c) => c.name)
    );
  });

  test('the closing reply mentions the tour', async () => {
    const request = ask('Show me the canvas powers.');
    request.messages.push(
      { role: 'assistant', parts: [] } as never,
      {
        role: 'user',
        parts: [{ type: 'tool_result', id: 'x', name: 'y', content: 'ok' }],
      } as never
    );
    const events = await collect(
      demo.stream!({ model: 'showcase', apiKey: '' }, request)
    );
    assert.match(textOf(events), /tour/);
  });

  test('every powers call is valid against the real tools', async () => {
    const scene = new SceneModel();
    const registry = new ToolRegistry();
    const viewport = () => ({ width: 1280, height: 800 });
    const reserved = () => ({ top: 0, right: 400 });
    createSurfaceTools(scene, {
      viewport,
      reserved,
      renderMode: () => 'html-in-canvas',
      streams: { start: () => 's', stop: () => [], list: () => [] },
    }).forEach((t) => registry.register(t));
    createCanvasTools(scene, {
      viewport,
      reserved,
      sleep: async () => {},
      snapshot: async () => ({
        image: { mediaType: 'image/jpeg', data: 'QUJD' },
        width: 800,
        height: 500,
        fidelity: 'pixels',
      }),
    }).forEach((t) => registry.register(t));
    for (const call of powersCalls) {
      const result = await registry.call(call.name, call.args);
      assert.strictEqual(
        result.isError,
        false,
        `${call.name}: ${result.content}`
      );
    }
    const layer = scene.snapshot().layers.find((l) => l.name === 'thread')!;
    const z = (id: string) => scene.get(id)!.z;
    assert.ok(layer.z! > z('terminal') && layer.z! < z('powers'));
  });
});
