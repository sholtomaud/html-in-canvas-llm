import { test, describe } from 'node:test';
import assert from 'node:assert';
import { makeGenerator, pickPath, seededRandom } from './streams.ts';

describe('stream generators', () => {
  test('seeded random is repeatable', () => {
    const a = seededRandom(1);
    const b = seededRandom(1);
    assert.deepStrictEqual([a(), a(), a()], [b(), b(), b()]);
  });

  test('sine follows amplitude, period and offset', () => {
    const next = makeGenerator({
      kind: 'sine',
      amplitude: 2,
      period: 4,
      offset: 10,
    });
    const values = [next(), next(), next(), next()].map(
      (v) => Math.round(v * 1000) / 1000
    );
    assert.deepStrictEqual(values, [10, 12, 10, 8]);
  });

  test('random walk stays within its bounds', () => {
    const next = makeGenerator(
      { kind: 'random-walk', start: 50, step: 30, min: 0, max: 100 },
      seededRandom(7)
    );
    for (let i = 0; i < 200; i++) {
      const v = next();
      assert.ok(v >= 0 && v <= 100);
    }
  });

  test('noise is centred on its mean', () => {
    const next = makeGenerator(
      { kind: 'noise', mean: 5, spread: 1 },
      seededRandom(3)
    );
    const values = Array.from({ length: 500 }, next);
    const mean = values.reduce((a, b) => a + b, 0) / values.length;
    assert.ok(Math.abs(mean - 5) < 0.1);
  });
});

describe('pickPath', () => {
  test('reads dotted and indexed paths', () => {
    const data = { bitcoin: { usd: 42 }, list: [{ v: 1 }, { v: 2 }] };
    assert.strictEqual(pickPath(data, 'bitcoin.usd'), 42);
    assert.strictEqual(pickPath(data, 'list[1].v'), 2);
    assert.strictEqual(pickPath(data, 'nope.x'), undefined);
  });
});
