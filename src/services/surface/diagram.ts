import type { DiagramEdge, DiagramNode, DiagramSpec } from './scene.ts';

export interface PlacedNode extends DiagramNode {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PlacedEdge extends DiagramEdge {
  points: [number, number][];
}

/**
 * A small layered ("Sugiyama-style") layout: ranks by longest path from the
 * roots, one barycentre pass to reduce crossings, then even spacing to fill
 * the box. Good enough for the flowcharts and architecture sketches a model
 * draws; not a general graph layout engine.
 */
export function layoutDiagram(
  spec: DiagramSpec,
  box: { width: number; height: number }
): { nodes: PlacedNode[]; edges: PlacedEdge[] } {
  const ids = spec.nodes.map((n) => n.id);
  const known = new Set(ids);
  const edges = spec.edges.filter((e) => known.has(e.from) && known.has(e.to));

  // Drop back edges (found by DFS) so ranking terminates on cycles.
  const out = new Map(ids.map((id) => [id, [] as string[]]));
  for (const e of edges) if (e.from !== e.to) out.get(e.from)!.push(e.to);
  const state = new Map<string, 1 | 2>();
  const forward = new Map(ids.map((id) => [id, [] as string[]]));
  const visit = (id: string) => {
    state.set(id, 1);
    for (const next of out.get(id)!) {
      if (state.get(next) === 1) continue; // back edge
      forward.get(id)!.push(next);
      if (!state.has(next)) visit(next);
    }
    state.set(id, 2);
  };
  ids.forEach((id) => state.has(id) || visit(id));

  const rank = new Map(ids.map((id) => [id, 0]));
  // Longest path: relax in topological order (reverse DFS finish order).
  const order: string[] = [];
  const seen = new Set<string>();
  const finish = (id: string) => {
    seen.add(id);
    forward.get(id)!.forEach((n) => seen.has(n) || finish(n));
    order.unshift(id);
  };
  ids.forEach((id) => seen.has(id) || finish(id));
  for (const id of order) {
    for (const next of forward.get(id)!)
      rank.set(next, Math.max(rank.get(next)!, rank.get(id)! + 1));
  }

  const layers: string[][] = [];
  for (const id of ids) (layers[rank.get(id)!] ??= []).push(id);
  const position = new Map<string, number>();
  layers.forEach((layer) => layer.forEach((id, i) => position.set(id, i)));
  for (let r = 1; r < layers.length; r++) {
    const parents = (id: string) =>
      edges
        .filter((e) => e.to === id && rank.get(e.from)! < r)
        .map((e) => position.get(e.from)!);
    const score = (id: string) => {
      const p = parents(id);
      return p.length
        ? p.reduce((a, b) => a + b, 0) / p.length
        : position.get(id)!;
    };
    layers[r].sort((a, b) => score(a) - score(b));
    layers[r].forEach((id, i) => position.set(id, i));
  }

  const lr = spec.direction === 'LR';
  const along = lr ? box.width : box.height;
  const across = lr ? box.height : box.width;
  const ranks = Math.max(1, layers.length);
  const widest = Math.max(1, ...layers.map((l) => l.length));
  const nodeAlong = Math.min(lr ? 160 : 56, (along / ranks) * 0.6);
  const nodeAcross = Math.min(lr ? 56 : 160, (across / widest) * 0.8);
  const width = lr ? nodeAlong : nodeAcross;
  const height = lr ? nodeAcross : nodeAlong;

  const byId = new Map(spec.nodes.map((n) => [n.id, n]));
  const nodes: PlacedNode[] = [];
  layers.forEach((layer, r) => {
    layer.forEach((id, i) => {
      const a = ((r + 0.5) / ranks) * along;
      const c = ((i + 0.5) / layer.length) * across;
      nodes.push({
        ...byId.get(id)!,
        x: lr ? a : c,
        y: lr ? c : a,
        width,
        height,
      });
    });
  });
  const placed = new Map(nodes.map((n) => [n.id, n]));

  return {
    nodes: ids.map((id) => placed.get(id)!),
    edges: edges.map((e) => {
      const a = placed.get(e.from)!;
      const b = placed.get(e.to)!;
      if (a === b) {
        const top = a.y - a.height / 2;
        return {
          ...e,
          points: [
            [a.x + a.width / 4, top],
            [a.x + a.width / 4, top - 18],
            [a.x - a.width / 4, top - 18],
            [a.x - a.width / 4, top],
          ],
        };
      }
      return {
        ...e,
        points: [
          [a.x, a.y],
          [b.x, b.y],
        ],
      };
    }),
  };
}
