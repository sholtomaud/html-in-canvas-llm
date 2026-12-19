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

async function* stream(
  _config: unknown,
  request: ChatRequest
): AsyncIterable<StreamEvent> {
  const last = request.messages.at(-1);
  if (last?.parts.some((p) => p.type === 'tool_result')) {
    yield* words(
      'Done. This was the offline demo: no model was called. Choose a provider in settings to try a real one.'
    );
    yield { type: 'done', stopReason: 'end' };
    return;
  }
  yield* words("I'll compose the surface to show what this interface can do. ");
  for (const [i, call] of showcaseCalls.entries()) {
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
