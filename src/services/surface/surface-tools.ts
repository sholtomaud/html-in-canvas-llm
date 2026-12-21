// The functions the model uses to change the page. Each one is a plain tool:
// a name, a description the model reads, a JSON Schema for its input, and a
// function that changes the scene. Descriptions are the model's manual, so
// they say what each tool is for and how to use it well.
import type { JsonSchema } from '../llm/types.ts';
import type { Tool } from '../tools/registry.ts';
import {
  arrange,
  freeArea,
  layoutWarnings,
  resolveRect,
  type Arrangement,
  type Overflow,
  type Rect,
  type Viewport,
} from './layout.ts';
import type {
  Background,
  ChartSpec,
  DiagramSpec,
  Panel,
  PanelEffects,
  PanelInput,
  PanelKind,
  PanelStyle,
  SceneModel,
  Shape,
} from './scene.ts';
import type { StreamSource } from './streams.ts';
import { BLEND_MODES } from './scene.ts';
import { CLIP_SHAPES } from './clip.ts';
import { SHADERS, SHADER_NAMES } from './shaders.ts';

export interface StreamSpec {
  panelId: string;
  series: string;
  source: StreamSource;
  intervalMs: number;
}

export interface StreamInfo extends StreamSpec {
  id: string;
}

/** What the tools need from the page around them. */
export interface SurfaceHost {
  viewport(): Viewport;
  /** Space covered by the chat, which panels should avoid. */
  reserved(): { top: number; right: number };
  renderMode(): string;
  /**
   * How far a rendered panel's content exceeds its box, measured after the
   * scene change has been applied. Undefined when it cannot be measured.
   */
  measure?(id: string): Overflow | undefined;
  streams: {
    start(spec: StreamSpec): string;
    stop(id?: string): string[];
    list(): StreamInfo[];
  };
  fetch?: typeof fetch;
}

const length: JsonSchema = {
  anyOf: [
    { type: 'number', description: 'CSS pixels' },
    { type: 'string', description: 'Percentage of the viewport, e.g. "50%"' },
  ],
};

const point: JsonSchema = {
  anyOf: [
    {
      type: 'number',
      description: 'A y value; x continues from the previous point',
    },
    {
      type: 'array',
      items: { type: 'number' },
      minItems: 2,
      maxItems: 2,
      description: '[x, y]',
    },
  ],
};

const chartSchema: JsonSchema = {
  type: 'object',
  description: 'Drawn natively on the canvas. Required for kind "chart".',
  required: ['type', 'series'],
  properties: {
    type: { type: 'string', enum: ['line', 'area', 'bar', 'scatter'] },
    series: {
      type: 'array',
      items: {
        type: 'object',
        required: ['name', 'data'],
        properties: {
          name: { type: 'string' },
          color: {
            type: 'string',
            description: 'CSS colour; a palette colour is used if omitted',
          },
          data: { type: 'array', items: point },
        },
      },
    },
    xLabel: { type: 'string' },
    yLabel: { type: 'string' },
    yMin: { type: 'number' },
    yMax: { type: 'number' },
    maxPoints: {
      type: 'integer',
      minimum: 2,
      description: 'Keep only the newest N points per series (use for streams)',
    },
  },
};

const diagramSchema: JsonSchema = {
  type: 'object',
  description:
    'Laid out automatically and drawn on the canvas. Required for kind "diagram".',
  required: ['nodes', 'edges'],
  properties: {
    direction: {
      type: 'string',
      enum: ['TB', 'LR'],
      description: 'Top-to-bottom (default) or left-to-right',
    },
    nodes: {
      type: 'array',
      items: {
        type: 'object',
        required: ['id'],
        properties: {
          id: { type: 'string' },
          label: { type: 'string' },
          color: { type: 'string' },
          shape: {
            type: 'string',
            enum: ['box', 'round', 'circle', 'diamond'],
          },
        },
      },
    },
    edges: {
      type: 'array',
      items: {
        type: 'object',
        required: ['from', 'to'],
        properties: {
          from: { type: 'string' },
          to: { type: 'string' },
          label: { type: 'string' },
          dashed: { type: 'boolean' },
        },
      },
    },
  },
};

const styleSchema: JsonSchema = {
  type: 'object',
  properties: {
    background: { type: 'string', description: 'CSS colour or gradient' },
    color: { type: 'string', description: 'Text colour' },
    border: {
      type: 'string',
      description: 'CSS border, e.g. "1px solid #334155"',
    },
    radius: { type: 'number' },
    padding: { type: 'number' },
    fontSize: { type: 'number' },
    shadow: { type: 'boolean' },
    bare: {
      type: 'boolean',
      description:
        'No frame, background or title bar: content floats on the surface (good for big headlines)',
    },
  },
};

const effectsSchema: JsonSchema = {
  type: 'object',
  description:
    'Applied when the canvas draws the panel. The panel stays interactive.',
  properties: {
    rotate: { type: 'number', description: 'Degrees' },
    scale: { type: 'number' },
    opacity: { type: 'number', minimum: 0, maximum: 1 },
    blur: { type: 'number', description: 'Pixels' },
    blend: {
      type: 'string',
      enum: [...BLEND_MODES],
      description:
        'How the panel mixes with the pixels beneath it (CSS blend modes). With a bare panel over a drawing or another panel: multiply darkens, screen lightens, difference inverts.',
    },
    clip: {
      type: 'string',
      enum: [...CLIP_SHAPES],
      description: 'Clips the panel to a shape inside its box',
    },
    shader: {
      type: 'string',
      enum: [...SHADER_NAMES, 'none'],
      description: `A WebGL shader run over the panel's live pixels, every frame for animated ones; the HTML stays selectable and clickable. HTML-in-Canvas mode only (ignored in the DOM fallback). ${SHADER_NAMES.map((n) => `${n}: ${SHADERS[n].description}`).join(' ')}`,
    },
    strength: {
      type: 'number',
      minimum: 0,
      maximum: 2,
      description: 'Shader intensity; 1 is the designed look',
    },
  },
};

const panelProperties: Record<string, JsonSchema> = {
  id: {
    type: 'string',
    description: 'Stable id to refer to the panel later. Generated if omitted.',
  },
  kind: {
    type: 'string',
    enum: ['html', 'markdown', 'chart', 'diagram'],
    description:
      'html: your own markup and inline styles. markdown: formatted text. chart and diagram: drawn natively on the canvas.',
  },
  title: { type: 'string', description: 'Shown in the panel title bar' },
  x: length,
  y: length,
  w: length,
  h: length,
  z: { type: 'number', description: 'Stacking order; higher is on top' },
  html: {
    type: 'string',
    description:
      'For kind "html". Any HTML with inline style attributes and <style> blocks. Scripts, event handlers and external resources are removed. Use <svg> for custom graphics.',
  },
  markdown: {
    type: 'string',
    description:
      'For kind "markdown". Supports headings, lists, tables, code, links.',
  },
  chart: chartSchema,
  diagram: diagramSchema,
  style: styleSchema,
  effects: effectsSchema,
};

const shapeSchema: JsonSchema = {
  type: 'object',
  required: ['type'],
  properties: {
    type: {
      type: 'string',
      enum: ['rect', 'circle', 'line', 'arrow', 'text', 'polyline'],
    },
    x: { type: 'number' },
    y: { type: 'number' },
    w: { type: 'number' },
    h: { type: 'number' },
    r: { type: 'number', description: 'Circle radius, or rect corner radius' },
    x2: { type: 'number', description: 'End x for line and arrow' },
    y2: { type: 'number', description: 'End y for line and arrow' },
    points: {
      type: 'array',
      items: { type: 'array', items: { type: 'number' } },
      description: 'For polyline: [[x, y], ...]',
    },
    text: { type: 'string' },
    size: { type: 'number', description: 'Font size for text' },
    align: { type: 'string', enum: ['left', 'center', 'right'] },
    fill: { type: 'string' },
    stroke: { type: 'string' },
    width: { type: 'number', description: 'Line width' },
    dash: { type: 'array', items: { type: 'number' } },
    blend: {
      type: 'string',
      enum: [...BLEND_MODES],
      description:
        'How the shape mixes with what is beneath it, HTML included: e.g. a yellow rect with multiply is a highlighter over text',
    },
  },
};

const contentField = {
  html: 'html',
  markdown: 'markdown',
  chart: 'chart',
  diagram: 'diagram',
} as const satisfies Record<PanelKind, keyof Panel>;

/** The kind a panel's content implies, for update_panel on a new id. */
function kindFrom(input: Record<string, unknown>): PanelKind | undefined {
  if (typeof input.kind === 'string' && input.kind in contentField)
    return input.kind as PanelKind;
  return (Object.keys(contentField) as PanelKind[]).find(
    (kind) => input[contentField[kind]] !== undefined
  );
}

/**
 * Text and HTML panels may start empty and be filled by update_panel; a
 * chart or diagram cannot be drawn without its spec. Returns a note for the
 * model when the panel is empty.
 */
function checkContent(
  kind: PanelKind,
  input: Partial<Panel>,
  action: string
): string | undefined {
  const field = contentField[kind];
  if (input[field] !== undefined) return undefined;
  if (kind === 'html' || kind === 'markdown')
    return `The panel has no ${field} yet, so it is empty. Send its content with update_panel {"id": "${input.id ?? '<id>'}", "${field}": "..."}.`;
  throw new Error(
    `A ${kind} panel needs a "${field}" field. ${action} Call create_panel again with every field you sent plus "${field}".`
  );
}

function summarise(panel: Panel, viewport: Viewport, includeContent: boolean) {
  const rect = resolveRect(panel, viewport);
  const round = (n: number) => Math.round(n);
  const summary: Record<string, unknown> = {
    id: panel.id,
    kind: panel.kind,
    title: panel.title,
    rect: {
      x: round(rect.x),
      y: round(rect.y),
      w: round(rect.width),
      h: round(rect.height),
    },
    z: panel.z,
  };
  if (panel.chart) {
    summary.chart = {
      type: panel.chart.type,
      series: panel.chart.series.map((s) => ({
        name: s.name,
        points: s.data.length,
      })),
    };
  }
  if (panel.diagram)
    summary.diagram = {
      nodes: panel.diagram.nodes.length,
      edges: panel.diagram.edges.length,
    };
  if (includeContent) {
    if (panel.html !== undefined) summary.html = panel.html;
    if (panel.markdown !== undefined) summary.markdown = panel.markdown;
    if (panel.diagram) summary.diagram = panel.diagram;
    if (panel.chart) summary.chart = panel.chart;
  } else {
    const text = panel.html ?? panel.markdown;
    if (text !== undefined) summary.contentLength = text.length;
  }
  return summary;
}

export function createSurfaceTools(
  scene: SceneModel,
  host: SurfaceHost
): Tool[] {
  /** Layout problems for each panel id, from the scene as it is now. */
  const warningsFor = (ids: string[]) => {
    const viewport = host.viewport();
    const rects: Record<string, Rect> = {};
    for (const p of scene.snapshot().panels)
      rects[p.id] = resolveRect(p, viewport);
    const out: Record<string, string[]> = {};
    for (const id of ids) {
      const found = layoutWarnings(
        id,
        rects,
        viewport,
        host.reserved(),
        host.measure?.(id)
      );
      if (found.length) out[id] = found;
    }
    return out;
  };
  /** Adds or replaces a panel; shared by create_panel and update_panel. */
  const create = (fields: Partial<PanelInput>) => {
    const kind = fields.kind as PanelKind;
    const note = checkContent(kind, fields, 'Nothing was created.');
    const n = scene.snapshot().panels.length;
    const panel = scene.upsertPanel({
      x: 24 + 32 * (n % 8),
      y: 24 + 32 * (n % 8),
      w: '40%',
      h: '40%',
      ...fields,
      ...(note ? { [contentField[kind]]: '' } : {}),
      kind,
    } as PanelInput);
    const summary: Record<string, unknown> = report(panel);
    return note ? { ...summary, note } : summary;
  };
  /** A panel summary, with its layout problems when it has any. */
  const report = (panel: Panel) => {
    const summary = summarise(panel, host.viewport(), false);
    const warnings = warningsFor([panel.id])[panel.id];
    return warnings ? { ...summary, warnings } : summary;
  };

  const panelFields = (input: Record<string, unknown>) => {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(panelProperties))
      if (input[key] !== undefined) out[key] = input[key];
    return out;
  };

  return [
    {
      name: 'get_surface',
      description:
        'Describes the page: viewport size, free_area (the rect the chat leaves free: lay panels out inside it), the render mode, every panel with its pixel rect and any layout warnings (overlaps, cut-off content, panels under the chat), drawing layers and running streams. Call it before laying things out, and whenever you are unsure what is on screen.',
      inputSchema: {
        type: 'object',
        properties: {
          include_content: {
            type: 'boolean',
            description: "Also return each panel's full content",
          },
        },
      },
      run: (input) => {
        const viewport = host.viewport();
        const state = scene.snapshot();
        const warnings = warningsFor(state.panels.map((p) => p.id));
        return {
          viewport,
          free_area: freeArea(viewport, host.reserved()),
          chat_area: {
            ...host.reserved(),
            note: 'The chat covers this many pixels at the right edge (and top) of the viewport.',
          },
          render_mode: host.renderMode(),
          panels: state.panels.map((p) => {
            const summary = summarise(
              p,
              viewport,
              Boolean(input.include_content)
            );
            return warnings[p.id]
              ? { ...summary, warnings: warnings[p.id] }
              : summary;
          }),
          camera: {
            ...scene.camera,
            note: 'Panels and drawings are in world coordinates; the camera shows the world from (x, y) at this zoom. Change it with set_camera.',
          },
          layers: state.layers.map((l) => ({
            name: l.name,
            above: l.above,
            ...(l.z !== undefined ? { z: l.z } : {}),
            shapes: l.shapes.length,
          })),
          background: state.background,
          streams: host.streams.list(),
        };
      },
    },
    {
      name: 'create_panel',
      description:
        'Puts a panel on the surface, or replaces the panel with the same id. Positions and sizes are CSS pixels or viewport percentages. Use html for rich custom layouts (cards, tables, infographics, inline SVG), markdown for prose, chart for numbers, diagram for structure and flows. Returns the panel id and its pixel rect, plus warnings when it overlaps another panel, reaches under the chat or off screen, or its content is cut off: fix those with update_panel.',
      inputSchema: {
        type: 'object',
        required: ['kind'],
        properties: panelProperties,
      },
      run: (input) => create(panelFields(input) as Partial<PanelInput>),
    },
    {
      name: 'update_panel',
      description:
        'Changes some fields of an existing panel and leaves the rest. Use it to move or resize (x, y, w, h), restyle, apply effects, or replace content. style and effects merge with the current values; other fields replace them.',
      inputSchema: {
        type: 'object',
        required: ['id'],
        properties: {
          ...panelProperties,
          id: { type: 'string', description: 'The panel to change' },
        },
      },
      run: (input) => {
        const { id, ...fields } = panelFields(input);
        if (!scene.get(String(id))) {
          // Models often follow a failed create_panel with update_panel.
          // With content to show, make the panel rather than fail again.
          const kind = kindFrom(input);
          if (kind && input[contentField[kind]] !== undefined)
            return {
              ...create({ ...fields, id, kind } as Partial<PanelInput>),
              created: true,
            };
          const ids = scene.snapshot().panels.map((p) => p.id);
          throw new Error(
            `No panel "${id}" (panels: ${ids.length ? ids.join(', ') : 'none'}), so nothing changed. Create it with create_panel, giving id "${id}", kind and its content.`
          );
        }
        const panel = scene.patchPanel(String(id), fields as Partial<Panel>);
        if (fields.kind)
          checkContent(panel.kind, panel, 'The panel kept its old kind.');
        return report(panel);
      },
    },
    {
      name: 'remove_panel',
      description: 'Removes a panel, and stops any stream that feeds it.',
      inputSchema: {
        type: 'object',
        required: ['id'],
        properties: { id: { type: 'string' } },
      },
      run: (input) => {
        const id = String(input.id);
        scene.removePanel(id);
        for (const stream of host.streams.list())
          if (stream.panelId === id) host.streams.stop(stream.id);
        return `Removed ${id}`;
      },
    },
    {
      name: 'clear_surface',
      description:
        'Removes every panel and drawing and stops all streams. Keeps the background unless background is true.',
      inputSchema: {
        type: 'object',
        properties: { background: { type: 'boolean' } },
      },
      run: (input) => {
        host.streams.stop();
        scene.clear({ background: Boolean(input.background) });
        return 'Cleared';
      },
    },
    {
      name: 'arrange_panels',
      description:
        'Tiles panels to fill the free area (the viewport minus the chat). grid: equal cells. columns or rows: one direction. focus: the first id gets 70% and the rest stack beside it. Defaults to all panels in stacking order. Reports panels whose content no longer fits.',
      inputSchema: {
        type: 'object',
        required: ['layout'],
        properties: {
          layout: {
            type: 'string',
            enum: ['grid', 'columns', 'rows', 'focus'],
          },
          ids: { type: 'array', items: { type: 'string' } },
          gap: { type: 'number' },
        },
      },
      run: (input) => {
        const ids =
          (input.ids as string[] | undefined) ??
          scene.snapshot().panels.map((p) => p.id);
        ids.forEach((id) => {
          if (!scene.get(id)) throw new Error(`No panel "${id}"`);
        });
        const rects = arrange(
          ids,
          input.layout as Arrangement,
          host.viewport(),
          {
            gap: input.gap as number | undefined,
            ...host.reserved(),
          }
        );
        for (const [id, r] of Object.entries(rects)) {
          scene.patchPanel(id, {
            x: Math.round(r.x),
            y: Math.round(r.y),
            w: Math.round(r.w),
            h: Math.round(r.h),
          });
        }
        const warnings = warningsFor(ids);
        return Object.fromEntries(
          Object.entries(rects).map(([id, r]) => [
            id,
            {
              x: Math.round(r.x),
              y: Math.round(r.y),
              w: Math.round(r.w),
              h: Math.round(r.h),
              ...(warnings[id] ? { warnings: warnings[id] } : {}),
            },
          ])
        );
      },
    },
    {
      name: 'set_background',
      description:
        'Sets the surface behind all panels: a colour, a diagonal gradient, and an optional grid.',
      inputSchema: {
        type: 'object',
        properties: {
          color: { type: 'string' },
          gradient: { type: 'array', items: { type: 'string' }, minItems: 2 },
          grid: {
            type: 'number',
            description: 'Grid spacing in pixels; 0 for none',
          },
          gridColor: { type: 'string' },
        },
      },
      run: (input) => {
        scene.setBackground(input as Background);
        return 'Background set';
      },
    },
    {
      name: 'draw',
      description:
        "Draws vector shapes straight onto the canvas in a named layer, in world coordinates (viewport pixels at the default camera; they pan and zoom with the panels). Use it for annotations (arrows pointing at panels, highlights, labels) or decoration. replace (default) swaps the layer's shapes; append adds to them; an empty list deletes the layer. above: false draws beneath the panels.",
      inputSchema: {
        type: 'object',
        required: ['layer', 'shapes'],
        properties: {
          layer: { type: 'string' },
          shapes: { type: 'array', items: shapeSchema },
          mode: { type: 'string', enum: ['replace', 'append'] },
          above: { type: 'boolean' },
          z: {
            type: 'number',
            description:
              'Stack the layer among the panels: drawn over panels with a lower z and under those with a higher one (e.g. z 1.5 passes over panel z 1 and behind panel z 2). Overrides above.',
          },
        },
      },
      run: (input) => {
        const shapes = input.shapes as Shape[];
        scene.setLayer(String(input.layer), shapes, {
          mode: input.mode as 'replace' | 'append' | undefined,
          above: input.above as boolean | undefined,
          z: input.z as number | undefined,
        });
        return `Layer ${input.layer}: ${shapes.length} shapes`;
      },
    },
    {
      name: 'append_data',
      description:
        'Adds points to a chart series (created if new). Numbers continue the x axis; [x, y] pairs set it.',
      inputSchema: {
        type: 'object',
        required: ['panel_id', 'series', 'points'],
        properties: {
          panel_id: { type: 'string' },
          series: { type: 'string' },
          points: { type: 'array', items: point },
        },
      },
      run: (input) => {
        scene.appendData(
          String(input.panel_id),
          String(input.series),
          input.points as (number | [number, number])[]
        );
        return 'Appended';
      },
    },
    {
      name: 'start_stream',
      description:
        'Feeds a chart series with live values on a timer until stopped. Sources: sine, random-walk and noise are synthetic (for demos and simulations); poll fetches a JSON URL each tick and reads the number at path (e.g. "data.price"). The URL must allow cross-origin requests. Set chart.maxPoints so the chart scrolls.',
      inputSchema: {
        type: 'object',
        required: ['panel_id', 'series', 'source'],
        properties: {
          panel_id: { type: 'string' },
          series: { type: 'string' },
          interval_ms: {
            type: 'integer',
            minimum: 100,
            description: 'Default 1000',
          },
          source: {
            type: 'object',
            required: ['kind'],
            properties: {
              kind: {
                type: 'string',
                enum: ['sine', 'random-walk', 'noise', 'poll'],
              },
              amplitude: { type: 'number' },
              period: { type: 'number', description: 'Ticks per cycle' },
              offset: { type: 'number' },
              start: { type: 'number' },
              step: { type: 'number' },
              min: { type: 'number' },
              max: { type: 'number' },
              mean: { type: 'number' },
              spread: { type: 'number' },
              url: { type: 'string' },
              path: { type: 'string' },
            },
          },
        },
      },
      run: (input) => {
        const panel = scene.get(String(input.panel_id));
        if (!panel) throw new Error(`No panel "${input.panel_id}"`);
        if (!panel.chart) throw new Error(`Panel "${panel.id}" is not a chart`);
        const source = input.source as StreamSource;
        if (source.kind === 'poll' && !/^https?:\/\//.test(source.url ?? '')) {
          throw new Error('A poll source needs an http(s) url');
        }
        const id = host.streams.start({
          panelId: panel.id,
          series: String(input.series),
          source,
          intervalMs: (input.interval_ms as number | undefined) ?? 1000,
        });
        return { stream_id: id };
      },
    },
    {
      name: 'stop_stream',
      description:
        'Stops one stream by id, or every stream when no id is given.',
      inputSchema: {
        type: 'object',
        properties: { stream_id: { type: 'string' } },
      },
      run: (input) => ({
        stopped: host.streams.stop(input.stream_id as string | undefined),
      }),
    },
    {
      name: 'fetch_url',
      description:
        'Fetches a public URL from the browser (no cookies) and returns the start of the response as text. Only works for servers that allow cross-origin requests. Use it to get real data to present.',
      inputSchema: {
        type: 'object',
        required: ['url'],
        properties: {
          url: { type: 'string' },
          max_chars: {
            type: 'integer',
            minimum: 100,
            description: 'Default 20000',
          },
        },
      },
      run: async (input) => {
        const url = String(input.url);
        if (!/^https?:\/\//.test(url))
          throw new Error('Only http(s) URLs can be fetched');
        const response = await (host.fetch ?? fetch)(url, {
          credentials: 'omit',
        });
        const text = await response.text();
        const max = (input.max_chars as number | undefined) ?? 20000;
        return {
          status: response.status,
          content_type: response.headers.get('content-type'),
          truncated: text.length > max,
          body: text.slice(0, max),
        };
      },
    },
  ];
}

export type { ChartSpec, DiagramSpec, PanelEffects, PanelStyle };
