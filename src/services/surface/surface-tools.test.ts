import { test, describe } from 'node:test';
import assert from 'node:assert';
import { SceneModel } from './scene.ts';
import {
  createSurfaceTools,
  type StreamInfo,
  type StreamSpec,
} from './surface-tools.ts';
import { ToolRegistry } from '../tools/registry.ts';

function setup() {
  const scene = new SceneModel();
  const streams: StreamInfo[] = [];
  const tools = new ToolRegistry();
  const host = {
    viewport: () => ({ width: 1000, height: 600 }),
    reserved: () => ({ top: 0, right: 200 }),
    renderMode: () => 'html-in-canvas',
    streams: {
      start: (spec: StreamSpec) => {
        const id = `stream-${streams.length + 1}`;
        streams.push({ id, ...spec });
        return id;
      },
      stop: (id?: string) => {
        const stopped = streams
          .filter((s) => !id || s.id === id)
          .map((s) => s.id);
        for (const sid of stopped)
          streams.splice(
            streams.findIndex((s) => s.id === sid),
            1
          );
        return stopped;
      },
      list: () => [...streams],
    },
    fetch: async () =>
      new Response('x'.repeat(300), {
        headers: { 'content-type': 'text/plain' },
      }),
  };
  createSurfaceTools(scene, host).forEach((t) => tools.register(t));
  const call = async (name: string, input: Record<string, unknown>) => {
    const result = await tools.call(name, input);
    return {
      ...result,
      json: result.isError ? undefined : safe(result.content),
    };
  };
  return { scene, call, streams, tools };
}

const safe = (text: string) => {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
};

describe('surface tools', () => {
  test('every tool has a description and an object schema', () => {
    const { tools } = setup();
    for (const spec of tools.specs()) {
      assert.ok(spec.description.length > 20, spec.name);
      assert.strictEqual(spec.inputSchema.type, 'object', spec.name);
    }
  });

  test('create_panel places a panel and reports its pixel rect', async () => {
    const { call, scene } = setup();
    const { json } = await call('create_panel', {
      id: 'intro',
      kind: 'markdown',
      markdown: '# Hi',
      x: '10%',
      y: 20,
      w: '50%',
      h: 300,
    });
    assert.deepStrictEqual(json.rect, { x: 100, y: 20, w: 500, h: 300 });
    assert.strictEqual(scene.get('intro')?.markdown, '# Hi');
  });

  test('create_panel requires the content for its kind', async () => {
    const { call } = setup();
    const result = await call('create_panel', { kind: 'chart' });
    assert.ok(result.isError);
    assert.match(result.content, /needs a "chart" field/);
  });

  test('invalid chart input is rejected with a path to the problem', async () => {
    const { call } = setup();
    const result = await call('create_panel', {
      kind: 'chart',
      chart: { type: 'pie', series: [] },
    });
    assert.ok(result.isError);
    assert.match(result.content, /input\.chart\.type must be one of/);
  });

  test('update_panel merges style and keeps content', async () => {
    const { call, scene } = setup();
    await call('create_panel', {
      id: 'a',
      kind: 'html',
      html: '<b>x</b>',
      style: { color: 'red' },
    });
    await call('update_panel', {
      id: 'a',
      style: { background: 'blue' },
      effects: { rotate: 5 },
    });
    const panel = scene.get('a');
    assert.deepStrictEqual(panel?.style, { color: 'red', background: 'blue' });
    assert.deepStrictEqual(panel?.effects, { rotate: 5 });
    assert.strictEqual(panel?.html, '<b>x</b>');
  });

  test('arrange_panels tiles the area the chat leaves free', async () => {
    const { call, scene } = setup();
    await call('create_panel', { id: 'a', kind: 'html', html: '' });
    await call('create_panel', { id: 'b', kind: 'html', html: '' });
    await call('arrange_panels', { layout: 'columns', gap: 0 });
    assert.deepStrictEqual(
      [scene.get('a')?.x, scene.get('b')?.x, scene.get('b')?.w],
      [0, 400, 400]
    );
  });

  test('get_surface describes viewport, chat area, panels and streams', async () => {
    const { call } = setup();
    await call('create_panel', {
      id: 'c',
      kind: 'chart',
      chart: { type: 'line', series: [{ name: 's', data: [1, 2] }] },
    });
    await call('start_stream', {
      panel_id: 'c',
      series: 's',
      source: { kind: 'sine' },
    });
    const { json } = await call('get_surface', {});
    assert.deepStrictEqual(json.viewport, { width: 1000, height: 600 });
    assert.strictEqual(json.chat_area.right, 200);
    assert.strictEqual(json.render_mode, 'html-in-canvas');
    assert.deepStrictEqual(json.panels[0].chart, {
      type: 'line',
      series: [{ name: 's', points: 2 }],
    });
    assert.strictEqual(json.streams[0].intervalMs, 1000);
  });

  test('start_stream only feeds charts, and removing the panel stops it', async () => {
    const { call, streams } = setup();
    await call('create_panel', { id: 'h', kind: 'html', html: '' });
    assert.ok(
      (
        await call('start_stream', {
          panel_id: 'h',
          series: 's',
          source: { kind: 'sine' },
        })
      ).isError
    );
    await call('create_panel', {
      id: 'c',
      kind: 'chart',
      chart: { type: 'line', series: [] },
    });
    await call('start_stream', {
      panel_id: 'c',
      series: 's',
      source: { kind: 'noise' },
      interval_ms: 250,
    });
    assert.strictEqual(streams.length, 1);
    await call('remove_panel', { id: 'c' });
    assert.strictEqual(streams.length, 0);
  });

  test('poll streams need an http url', async () => {
    const { call } = setup();
    await call('create_panel', {
      id: 'c',
      kind: 'chart',
      chart: { type: 'line', series: [] },
    });
    const result = await call('start_stream', {
      panel_id: 'c',
      series: 's',
      source: { kind: 'poll', url: 'file:///etc' },
    });
    assert.ok(result.isError);
  });

  test('draw, append_data and clear_surface', async () => {
    const { call, scene, streams } = setup();
    await call('draw', {
      layer: 'notes',
      shapes: [{ type: 'arrow', x: 0, y: 0, x2: 10, y2: 10 }],
    });
    await call('create_panel', {
      id: 'c',
      kind: 'chart',
      chart: { type: 'bar', series: [{ name: 's', data: [1] }] },
    });
    await call('append_data', {
      panel_id: 'c',
      series: 's',
      points: [2, [5, 3]],
    });
    assert.deepStrictEqual(scene.get('c')?.chart?.series[0].data, [
      [0, 1],
      [1, 2],
      [5, 3],
    ]);
    await call('start_stream', {
      panel_id: 'c',
      series: 's',
      source: { kind: 'sine' },
    });
    await call('clear_surface', {});
    assert.deepStrictEqual(scene.snapshot().panels, []);
    assert.deepStrictEqual(scene.snapshot().layers, []);
    assert.strictEqual(streams.length, 0);
  });

  test('fetch_url returns truncated text and refuses other schemes', async () => {
    const { call } = setup();
    const { json } = await call('fetch_url', {
      url: 'https://example.com',
      max_chars: 100,
    });
    assert.strictEqual(json.body.length, 100);
    assert.strictEqual(json.truncated, true);
    assert.ok(
      (await call('fetch_url', { url: 'javascript:alert(1)' })).isError
    );
  });
});
