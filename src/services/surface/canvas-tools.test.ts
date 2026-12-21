import { test, describe } from 'node:test';
import assert from 'node:assert';
import { SceneModel } from './scene.ts';
import { createCanvasTools, type CanvasHost } from './canvas-tools.ts';
import { ToolRegistry } from '../tools/registry.ts';
import type { Camera } from './camera.ts';

function setup(extra: Partial<CanvasHost> = {}) {
  const scene = new SceneModel();
  const tools = new ToolRegistry();
  const flights: { camera: Camera; ms: number }[] = [];
  const captions: (string | undefined)[] = [];
  const host: CanvasHost = {
    viewport: () => ({ width: 1200, height: 800 }),
    reserved: () => ({ top: 0, right: 400 }),
    fly: async (camera, ms) => {
      flights.push({ camera, ms });
      scene.setCamera(camera);
    },
    caption: (text) => captions.push(text),
    sleep: async () => {},
    ...extra,
  };
  createCanvasTools(scene, host).forEach((t) => tools.register(t));
  scene.upsertPanel({
    id: 'a',
    kind: 'markdown',
    markdown: 'A',
    x: 0,
    y: 0,
    w: 400,
    h: 200,
  });
  scene.upsertPanel({
    id: 'b',
    kind: 'markdown',
    markdown: 'B',
    x: 2000,
    y: 1000,
    w: 400,
    h: 400,
  });
  return { scene, tools, flights, captions };
}

const json = (result: { content: string }) => JSON.parse(result.content);

describe('canvas tools', () => {
  test('set_camera frames a panel in the area the chat leaves free', async () => {
    const { scene, tools, flights } = setup();
    const result = await tools.call('set_camera', {
      panel_id: 'b',
      padding: 0,
    });
    assert.strictEqual(result.isError, false);
    // Free area is 800 x 800 and the panel 400 x 400: zoom 2.
    assert.deepStrictEqual(scene.camera, { x: 2000, y: 1000, zoom: 2 });
    assert.deepStrictEqual(json(result).visible_world, {
      x: 2000,
      y: 1000,
      w: 600,
      h: 400,
    });
    assert.strictEqual(flights[0].ms, 800);
  });

  test('fit all never zooms in past 1', async () => {
    const { scene, tools } = setup();
    await tools.call('set_camera', { fit: 'all', duration_ms: 0 });
    const camera = scene.camera;
    assert.ok(camera.zoom < 1);
  });

  test('explicit coordinates keep what is not given', async () => {
    const { scene, tools } = setup();
    await tools.call('set_camera', { zoom: 3, duration_ms: 0 });
    assert.deepStrictEqual(scene.camera, { x: 0, y: 0, zoom: 3 });
    await tools.call('set_camera', { x: 50, duration_ms: 0 });
    assert.deepStrictEqual(scene.camera, { x: 50, y: 0, zoom: 3 });
    await tools.call('set_camera', { fit: 'reset' });
    assert.deepStrictEqual(scene.camera, { x: 0, y: 0, zoom: 1 });
  });

  test('an unknown panel is an error the model can read', async () => {
    const { tools } = setup();
    const result = await tools.call('set_camera', { panel_id: 'zzz' });
    assert.strictEqual(result.isError, true);
    assert.match(result.content, /No panel "zzz"\. Panels: a, b/);
  });

  test('play_tour visits each stop with its caption and ends on the overview', async () => {
    const { tools, flights, captions } = setup();
    const result = await tools.call('play_tour', {
      stops: [{ panel_id: 'a', caption: 'First' }, { panel_id: 'b' }],
    });
    assert.strictEqual(result.isError, false);
    assert.deepStrictEqual(json(result), {
      playing: true,
      stops: 2,
      seconds: 11,
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.strictEqual(flights.length, 3);
    assert.ok(flights[2].camera.zoom < 1, 'ends zoomed out');
    assert.ok(captions.includes('First'));
    assert.strictEqual(captions.at(-1), undefined);
  });

  test('play_tour rejects a stop it cannot resolve before starting', async () => {
    const { tools, flights } = setup();
    const result = await tools.call('play_tour', {
      stops: [{ panel_id: 'a' }, { panel_id: 'nope' }],
    });
    assert.strictEqual(result.isError, true);
    assert.strictEqual(flights.length, 0);
  });

  test('a person moving the camera stops the tour', async () => {
    let release!: () => void;
    const { scene, tools, flights } = setup({
      sleep: (_ms, signal) =>
        new Promise((resolve) => {
          release = () => resolve();
          signal.addEventListener('abort', () => resolve());
        }),
    });
    await tools.call('play_tour', {
      stops: [{ panel_id: 'a' }, { panel_id: 'b' }],
    });
    await new Promise((resolve) => setTimeout(resolve, 5));
    assert.strictEqual(flights.length, 1);
    scene.setCamera({ x: 5, y: 5, zoom: 1 }, 'user');
    release();
    await new Promise((resolve) => setTimeout(resolve, 5));
    assert.strictEqual(flights.length, 1);
    assert.strictEqual(
      (await tools.call('stop_tour', {})).content,
      'No tour was running'
    );
  });

  test('snapshot_surface returns the image with a description', async () => {
    const { tools } = setup({
      snapshot: async () => ({
        image: { mediaType: 'image/jpeg', data: 'QUJD' },
        width: 1280,
        height: 853,
        fidelity: 'wireframe',
      }),
    });
    const result = await tools.call('snapshot_surface', {});
    assert.strictEqual(result.isError, false);
    assert.deepStrictEqual(result.images, [
      { mediaType: 'image/jpeg', data: 'QUJD' },
    ]);
    assert.match(result.content, /1280x853/);
    assert.match(result.content, /reconstruction/);
    assert.match(result.content, /chat covers 400px/);
  });

  test('snapshot_surface explains when snapshots are unavailable', async () => {
    const { tools } = setup();
    const result = await tools.call('snapshot_surface', {});
    assert.strictEqual(result.isError, true);
    assert.match(result.content, /not available/);
  });
});
