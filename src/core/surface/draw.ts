// Canvas drawing for the native parts of the surface: background, vector
// layers, charts and diagrams. Geometry comes from the pure services.
import { chartGeometry } from '../../services/surface/chart.ts';
import { layoutDiagram } from '../../services/surface/diagram.ts';
import type { Camera } from '../../services/surface/camera.ts';
import type {
  Background,
  BlendMode,
  ChartSpec,
  DiagramSpec,
  Shape,
} from '../../services/surface/scene.ts';

/** Canvas composite operation for a CSS blend mode ('normal' draws over). */
export function compositeFor(
  blend: BlendMode | undefined
): GlobalCompositeOperation {
  return !blend || blend === 'normal' ? 'source-over' : blend;
}

const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

/**
 * Fills the viewport (screen coordinates) and draws the grid in world
 * coordinates, so it pans and zooms with the panels.
 */
export function drawBackground(
  ctx: CanvasRenderingContext2D,
  bg: Background,
  width: number,
  height: number,
  camera: Camera = { x: 0, y: 0, zoom: 1 }
): void {
  if (bg.gradient && bg.gradient.length >= 2) {
    const gradient = ctx.createLinearGradient(0, 0, width, height);
    bg.gradient.forEach((color, i) =>
      gradient.addColorStop(i / (bg.gradient!.length - 1), color)
    );
    ctx.fillStyle = gradient;
  } else {
    ctx.fillStyle = bg.color ?? '#0b1020';
  }
  ctx.fillRect(0, 0, width, height);
  // Grid lines in screen pixels; skip when they would be too dense to see.
  const step = (bg.grid ?? 0) * camera.zoom;
  if (bg.grid && bg.grid > 2 && step >= 4) {
    ctx.strokeStyle = bg.gridColor ?? 'rgba(148,163,184,0.08)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    const first = (origin: number) =>
      (Math.ceil(origin / bg.grid!) * bg.grid! - origin) * camera.zoom;
    for (let x = first(camera.x); x < width; x += step) {
      if (x <= 0) continue;
      ctx.moveTo(Math.round(x) + 0.5, 0);
      ctx.lineTo(Math.round(x) + 0.5, height);
    }
    for (let y = first(camera.y); y < height; y += step) {
      if (y <= 0) continue;
      ctx.moveTo(0, Math.round(y) + 0.5);
      ctx.lineTo(width, Math.round(y) + 0.5);
    }
    ctx.stroke();
  }
}

function arrowHead(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  size: number
) {
  const angle = Math.atan2(y2 - y1, x2 - x1);
  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(
    x2 - size * Math.cos(angle - 0.45),
    y2 - size * Math.sin(angle - 0.45)
  );
  ctx.lineTo(
    x2 - size * Math.cos(angle + 0.45),
    y2 - size * Math.sin(angle + 0.45)
  );
  ctx.closePath();
  ctx.fill();
}

export function drawShapes(
  ctx: CanvasRenderingContext2D,
  shapes: Shape[]
): void {
  for (const s of shapes) {
    ctx.save();
    ctx.lineWidth = s.width ?? 2;
    ctx.strokeStyle = s.stroke ?? '#e2e8f0';
    ctx.fillStyle = s.fill ?? s.stroke ?? '#e2e8f0';
    ctx.setLineDash(s.dash ?? []);
    if (s.blend) ctx.globalCompositeOperation = compositeFor(s.blend);
    const x = s.x ?? 0;
    const y = s.y ?? 0;
    switch (s.type) {
      case 'rect':
        ctx.beginPath();
        ctx.roundRect(x, y, s.w ?? 0, s.h ?? 0, s.r ?? 0);
        if (s.fill) ctx.fill();
        if (s.stroke || !s.fill) ctx.stroke();
        break;
      case 'circle':
        ctx.beginPath();
        ctx.arc(x, y, s.r ?? 10, 0, Math.PI * 2);
        if (s.fill) ctx.fill();
        if (s.stroke || !s.fill) ctx.stroke();
        break;
      case 'line':
      case 'arrow':
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(s.x2 ?? x, s.y2 ?? y);
        ctx.stroke();
        if (s.type === 'arrow') {
          ctx.fillStyle = s.stroke ?? s.fill ?? '#e2e8f0';
          arrowHead(ctx, x, y, s.x2 ?? x, s.y2 ?? y, 8 + (s.width ?? 2) * 2);
        }
        break;
      case 'polyline':
        if (s.points?.length) {
          ctx.beginPath();
          s.points.forEach(([px, py], i) =>
            i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)
          );
          ctx.stroke();
        }
        break;
      case 'text':
        ctx.font = `${s.size ?? 16}px ${FONT}`;
        ctx.textAlign = s.align ?? 'left';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = s.fill ?? '#e2e8f0';
        ctx.fillText(s.text ?? '', x, y);
        break;
    }
    ctx.restore();
  }
}

const formatTick = (v: number) =>
  Math.abs(v) >= 1000 ? v.toLocaleString() : String(Number(v.toPrecision(4)));

export function drawChart(
  ctx: CanvasRenderingContext2D,
  spec: ChartSpec,
  width: number,
  height: number,
  ink: string
): void {
  const g = chartGeometry(
    spec,
    { width, height },
    {
      left: spec.yLabel ? 60 : 48,
      right: 16,
      top: spec.series.length > 1 ? 28 : 12,
      bottom: spec.xLabel ? 44 : 28,
    }
  );
  ctx.save();
  ctx.font = `12px ${FONT}`;
  ctx.fillStyle = ink;
  ctx.strokeStyle = ink;
  ctx.globalAlpha = 0.15;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (const t of g.yTicks) {
    ctx.moveTo(g.plot.x, Math.round(t.y) + 0.5);
    ctx.lineTo(g.plot.x + g.plot.width, Math.round(t.y) + 0.5);
  }
  ctx.stroke();
  ctx.globalAlpha = 0.7;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (const t of g.yTicks)
    ctx.fillText(formatTick(t.value), g.plot.x - 8, t.y);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  for (const t of g.xTicks)
    ctx.fillText(formatTick(t.value), t.x, g.plot.y + g.plot.height + 6);
  if (spec.xLabel)
    ctx.fillText(spec.xLabel, g.plot.x + g.plot.width / 2, height - 18);
  if (spec.yLabel) {
    ctx.save();
    ctx.translate(14, g.plot.y + g.plot.height / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText(spec.yLabel, 0, -6);
    ctx.restore();
  }
  ctx.globalAlpha = 1;

  ctx.save();
  ctx.beginPath();
  ctx.rect(g.plot.x, g.plot.y - 4, g.plot.width, g.plot.height + 8);
  ctx.clip();
  g.series.forEach((s, si) => {
    ctx.strokeStyle = s.color;
    ctx.fillStyle = s.color;
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    if (spec.type === 'bar') {
      const offset = (si - (g.series.length - 1) / 2) * g.barWidth;
      for (const [x, y] of s.points) {
        const top = Math.min(y, g.baseline);
        ctx.fillRect(
          x + offset - g.barWidth / 2 + 1,
          top,
          Math.max(1, g.barWidth - 2),
          Math.abs(g.baseline - y)
        );
      }
    } else if (spec.type === 'scatter') {
      for (const [x, y] of s.points) {
        ctx.beginPath();
        ctx.arc(x, y, 3.5, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (s.points.length) {
      ctx.beginPath();
      s.points.forEach(([x, y], i) =>
        i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)
      );
      ctx.stroke();
      if (spec.type === 'area') {
        ctx.lineTo(s.points[s.points.length - 1][0], g.baseline);
        ctx.lineTo(s.points[0][0], g.baseline);
        ctx.closePath();
        ctx.globalAlpha = 0.18;
        ctx.fill();
        ctx.globalAlpha = 1;
      }
    }
  });
  ctx.restore();

  if (g.series.length > 1) {
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    let x = g.plot.x;
    for (const s of g.series) {
      ctx.fillStyle = s.color;
      ctx.fillRect(x, 8, 10, 10);
      ctx.fillStyle = ink;
      ctx.fillText(s.name, x + 14, 13);
      x += 28 + ctx.measureText(s.name).width;
    }
  }
  ctx.restore();
}

function wrap(
  ctx: CanvasRenderingContext2D,
  text: string,
  max: number
): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width > max && line) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines.slice(0, 3);
}

/** Where the segment from the centre of a w×h box towards (dx, dy) leaves it. */
function exitPoint(
  cx: number,
  cy: number,
  w: number,
  h: number,
  tx: number,
  ty: number
): [number, number] {
  const dx = tx - cx;
  const dy = ty - cy;
  if (!dx && !dy) return [cx, cy];
  const scale = Math.min(
    Math.abs(w / 2 / (dx || 1e-9)),
    Math.abs(h / 2 / (dy || 1e-9))
  );
  return [cx + dx * scale, cy + dy * scale];
}

export function drawDiagram(
  ctx: CanvasRenderingContext2D,
  spec: DiagramSpec,
  width: number,
  height: number,
  ink: string
): void {
  const { nodes, edges } = layoutDiagram(spec, { width, height });
  const byId = new Map(nodes.map((n) => [n.id, n]));
  ctx.save();
  ctx.font = `13px ${FONT}`;
  ctx.lineWidth = 1.6;
  for (const e of edges) {
    const a = byId.get(e.from)!;
    const b = byId.get(e.to)!;
    ctx.strokeStyle = ink;
    ctx.fillStyle = ink;
    ctx.globalAlpha = 0.65;
    ctx.setLineDash(e.dashed ? [5, 4] : []);
    let points = e.points;
    if (a !== b) {
      const start = exitPoint(a.x, a.y, a.width + 6, a.height + 6, b.x, b.y);
      const end = exitPoint(b.x, b.y, b.width + 8, b.height + 8, a.x, a.y);
      points = [start, end];
    }
    ctx.beginPath();
    points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.stroke();
    ctx.setLineDash([]);
    const [p, q] = points.slice(-2);
    arrowHead(ctx, p[0], p[1], q[0], q[1], 9);
    if (e.label) {
      const mx = (points[0][0] + points[points.length - 1][0]) / 2;
      const my = (points[0][1] + points[points.length - 1][1]) / 2;
      ctx.globalAlpha = 1;
      const w = ctx.measureText(e.label).width + 8;
      ctx.fillStyle = 'rgba(15,23,42,0.85)';
      ctx.fillRect(mx - w / 2, my - 9, w, 18);
      ctx.fillStyle = ink;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(e.label, mx, my);
    }
  }
  ctx.globalAlpha = 1;
  for (const n of nodes) {
    const color = n.color ?? '#334155';
    ctx.fillStyle = color;
    ctx.strokeStyle = 'rgba(255,255,255,0.25)';
    ctx.beginPath();
    const { x, y, width: w, height: h } = n;
    if (n.shape === 'circle')
      ctx.ellipse(x, y, w / 2, h / 2, 0, 0, Math.PI * 2);
    else if (n.shape === 'diamond') {
      ctx.moveTo(x, y - h / 2);
      ctx.lineTo(x + w / 2, y);
      ctx.lineTo(x, y + h / 2);
      ctx.lineTo(x - w / 2, y);
      ctx.closePath();
    } else
      ctx.roundRect(
        x - w / 2,
        y - h / 2,
        w,
        h,
        n.shape === 'round' ? h / 2 : 8
      );
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#f8fafc';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const lines = wrap(ctx, n.label ?? n.id, w - 12);
    lines.forEach((line, i) =>
      ctx.fillText(line, x, y + (i - (lines.length - 1) / 2) * 15)
    );
  }
  ctx.restore();
}
