import { test, describe } from 'node:test';
import assert from 'node:assert';
import { abortableSleep, runTour, type TourDeps } from './tour.ts';

function recorder() {
  const log: string[] = [];
  const deps: TourDeps = {
    fly: async (camera, ms) => {
      log.push(`fly ${camera.x},${camera.y}@${camera.zoom} ${ms}ms`);
    },
    caption: (text) => {
      log.push(`caption ${text ?? '-'}`);
    },
    sleep: async (ms) => {
      log.push(`hold ${ms}ms`);
    },
  };
  return { log, deps };
}

const stops = [
  { camera: { x: 0, y: 0, zoom: 2 }, caption: 'One', flyMs: 500, holdMs: 1000 },
  { camera: { x: 100, y: 50, zoom: 3 }, flyMs: 600, holdMs: 2000 },
];

describe('runTour', () => {
  test('flies to each stop, captions it, holds, then returns to the finish', async () => {
    const { log, deps } = recorder();
    const result = await runTour(stops, deps, {
      finish: { x: 0, y: 0, zoom: 1 },
      signal: new AbortController().signal,
    });
    assert.strictEqual(result, 'done');
    assert.deepStrictEqual(log, [
      'caption -',
      'fly 0,0@2 500ms',
      'caption One',
      'hold 1000ms',
      'caption -',
      'fly 100,50@3 600ms',
      'caption -',
      'hold 2000ms',
      'caption -',
      'fly 0,0@1 600ms',
      'caption -',
    ]);
  });

  test('stops when aborted and clears the caption', async () => {
    const controller = new AbortController();
    const { log, deps } = recorder();
    deps.sleep = async () => {
      log.push('hold');
      controller.abort();
    };
    const result = await runTour(stops, deps, {
      loop: true,
      signal: controller.signal,
    });
    assert.strictEqual(result, 'stopped');
    assert.deepStrictEqual(log, [
      'caption -',
      'fly 0,0@2 500ms',
      'caption One',
      'hold',
      'caption -',
    ]);
  });

  test('loops until stopped', async () => {
    const controller = new AbortController();
    const { log, deps } = recorder();
    let flights = 0;
    deps.fly = async () => {
      if (++flights === 5) controller.abort();
    };
    await runTour(stops, deps, { loop: true, signal: controller.signal });
    assert.strictEqual(flights, 5);
    assert.ok(log.length > 0);
  });

  test('abortableSleep ends early on abort', async () => {
    const controller = new AbortController();
    const start = Date.now();
    const sleeping = abortableSleep(10_000, controller.signal);
    controller.abort();
    await sleeping;
    assert.ok(Date.now() - start < 1000);
  });
});
