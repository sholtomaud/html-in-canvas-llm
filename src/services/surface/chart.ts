import type { ChartSpec, Point } from './scene.ts';

/** Categorical palette that reads on light and dark backgrounds. */
export const PALETTE = [
  '#3b82f6',
  '#f59e0b',
  '#10b981',
  '#ef4444',
  '#8b5cf6',
  '#06b6d4',
  '#ec4899',
  '#84cc16',
];

/** Round tick values covering [min, max] in about `count` steps. */
export function niceTicks(min: number, max: number, count: number): number[] {
  if (min === max) {
    const pad = Math.abs(min) || 1;
    return niceTicks(min - pad * 0.2, max + pad * 0.2, count);
  }
  const raw = (max - min) / count;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const step =
    [1, 2, 2.5, 5, 10].map((m) => m * magnitude).find((s) => s >= raw) ?? raw;
  const start = Math.floor(min / step) * step;
  const ticks: number[] = [];
  for (let v = start; v <= max + step * 1e-9; v += step)
    ticks.push(Number(v.toPrecision(12)));
  if (ticks[ticks.length - 1] < max)
    ticks.push(Number((ticks[ticks.length - 1] + step).toPrecision(12)));
  return ticks;
}

export interface Padding {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface ChartGeometry {
  plot: { x: number; y: number; width: number; height: number };
  xTicks: { value: number; x: number }[];
  yTicks: { value: number; y: number }[];
  series: { name: string; color: string; points: Point[]; values: Point[] }[];
  barWidth: number;
  baseline: number;
}

/** Positions every point of a chart in a box; drawing is the renderer's job. */
export function chartGeometry(
  spec: ChartSpec,
  box: { width: number; height: number },
  padding: Padding = { left: 48, right: 16, top: 16, bottom: 36 }
): ChartGeometry {
  const values = spec.series.map((s) =>
    s.data.map((d, i): Point => (typeof d === 'number' ? [i, d] : d))
  );
  const all = values.flat();
  const xs = all.map((p) => p[0]);
  const ys = all.map((p) => p[1]);
  const isBar = spec.type === 'bar';
  let xMin = xs.length ? Math.min(...xs) : 0;
  let xMax = xs.length ? Math.max(...xs) : 1;
  if (isBar) {
    xMin -= 0.5;
    xMax += 0.5;
  }
  if (xMin === xMax) xMax = xMin + 1;
  const dataMin = ys.length ? Math.min(...ys) : 0;
  const dataMax = ys.length ? Math.max(...ys) : 1;
  const yTickValues = niceTicks(
    spec.yMin ??
      (isBar || spec.type === 'area' ? Math.min(0, dataMin) : dataMin),
    spec.yMax ?? dataMax,
    5
  );
  const yMin = spec.yMin ?? yTickValues[0];
  const yMax = spec.yMax ?? yTickValues[yTickValues.length - 1];

  const plot = {
    x: padding.left,
    y: padding.top,
    width: Math.max(1, box.width - padding.left - padding.right),
    height: Math.max(1, box.height - padding.top - padding.bottom),
  };
  const sx = (x: number) => plot.x + ((x - xMin) / (xMax - xMin)) * plot.width;
  const sy = (y: number) =>
    plot.y + plot.height - ((y - yMin) / (yMax - yMin || 1)) * plot.height;
  const round = (n: number) => Math.round(n * 100) / 100;

  const xTickValues = isBar
    ? [...new Set(xs)].sort((a, b) => a - b)
    : niceTicks(xMin, xMax, Math.max(2, Math.floor(plot.width / 90))).filter(
        (v) => v >= xMin && v <= xMax
      );
  const categories = Math.max(1, new Set(xs).size);
  const groups = Math.max(1, spec.series.length);

  return {
    plot,
    xTicks: xTickValues.map((value) => ({ value, x: round(sx(value)) })),
    yTicks: yTickValues
      .filter((v) => v >= yMin && v <= yMax)
      .map((value) => ({ value, y: round(sy(value)) })),
    series: spec.series.map((s, i) => ({
      name: s.name,
      color: s.color ?? PALETTE[i % PALETTE.length],
      values: values[i],
      points: values[i].map(([x, y]): Point => [round(sx(x)), round(sy(y))]),
    })),
    barWidth: isBar ? ((plot.width / categories) * 0.8) / groups : 0,
    baseline: round(sy(Math.max(yMin, Math.min(0, yMax)))),
  };
}
