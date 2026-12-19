import { test, describe } from 'node:test';
import assert from 'node:assert';
import { arrange, resolveLength, resolveRect } from './layout.ts';

const viewport = { width: 1000, height: 500 };

describe('layout', () => {
  test('resolves pixels, percentages and numeric strings', () => {
    assert.strictEqual(resolveLength(120, 1000), 120);
    assert.strictEqual(resolveLength('25%', 1000), 250);
    assert.strictEqual(resolveLength('40', 1000), 40);
    assert.strictEqual(resolveLength('nonsense', 1000), 0);
  });

  test('resolves a panel rect against the viewport', () => {
    assert.deepStrictEqual(
      resolveRect({ x: '10%', y: 20, w: '50%', h: '50%' }, viewport),
      {
        x: 100,
        y: 20,
        width: 500,
        height: 250,
      }
    );
  });

  test('a grid fills the viewport with equal cells', () => {
    const rects = arrange(['a', 'b', 'c', 'd'], 'grid', viewport, {
      gap: 10,
      top: 0,
    });
    assert.deepStrictEqual(rects.a, { x: 10, y: 10, w: 485, h: 235 });
    assert.deepStrictEqual(rects.d, { x: 505, y: 255, w: 485, h: 235 });
  });

  test('columns and rows split one way', () => {
    const cols = arrange(['a', 'b'], 'columns', viewport, { gap: 0, top: 0 });
    assert.deepStrictEqual(cols.b, { x: 500, y: 0, w: 500, h: 500 });
    const rows = arrange(['a', 'b'], 'rows', viewport, { gap: 0, top: 0 });
    assert.deepStrictEqual(rows.b, { x: 0, y: 250, w: 1000, h: 250 });
  });

  test('focus gives the first panel most of the space', () => {
    const rects = arrange(['main', 's1', 's2'], 'focus', viewport, {
      gap: 0,
      top: 0,
    });
    assert.deepStrictEqual(rects.main, { x: 0, y: 0, w: 700, h: 500 });
    assert.deepStrictEqual(rects.s2, { x: 700, y: 250, w: 300, h: 250 });
  });

  test('leaves room at the top and right when asked', () => {
    const rects = arrange(['a'], 'grid', viewport, {
      gap: 0,
      top: 50,
      right: 200,
    });
    assert.deepStrictEqual(rects.a, { x: 0, y: 50, w: 800, h: 450 });
  });
});
