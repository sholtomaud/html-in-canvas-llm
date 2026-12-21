// Shapes a panel can be clipped to. The canvas clips the drawn HTML to the
// path; the DOM fallback uses the same geometry as a CSS clip-path.
import type { Point } from './scene.ts';

export const CLIP_SHAPES = [
  'circle',
  'ellipse',
  'diamond',
  'hexagon',
  'triangle',
  'star',
] as const;
export type ClipShape = (typeof CLIP_SHAPES)[number];

export type ClipGeometry =
  | { kind: 'ellipse'; cx: number; cy: number; rx: number; ry: number }
  | { kind: 'polygon'; points: Point[] };

const round = (n: number) => Math.round(n * 100) / 100;

/** Geometry of `shape` inside a width x height box whose top-left is 0,0. */
export function clipGeometry(
  shape: ClipShape,
  width: number,
  height: number
): ClipGeometry {
  const cx = width / 2;
  const cy = height / 2;
  switch (shape) {
    case 'circle': {
      const r = Math.min(width, height) / 2;
      return { kind: 'ellipse', cx, cy, rx: r, ry: r };
    }
    case 'ellipse':
      return { kind: 'ellipse', cx, cy, rx: cx, ry: cy };
    case 'diamond':
      return {
        kind: 'polygon',
        points: [
          [cx, 0],
          [width, cy],
          [cx, height],
          [0, cy],
        ],
      };
    case 'hexagon': {
      const inset = width / 4;
      return {
        kind: 'polygon',
        points: [
          [inset, 0],
          [width - inset, 0],
          [width, cy],
          [width - inset, height],
          [inset, height],
          [0, cy],
        ],
      };
    }
    case 'triangle':
      return {
        kind: 'polygon',
        points: [
          [cx, 0],
          [width, height],
          [0, height],
        ],
      };
    case 'star': {
      const points: Point[] = [];
      for (let i = 0; i < 10; i++) {
        const angle = -Math.PI / 2 + (i * Math.PI) / 5;
        const k = i % 2 ? 0.45 : 1;
        points.push([
          round(cx + Math.cos(angle) * cx * k),
          round(cy + Math.sin(angle) * cy * k),
        ]);
      }
      return { kind: 'polygon', points };
    }
  }
}

/** The same shape as a CSS clip-path value. */
export function cssClipPath(
  shape: ClipShape,
  width: number,
  height: number
): string {
  const g = clipGeometry(shape, width, height);
  if (g.kind === 'ellipse')
    return `ellipse(${round(g.rx)}px ${round(g.ry)}px at ${round(g.cx)}px ${round(g.cy)}px)`;
  return `polygon(${g.points.map(([x, y]) => `${round(x)}px ${round(y)}px`).join(', ')})`;
}
