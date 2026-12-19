import { test, describe } from 'node:test';
import assert from 'node:assert';
import { layoutDiagram } from './diagram.ts';

describe('layoutDiagram', () => {
  const box = { width: 600, height: 400 };

  test('puts each node one rank below its parents, top to bottom', () => {
    const layout = layoutDiagram(
      {
        nodes: [{ id: 'a' }, { id: 'b' }, { id: 'c' }],
        edges: [
          { from: 'a', to: 'b' },
          { from: 'b', to: 'c' },
          { from: 'a', to: 'c' },
        ],
      },
      box
    );
    const y = (id: string) => layout.nodes.find((n) => n.id === id)!.y;
    assert.ok(y('a') < y('b') && y('b') < y('c'));
    assert.strictEqual(layout.edges.length, 3);
  });

  test('left to right lays ranks along x', () => {
    const layout = layoutDiagram(
      {
        direction: 'LR',
        nodes: [{ id: 'a' }, { id: 'b' }],
        edges: [{ from: 'a', to: 'b' }],
      },
      box
    );
    const [a, b] = layout.nodes;
    assert.ok(a.x < b.x);
    assert.strictEqual(a.y, b.y);
  });

  test('survives cycles, self-loops and edges to unknown nodes', () => {
    const layout = layoutDiagram(
      {
        nodes: [{ id: 'a' }, { id: 'b' }],
        edges: [
          { from: 'a', to: 'b' },
          { from: 'b', to: 'a' },
          { from: 'a', to: 'a' },
          { from: 'a', to: 'zzz' },
        ],
      },
      box
    );
    assert.strictEqual(layout.nodes.length, 2);
    assert.strictEqual(layout.edges.length, 3);
    assert.ok(
      layout.nodes.every((n) => Number.isFinite(n.x) && Number.isFinite(n.y))
    );
  });

  test('nodes stay inside the box', () => {
    const nodes = Array.from({ length: 12 }, (_, i) => ({ id: `n${i}` }));
    const layout = layoutDiagram(
      { nodes, edges: nodes.slice(1).map((n) => ({ from: 'n0', to: n.id })) },
      box
    );
    for (const n of layout.nodes) {
      assert.ok(
        n.x - n.width / 2 >= 0 && n.x + n.width / 2 <= box.width,
        `${n.id} x`
      );
      assert.ok(
        n.y - n.height / 2 >= 0 && n.y + n.height / 2 <= box.height,
        `${n.id} y`
      );
    }
  });
});
