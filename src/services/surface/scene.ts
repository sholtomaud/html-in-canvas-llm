// The state of the surface: what the model has put on the page. Pure data, no
// DOM, so the tools that change it are unit-tested in Node and the renderer
// is the only code that touches the canvas.

/** A length in CSS pixels, or a percentage of the viewport such as "50%". */
export type Length = number | string;

export type PanelKind = 'html' | 'markdown' | 'chart' | 'diagram';

export interface PanelStyle {
  background?: string;
  color?: string;
  border?: string;
  radius?: number;
  padding?: number;
  fontSize?: number;
  shadow?: boolean;
  /** Draw no frame or title bar: the content floats on the surface. */
  bare?: boolean;
}

/** Applied by the canvas when drawing the panel (or as CSS in fallback). */
export interface PanelEffects {
  rotate?: number;
  scale?: number;
  opacity?: number;
  blur?: number;
}

export type Point = [number, number];

export interface Series {
  name: string;
  color?: string;
  data: (number | Point)[];
}

export interface ChartSpec {
  type: 'line' | 'area' | 'bar' | 'scatter';
  series: Series[];
  xLabel?: string;
  yLabel?: string;
  yMin?: number;
  yMax?: number;
  /** Keep only this many points per series (for streams). */
  maxPoints?: number;
}

export interface DiagramNode {
  id: string;
  label?: string;
  color?: string;
  shape?: 'box' | 'round' | 'circle' | 'diamond';
}

export interface DiagramEdge {
  from: string;
  to: string;
  label?: string;
  dashed?: boolean;
}

export interface DiagramSpec {
  direction?: 'TB' | 'LR';
  nodes: DiagramNode[];
  edges: DiagramEdge[];
}

export interface Panel {
  id: string;
  kind: PanelKind;
  title?: string;
  x: Length;
  y: Length;
  w: Length;
  h: Length;
  z: number;
  html?: string;
  markdown?: string;
  chart?: ChartSpec;
  diagram?: DiagramSpec;
  style?: PanelStyle;
  effects?: PanelEffects;
}

export interface Shape {
  type: 'rect' | 'circle' | 'line' | 'arrow' | 'text' | 'polyline';
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  r?: number;
  x2?: number;
  y2?: number;
  points?: Point[];
  text?: string;
  size?: number;
  align?: 'left' | 'center' | 'right';
  fill?: string;
  stroke?: string;
  width?: number;
  dash?: number[];
}

export interface Layer {
  name: string;
  /** Drawn above the panels (annotations) or below them (decoration). */
  above: boolean;
  shapes: Shape[];
}

export interface Background {
  color?: string;
  /** Two or more colours for a diagonal gradient. */
  gradient?: string[];
  /** Grid spacing in pixels; 0 or absent for none. */
  grid?: number;
  gridColor?: string;
}

export interface SceneState {
  panels: Panel[];
  layers: Layer[];
  background: Background;
}

export type PanelInput = Omit<Panel, 'id' | 'z'> & { id?: string; z?: number };

export interface SceneChange {
  kind: 'panels' | 'data' | 'layers' | 'background';
  id?: string;
}

const clone = <T>(value: T): T => structuredClone(value);

/** Holds the scene and dispatches `change` (detail: {@link SceneChange}). */
export class SceneModel extends EventTarget {
  #panels = new Map<string, Panel>();
  #layers = new Map<string, Layer>();
  #background: Background = {};
  #nextId = 1;

  #emit(change: SceneChange) {
    this.dispatchEvent(new CustomEvent('change', { detail: change }));
  }

  get(id: string): Panel | undefined {
    const panel = this.#panels.get(id);
    return panel && clone(panel);
  }

  #require(id: string): Panel {
    const panel = this.#panels.get(id);
    if (!panel) {
      const ids = [...this.#panels.keys()];
      throw new Error(
        `No panel "${id}". Panels: ${ids.length ? ids.join(', ') : 'none'}`
      );
    }
    return panel;
  }

  upsertPanel(input: PanelInput): Panel {
    let id = input.id;
    if (!id) {
      while (this.#panels.has(`panel-${this.#nextId}`)) this.#nextId++;
      id = `panel-${this.#nextId++}`;
    }
    const top = Math.max(0, ...[...this.#panels.values()].map((p) => p.z));
    const existing = this.#panels.get(id);
    const panel: Panel = {
      ...clone(input),
      id,
      z: input.z ?? existing?.z ?? top + 1,
    };
    this.#panels.set(id, panel);
    this.#emit({ kind: 'panels', id });
    return clone(panel);
  }

  /** Shallow-merges fields; `style` and `effects` merge one level deeper. */
  patchPanel(id: string, patch: Partial<Omit<Panel, 'id'>>): Panel {
    const panel = this.#require(id);
    const next: Panel = { ...panel, ...clone(patch), id };
    if (patch.style) next.style = { ...panel.style, ...patch.style };
    if (patch.effects) next.effects = { ...panel.effects, ...patch.effects };
    this.#panels.set(id, next);
    this.#emit({ kind: 'panels', id });
    return clone(next);
  }

  removePanel(id: string): void {
    this.#require(id);
    this.#panels.delete(id);
    this.#emit({ kind: 'panels', id });
  }

  /** Adds points to a chart series, creating the series if needed. */
  appendData(id: string, seriesName: string, points: (number | Point)[]): void {
    const panel = this.#require(id);
    if (!panel.chart)
      throw new Error(`Panel "${id}" is a ${panel.kind} panel, not a chart`);
    let series = panel.chart.series.find((s) => s.name === seriesName);
    if (!series) {
      series = { name: seriesName, data: [] };
      panel.chart.series.push(series);
    }
    const data = series.data.map((d, i): Point =>
      typeof d === 'number' ? [i, d] : d
    );
    let nextX = data.length ? data[data.length - 1][0] + 1 : 0;
    for (const point of points) {
      if (typeof point === 'number') data.push([nextX++, point]);
      else {
        data.push(point);
        nextX = point[0] + 1;
      }
    }
    const max = panel.chart.maxPoints;
    series.data = max && data.length > max ? data.slice(-max) : data;
    this.#emit({ kind: 'data', id });
  }

  setLayer(
    name: string,
    shapes: Shape[],
    options: { mode?: 'replace' | 'append'; above?: boolean } = {}
  ): void {
    const existing = this.#layers.get(name);
    const all =
      options.mode === 'append' && existing
        ? [...existing.shapes, ...shapes]
        : shapes;
    if (!all.length) this.#layers.delete(name);
    else
      this.#layers.set(name, {
        name,
        above: options.above ?? existing?.above ?? true,
        shapes: clone(all),
      });
    this.#emit({ kind: 'layers' });
  }

  setBackground(background: Background): void {
    this.#background = clone(background);
    this.#emit({ kind: 'background' });
  }

  clear(options: { background?: boolean } = {}): void {
    this.#panels.clear();
    this.#layers.clear();
    this.#nextId = 1;
    if (options.background) this.#background = {};
    this.#emit({ kind: 'panels' });
  }

  snapshot(): SceneState {
    return clone({
      panels: [...this.#panels.values()].sort((a, b) => a.z - b.z),
      layers: [...this.#layers.values()],
      background: this.#background,
    });
  }
}
