import { test, describe } from 'node:test';
import assert from 'node:assert';
import { chartGeometry, niceTicks } from './chart.ts';

describe('niceTicks', () => {
  test('picks round steps covering the range', () => {
    assert.deepStrictEqual(niceTicks(0, 97, 5), [0, 20, 40, 60, 80, 100]);
    assert.deepStrictEqual(niceTicks(0.1, 0.9, 4), [0, 0.2, 0.4, 0.6, 0.8, 1]);
  });

  test('handles a flat range', () => {
    assert.deepStrictEqual(niceTicks(5, 5, 4), [4, 4.5, 5, 5.5, 6]);
  });
});

describe('chartGeometry', () => {
  const box = { width: 200, height: 100 };
  const padding = { left: 0, right: 0, top: 0, bottom: 0 };

  test('maps points into the plot area with y pointing up', () => {
    const g = chartGeometry(
      {
        type: 'line',
        yMin: 0,
        yMax: 10,
        series: [
          {
            name: 'a',
            data: [
              [0, 0],
              [10, 10],
            ],
          },
        ],
      },
      box,
      padding
    );
    assert.deepStrictEqual(g.series[0].points, [
      [0, 100],
      [200, 0],
    ]);
    assert.strictEqual(g.yTicks[0].value, 0);
  });

  test('turns bare numbers into indexed points and gives series colours', () => {
    const g = chartGeometry(
      {
        type: 'bar',
        series: [
          { name: 'a', data: [1, 2, 3] },
          { name: 'b', data: [3, 2, 1] },
        ],
      },
      box,
      padding
    );
    assert.strictEqual(g.series[0].points.length, 3);
    assert.notStrictEqual(g.series[0].color, g.series[1].color);
    assert.ok(g.barWidth > 0);
  });

  test('an empty chart has no points and does not divide by zero', () => {
    const g = chartGeometry({ type: 'line', series: [] }, box, padding);
    assert.deepStrictEqual(g.series, []);
    assert.ok(g.yTicks.every((t) => Number.isFinite(t.y)));
  });
});
