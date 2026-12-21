import { test, describe } from 'node:test';
import assert from 'node:assert';
import {
  IDENTITY,
  MAX_ZOOM,
  MIN_ZOOM,
  boundsOf,
  clampZoom,
  ease,
  fitCamera,
  lerpCamera,
  screenToWorld,
  visibleWorld,
  worldToScreen,
  zoomAt,
} from './camera.ts';

const near = (a: number, b: number) =>
  assert.ok(Math.abs(a - b) < 1e-6, `${a} is not ${b}`);

describe('camera', () => {
  test('identity maps world to screen unchanged', () => {
    assert.deepStrictEqual(worldToScreen(IDENTITY, [12, 34]), [12, 34]);
    assert.deepStrictEqual(screenToWorld(IDENTITY, [12, 34]), [12, 34]);
  });

  test('screen and world conversions are inverses', () => {
    const cam = { x: 100, y: -50, zoom: 2.5 };
    const [sx, sy] = worldToScreen(cam, [140, 10]);
    near(sx, 100);
    near(sy, 150);
    const [wx, wy] = screenToWorld(cam, [sx, sy]);
    near(wx, 140);
    near(wy, 10);
  });

  test('zoom is clamped to a usable range', () => {
    assert.strictEqual(clampZoom(1000), MAX_ZOOM);
    assert.strictEqual(clampZoom(0), MIN_ZOOM);
    assert.strictEqual(clampZoom(Number.NaN), 1);
  });

  test('zooming at a point keeps that point under the cursor', () => {
    const cam = { x: 30, y: 40, zoom: 1.5 };
    const cursor: [number, number] = [400, 300];
    const before = screenToWorld(cam, cursor);
    const next = zoomAt(cam, cursor, 2);
    near(next.zoom, 3);
    const after = screenToWorld(next, cursor);
    near(after[0], before[0]);
    near(after[1], before[1]);
  });

  test('visibleWorld is the world rect the viewport shows', () => {
    assert.deepStrictEqual(
      visibleWorld({ x: 100, y: 200, zoom: 2 }, { width: 800, height: 600 }),
      { x: 100, y: 200, width: 400, height: 300 }
    );
  });

  test('boundsOf encloses every rect', () => {
    assert.deepStrictEqual(
      boundsOf([
        { x: 10, y: 20, width: 100, height: 50 },
        { x: -40, y: 60, width: 20, height: 200 },
      ]),
      { x: -40, y: 20, width: 150, height: 240 }
    );
    assert.strictEqual(boundsOf([]), undefined);
  });

  test('fitCamera centres a rect in the area the chat leaves free', () => {
    const viewport = { width: 1200, height: 800 };
    const cam = fitCamera(
      { x: 2000, y: 1000, width: 400, height: 200 },
      viewport,
      { right: 400, padding: 0 }
    );
    // Free area is 800 x 800; the rect is wider than tall, so width decides.
    near(cam.zoom, 2);
    const [left, top] = worldToScreen(cam, [2000, 1000]);
    const [right, bottom] = worldToScreen(cam, [2400, 1200]);
    near(left, 0);
    near(right, 800);
    near((top + bottom) / 2, 400);
  });

  test('fitCamera respects a maximum zoom', () => {
    const cam = fitCamera(
      { x: 0, y: 0, width: 10, height: 10 },
      { width: 1000, height: 1000 },
      { maxZoom: 3 }
    );
    near(cam.zoom, 3);
  });

  test('lerpCamera interpolates zoom geometrically', () => {
    const a = { x: 0, y: 0, zoom: 1 };
    const b = { x: 100, y: 50, zoom: 4 };
    assert.deepStrictEqual(lerpCamera(a, b, 0), a);
    assert.deepStrictEqual(lerpCamera(a, b, 1), b);
    near(lerpCamera(a, b, 0.5).zoom, 2);
  });

  test('ease starts and ends still', () => {
    assert.strictEqual(ease(0), 0);
    assert.strictEqual(ease(1), 1);
    near(ease(0.5), 0.5);
    assert.ok(ease(0.1) < 0.1);
  });
});
