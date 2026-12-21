import { test, describe } from 'node:test';
import assert from 'node:assert';
import { SceneModel } from './scene.ts';
import { createSurfaceTools } from './surface-tools.ts';
import { ToolRegistry } from '../tools/registry.ts';

function setup() {
  const scene = new SceneModel();
  const tools = new ToolRegistry();
  createSurfaceTools(scene, {
    viewport: () => ({ width: 1000, height: 600 }),
    reserved: () => ({ top: 0, right: 200 }),
    renderMode: () => 'html-in-canvas',
    streams: { start: () => 's', stop: () => [], list: () => [] },
  }).forEach((t) => tools.register(t));
  return { scene, tools };
}

describe('surface tools: canvas features', () => {
  test('get_surface reports the camera and layer stacking', async () => {
    const { scene, tools } = setup();
    scene.setCamera({ x: 100, y: 50, zoom: 2 });
    await tools.call('draw', {
      layer: 'thread',
      z: 1.5,
      shapes: [{ type: 'line', x: 0, y: 0, x2: 9, y2: 9, blend: 'screen' }],
    });
    const surface = JSON.parse((await tools.call('get_surface', {})).content);
    assert.strictEqual(surface.camera.zoom, 2);
    assert.strictEqual(surface.camera.x, 100);
    assert.deepStrictEqual(surface.layers, [
      { name: 'thread', above: true, z: 1.5, shapes: 1 },
    ]);
  });

  test('panels accept blend, clip and shader effects', async () => {
    const { scene, tools } = setup();
    const result = await tools.call('create_panel', {
      id: 'p',
      kind: 'html',
      html: '<b>hi</b>',
      effects: {
        blend: 'screen',
        clip: 'hexagon',
        shader: 'crt',
        strength: 1.2,
      },
    });
    assert.strictEqual(result.isError, false, result.content);
    assert.deepStrictEqual(scene.get('p')!.effects, {
      blend: 'screen',
      clip: 'hexagon',
      shader: 'crt',
      strength: 1.2,
    });
  });

  test('unknown effects are rejected with the allowed values', async () => {
    const { tools } = setup();
    const result = await tools.call('create_panel', {
      kind: 'html',
      html: 'x',
      effects: { shader: 'sparkles' },
    });
    assert.strictEqual(result.isError, true);
    assert.match(result.content, /shader/);
  });

  test('the shader description lists every shader for the model', () => {
    const { tools } = setup();
    const spec = tools.specs().find((s) => s.name === 'create_panel')!;
    const effects = spec.inputSchema.properties!.effects;
    const shader = effects.properties!.shader;
    for (const name of ['ripple', 'crt', 'glitch', 'hologram'])
      assert.match(shader.description!, new RegExp(`${name}:`));
  });
});
