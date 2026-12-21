import { test, describe } from 'node:test';
import assert from 'node:assert';
import { layoutWarnings } from './layout.ts';

const viewport = { width: 1000, height: 600 };
const reserved = { top: 0, right: 200 };
const rect = (x: number, y: number, width: number, height: number) => ({
  x,
  y,
  width,
  height,
});

describe('layout warnings on an infinite canvas', () => {
  test('a panel wholly beyond the first screen is not an edge problem', () => {
    for (const r of [
      rect(1900, 1100, 500, 300),
      rect(-800, 0, 400, 200),
      rect(0, 2000, 400, 200),
    ])
      assert.deepStrictEqual(
        layoutWarnings('far', { far: r }, viewport, reserved),
        []
      );
  });

  test('a panel straddling the edge is still reported', () => {
    const warnings = layoutWarnings(
      'a',
      { a: rect(900, 100, 400, 200) },
      viewport,
      reserved
    );
    assert.strictEqual(warnings.length, 1);
  });

  test('far panels still report overlaps with each other', () => {
    const warnings = layoutWarnings(
      'a',
      { a: rect(2000, 0, 400, 200), b: rect(2100, 50, 400, 200) },
      viewport,
      reserved
    );
    assert.match(warnings[0], /overlaps panel "b"/);
  });
});
