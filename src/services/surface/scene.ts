// The state of the surface: what the model has put on the page. Pure data, no
// DOM, so the tools that change it are unit-tested in Node and the renderer
// is the only code that touches the canvas.
import { IDENTITY, clampZoom, type Camera } from './camera.ts';
import type { ClipShape } from './clip.ts';
import type { ShaderName } from './shaders.ts';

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

/** Ways a panel's pixels can mix with what is beneath them (CSS names). */
export const BLEND_MODES = [
  'normal',
  'multiply',
  'screen',
  'overlay',
  'darken',
  'lighten',
  'color-dodge',
  'color-burn',
  'hard-light',
  'soft-light',
  'difference',
  'exclusion',
  'hue',
  'saturation',
  'color',
  'luminosity',
] as const;
export type BlendMode = (typeof BLEND_MODES)[number];

/** Applied by the canvas when drawing the panel (or as CSS in fallback). */
export interface PanelEffects {
  rotate?: number;
  scale?: number;
  opacity?: number;
  blur?: number;
  /** How the panel mixes with the pixels beneath it. */
  blend?: BlendMode;
  /** Clip the panel to a shape. */
  clip?: ClipShape;
  /** A WebGL shader run over the panel's pixels (HTML-in-Canvas only). */
  shader?: ShaderName | 'none';
  /** Shader intensity, 0 to 2; 1 is the designed look. */
  strength?: number;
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
  /** How the shape mixes with the pixels beneath it. */
  blend?: BlendMode;
}

export interface Layer {
  name: string;
  /** Drawn above the panels (annotations) or below them (decoration). */
  above: boolean;
  /**
   * Stacking order among the panels: a layer with z is drawn above panels
   * with a lower z and below those with a higher one, so a line can pass
   * behind one panel and over another. Without z, `above` decides.
   */
  z?: number;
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
  kind: 'panels' | 'data' | 'layers' | 'background' | 'camera';
  id?: string;
  /** For camera changes: who moved it. A person's pan or zoom stops a tour. */
  source?: 'user' | 'model';
}

const clone = <T>(value: T): T => structuredClone(value);

/** Holds the scene and dispatches `change` (detail: {@link SceneChange}). */
export class SceneModel extends EventTarget {
  #panels = new Map<string, Panel>();
  #layers = new Map<string, Layer>();
  #background: Background = {};
  #camera: Camera = { ...IDENTITY };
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
    options: { mode?: 'replace' | 'append'; above?: boolean; z?: number } = {}
  ): void {
    const existing = this.#layers.get(name);
    const all =
      options.mode === 'append' && existing
        ? [...existing.shapes, ...shapes]
        : shapes;
    if (!all.length) this.#layers.delete(name);
    else {
      const z = options.z ?? existing?.z;
      this.#layers.set(name, {
        name,
        above: options.above ?? existing?.above ?? true,
        ...(z !== undefined ? { z } : {}),
        shapes: clone(all),
      });
    }
    this.#emit({ kind: 'layers' });
  }

  setBackground(background: Background): void {
    this.#background = clone(background);
    this.#emit({ kind: 'background' });
  }

  /** Kept out of snapshot(): where the view is looking is not content. */
  get camera(): Camera {
    return { ...this.#camera };
  }

  setCamera(camera: Camera, source: 'user' | 'model' = 'model'): void {
    const next = {
      x: Number.isFinite(camera.x) ? camera.x : 0,
      y: Number.isFinite(camera.y) ? camera.y : 0,
      zoom: clampZoom(camera.zoom),
    };
    this.#camera = next;
    this.#emit({ kind: 'camera', source });
  }

  clear(options: { background?: boolean } = {}): void {
    this.#panels.clear();
    this.#layers.clear();
    this.#camera = { ...IDENTITY };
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
