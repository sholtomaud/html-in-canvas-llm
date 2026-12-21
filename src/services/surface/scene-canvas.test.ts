import { test, describe } from 'node:test';
import assert from 'node:assert';
import { SceneModel, type SceneChange } from './scene.ts';

describe('SceneModel camera and stacking', () => {
  test('the camera starts at the identity and is clamped', () => {
    const scene = new SceneModel();
    assert.deepStrictEqual(scene.camera, { x: 0, y: 0, zoom: 1 });
    scene.setCamera({ x: 10, y: Number.NaN, zoom: 1000 });
    assert.deepStrictEqual(scene.camera, { x: 10, y: 0, zoom: 8 });
  });

  test('camera changes say who made them', () => {
    const scene = new SceneModel();
    const seen: SceneChange[] = [];
    scene.addEventListener('change', (e) =>
      seen.push((e as CustomEvent<SceneChange>).detail)
    );
    scene.setCamera({ x: 1, y: 2, zoom: 2 }, 'user');
    scene.setCamera({ x: 0, y: 0, zoom: 1 });
    assert.deepStrictEqual(seen, [
      { kind: 'camera', source: 'user' },
      { kind: 'camera', source: 'model' },
    ]);
  });

  test('clearing the surface resets the camera', () => {
    const scene = new SceneModel();
    scene.setCamera({ x: 500, y: 500, zoom: 3 });
    scene.clear();
    assert.deepStrictEqual(scene.camera, { x: 0, y: 0, zoom: 1 });
  });

  test('the camera is a copy', () => {
    const scene = new SceneModel();
    const camera = scene.camera;
    camera.zoom = 4;
    assert.strictEqual(scene.camera.zoom, 1);
  });

  test('a layer keeps its z between replacements', () => {
    const scene = new SceneModel();
    const line = { type: 'line' as const, x: 0, y: 0, x2: 10, y2: 10 };
    scene.setLayer('thread', [line], { z: 1.5 });
    scene.setLayer('thread', [line, line]);
    assert.strictEqual(scene.snapshot().layers[0].z, 1.5);
    scene.setLayer('plain', [line]);
    assert.strictEqual('z' in scene.snapshot().layers[1], false);
  });

  test('new effects merge like the old ones', () => {
    const scene = new SceneModel();
    scene.upsertPanel({
      id: 'p',
      kind: 'html',
      html: '',
      x: 0,
      y: 0,
      w: 1,
      h: 1,
      effects: { shader: 'crt', blend: 'screen' },
    });
    scene.patchPanel('p', { effects: { clip: 'circle' } });
    assert.deepStrictEqual(scene.get('p')!.effects, {
      shader: 'crt',
      blend: 'screen',
      clip: 'circle',
    });
  });
});
