import { test, describe } from 'node:test';
import assert from 'node:assert';
import { CLIP_SHAPES, clipGeometry, cssClipPath } from './clip.ts';

describe('clip shapes', () => {
  test('circle is the largest circle centred in the box', () => {
    assert.deepStrictEqual(clipGeometry('circle', 200, 100), {
      kind: 'ellipse',
      cx: 100,
      cy: 50,
      rx: 50,
      ry: 50,
    });
  });

  test('ellipse fills the box', () => {
    assert.deepStrictEqual(clipGeometry('ellipse', 200, 100), {
      kind: 'ellipse',
      cx: 100,
      cy: 50,
      rx: 100,
      ry: 50,
    });
  });

  test('every polygon stays inside the box', () => {
    for (const shape of CLIP_SHAPES) {
      const g = clipGeometry(shape, 300, 200);
      if (g.kind !== 'polygon') continue;
      assert.ok(g.points.length >= 3, shape);
      for (const [x, y] of g.points) {
        assert.ok(x >= -1e-9 && x <= 300 + 1e-9, `${shape} x ${x}`);
        assert.ok(y >= -1e-9 && y <= 200 + 1e-9, `${shape} y ${y}`);
      }
    }
  });

  test('a star alternates outer and inner points', () => {
    const g = clipGeometry('star', 100, 100);
    assert.strictEqual(g.kind, 'polygon');
    if (g.kind === 'polygon') assert.strictEqual(g.points.length, 10);
  });

  test('the CSS form matches the canvas geometry', () => {
    assert.strictEqual(
      cssClipPath('circle', 200, 100),
      'ellipse(50px 50px at 100px 50px)'
    );
    assert.strictEqual(
      cssClipPath('diamond', 100, 50),
      'polygon(50px 0px, 100px 25px, 50px 50px, 0px 25px)'
    );
  });
});
