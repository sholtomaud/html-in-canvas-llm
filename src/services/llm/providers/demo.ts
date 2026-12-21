// An offline stand-in for a model. It needs no key and always builds the
// same showcase, so people can see the surface work before adding a key, and
// end-to-end tests can drive the whole loop without a network.
import type { ChatRequest, Provider, StreamEvent } from '../types.ts';

const pause = () => new Promise((resolve) => setTimeout(resolve, 15));

async function* words(text: string): AsyncIterable<StreamEvent> {
  for (const word of text.split(/(?<= )/)) {
    yield { type: 'text', text: word };
    await pause();
  }
}

export const showcaseCalls: { name: string; args: Record<string, unknown> }[] =
  [
    { name: 'clear_surface', args: {} },
    {
      name: 'set_background',
      args: {
        gradient: ['#0b1020', '#1e1b4b'],
        grid: 32,
        gridColor: 'rgba(148,163,184,0.08)',
      },
    },
    {
      name: 'create_panel',
      args: {
        id: 'headline',
        kind: 'html',
        x: 32,
        y: 24,
        w: '50%',
        h: 130,
        style: { bare: true },
        html:
          '<div style="font:800 44px/1.1 system-ui;color:#f8fafc;letter-spacing:-0.02em">The page is the reply</div>' +
          '<div style="font:400 18px/1.5 system-ui;color:#a5b4fc;margin-top:8px">A model composed this surface with tool calls. Every panel is live HTML drawn into one canvas.</div>',
      },
    },
    {
      name: 'create_panel',
      args: {
        id: 'how',
        kind: 'diagram',
        title: 'How a reply becomes a page',
        x: 32,
        y: 168,
        w: '34%',
        h: '42%',
        diagram: {
          direction: 'TB',
          nodes: [
            { id: 'you', label: 'You', shape: 'round', color: '#f59e0b' },
            { id: 'agent', label: 'Agent loop' },
            { id: 'llm', label: 'LLM API', shape: 'round', color: '#8b5cf6' },
            { id: 'tools', label: 'Page tools', color: '#10b981' },
            {
              id: 'canvas',
              label: 'Canvas',
              shape: 'diamond',
              color: '#3b82f6',
            },
          ],
          edges: [
            { from: 'you', to: 'agent', label: 'message' },
            { from: 'agent', to: 'llm', label: 'stream' },
            { from: 'llm', to: 'tools', label: 'tool calls' },
            { from: 'tools', to: 'canvas' },
            { from: 'tools', to: 'agent', label: 'results', dashed: true },
          ],
        },
      },
    },
    {
      name: 'create_panel',
      args: {
        id: 'live',
        kind: 'chart',
        title: 'Streaming data',
        x: '37%',
        y: 168,
        w: '30%',
        h: '42%',
        chart: {
          type: 'area',
          maxPoints: 60,
          yMin: 0,
          yMax: 100,
          series: [
            { name: 'load', data: [] },
            { name: 'latency', data: [] },
          ],
        },
      },
    },
    {
      name: 'start_stream',
      args: {
        panel_id: 'live',
        series: 'load',
        source: { kind: 'random-walk', start: 40, step: 8, min: 5, max: 95 },
        interval_ms: 500,
      },
    },
    {
      name: 'start_stream',
      args: {
        panel_id: 'live',
        series: 'latency',
        source: { kind: 'sine', amplitude: 15, period: 30, offset: 30 },
        interval_ms: 500,
      },
    },
    {
      name: 'create_panel',
      args: {
        id: 'notes',
        kind: 'markdown',
        title: 'What the model can do',
        x: 32,
        y: '64%',
        w: '65%',
        h: '33%',
        markdown:
          '| Tool | Use |\n|---|---|\n| `create_panel` | HTML, markdown, charts, diagrams |\n| `draw` | Annotations straight on the canvas |\n| `start_stream` | Live data into charts |\n| `get_surface` | See what is on screen |\n\nAdd an API key in **settings** to let a real model drive this page.',
      },
    },
    {
      name: 'draw',
      args: {
        layer: 'callout',
        shapes: [
          {
            type: 'arrow',
            x: 784,
            y: 150,
            x2: 700,
            y2: 180,
            stroke: '#f59e0b',
            width: 3,
          },
          {
            type: 'text',
            x: 792,
            y: 144,
            text: 'live, drawn on canvas',
            fill: '#fbbf24',
            size: 15,
          },
        ],
      },
    },
  ];

/** A second script: what HTML-in-Canvas adds over a normal page. */
export const powersCalls: { name: string; args: Record<string, unknown> }[] = [
  { name: 'clear_surface', args: {} },
  {
    name: 'set_background',
    args: {
      gradient: ['#020617', '#1e1b4b', '#0f172a'],
      grid: 40,
      gridColor: 'rgba(148,163,184,0.07)',
    },
  },
  {
    name: 'create_panel',
    args: {
      id: 'title',
      kind: 'html',
      x: 32,
      y: 20,
      w: 760,
      h: 112,
      style: { bare: true },
      effects: { shader: 'wave', strength: 0.5 },
      html:
        '<div style="font:800 40px/1.1 system-ui;color:#f8fafc;letter-spacing:-0.02em">One canvas. Live HTML. Real pixels.</div>' +
        '<div style="font:400 17px/1.5 system-ui;color:#c7d2fe;margin-top:8px">Every panel here is selectable HTML drawn into a single canvas, so it can be shaded, blended, clipped, zoomed and photographed.</div>',
    },
  },
  {
    name: 'create_panel',
    args: {
      id: 'terminal',
      kind: 'html',
      title: 'Shader: crt',
      x: 32,
      y: 148,
      w: 380,
      h: 236,
      style: { background: '#03140a', color: '#4ade80', border: '0' },
      effects: { shader: 'crt' },
      html: '<pre style="margin:0;font:15px/1.5 ui-monospace,monospace;color:#4ade80">$ surface --status\nrender   html-in-canvas\npanels   live, selectable\nshaders  webgl, per frame\ncamera   infinite\nsnapshot readable pixels\n$ <span style="background:#4ade80;color:#03140a">_</span></pre>',
    },
  },
  {
    name: 'create_panel',
    args: {
      id: 'holo',
      kind: 'html',
      x: 440,
      y: 148,
      w: 300,
      h: 260,
      style: { background: '#0e7490', color: '#ecfeff', border: '0' },
      effects: { shader: 'hologram', clip: 'hexagon' },
      html:
        '<div style="height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;font:600 15px/1.4 system-ui">' +
        '<div style="font:800 54px/1 system-ui">4</div><div>things the DOM cannot do</div>' +
        '<div style="font-size:12px;opacity:.8;margin-top:6px">clipped to a hexagon<br>hologram shader</div></div>',
    },
  },
  {
    name: 'create_panel',
    args: {
      id: 'powers',
      kind: 'markdown',
      title: 'What this page is doing',
      x: 32,
      y: 412,
      w: 708,
      h: 236,
      markdown:
        '1. **One pixel surface.** The pink line is a vector layer stacked *between* panels: over the terminal, under this card. It blends with `screen`.\n' +
        '2. **Effects on live HTML.** WebGL shaders run over the panels above every frame, and the text stays selectable.\n' +
        '3. **Infinite canvas.** Drag the background to pan, ctrl/cmd + scroll to zoom. There is more off screen.\n' +
        '4. **Snapshots.** The model just took a picture of this page to check its own layout.',
    },
  },
  {
    name: 'draw',
    args: {
      layer: 'thread',
      z: 3.5,
      shapes: [
        {
          type: 'polyline',
          points: [
            [120, 330],
            [220, 470],
            [560, 600],
            [700, 360],
          ],
          stroke: '#f472b6',
          width: 12,
          blend: 'screen',
        },
      ],
    },
  },
  {
    name: 'create_panel',
    args: {
      id: 'far',
      kind: 'html',
      title: 'Off screen',
      x: 1340,
      y: 720,
      w: 480,
      h: 250,
      style: { background: '#312e81', color: '#eef2ff' },
      effects: { shader: 'ripple' },
      html:
        '<div style="font:700 30px/1.2 system-ui">You flew here.</div>' +
        '<p style="font:16px/1.5 system-ui;margin-top:10px">This panel sits beyond the edge of the first screen. The camera zooms the whole scene, HTML included, and the browser keeps clicks and selection in step.</p>',
    },
  },
  { name: 'snapshot_surface', args: { max_width: 800 } },
  {
    name: 'play_tour',
    args: {
      stops: [
        {
          fit: 'all',
          caption: 'Zoomed out: the page is an infinite canvas.',
          hold_ms: 2500,
        },
        {
          panel_id: 'terminal',
          caption: 'A CRT shader running over live, selectable HTML.',
          hold_ms: 2500,
        },
        {
          panel_id: 'holo',
          caption: 'Clipped to a hexagon and projected as a hologram.',
          hold_ms: 2500,
        },
        {
          panel_id: 'far',
          caption: 'Content far off screen is one flight away.',
          hold_ms: 2500,
        },
      ],
      finish: 'overview',
    },
  },
];

/** The demo plays the canvas powers script when asked for it. */
export const wantsPowers = (request: ChatRequest) =>
  request.messages.some(
    (m) =>
      m.role === 'user' &&
      m.parts.some((p) => p.type === 'text' && /canvas powers/i.test(p.text))
  );

async function* stream(
  _config: unknown,
  request: ChatRequest
): AsyncIterable<StreamEvent> {
  const last = request.messages.at(-1);
  const powers = wantsPowers(request);
  if (last?.parts.some((p) => p.type === 'tool_result')) {
    yield* words(
      powers
        ? 'Done: a tour of what HTML-in-Canvas adds is playing. This was the offline demo: no model was called. Choose a provider in settings to try a real one.'
        : 'Done. This was the offline demo: no model was called. Choose a provider in settings to try a real one.'
    );
    yield { type: 'done', stopReason: 'end' };
    return;
  }
  yield* words(
    powers
      ? "I'll show what a canvas surface can do that a normal page can't. "
      : "I'll compose the surface to show what this interface can do. "
  );
  for (const [i, call] of (powers ? powersCalls : showcaseCalls).entries()) {
    const id = `demo_${i + 1}`;
    yield { type: 'tool_call_start', id, name: call.name };
    yield { type: 'tool_call', id, name: call.name, args: call.args };
    await pause();
  }
  yield { type: 'done', stopReason: 'tool_use' };
}

export const demo: Provider = {
  id: 'demo',
  label: 'Offline demo (no model)',
  models: ['showcase'],
  defaultModel: 'showcase',
  defaultBaseUrl: '',
  needsKey: false,
  note: 'Plays back a fixed set of tool calls. Nothing leaves the browser.',
  buildRequest: () => ({ url: '', init: {} }),
  parse: async function* () {},
  stream,
};
