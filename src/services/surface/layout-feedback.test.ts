// The model cannot see the page, so every tool that places a panel tells it
// when the layout is broken: panels on top of each other, under the chat,
// off the screen, or too small for their content.
import { test, describe } from 'node:test';
import assert from 'node:assert';
import { SceneModel } from './scene.ts';
import { createSurfaceTools, type SurfaceHost } from './surface-tools.ts';
import { ToolRegistry } from '../tools/registry.ts';
import { freeArea, layoutWarnings } from './layout.ts';

const viewport = { width: 1000, height: 600 };
const reserved = { top: 0, right: 200 };
const rect = (x: number, y: number, width: number, height: number) => ({
  x,
  y,
  width,
  height,
});

describe('layoutWarnings', () => {
  test('a panel inside the free area with room to spare has none', () => {
    assert.deepStrictEqual(
      layoutWarnings('a', { a: rect(20, 20, 300, 200) }, viewport, reserved),
      []
    );
  });

  test('reports panels it overlaps, by id', () => {
    const warnings = layoutWarnings(
      'a',
      { a: rect(20, 20, 300, 200), b: rect(200, 100, 300, 200) },
      viewport,
      reserved
    );
    assert.strictEqual(warnings.length, 1);
    assert.match(warnings[0], /overlaps panel "b"/);
    assert.match(warnings[0], /120×120/);
  });

  test('panels that only touch do not overlap', () => {
    assert.deepStrictEqual(
      layoutWarnings(
        'a',
        { a: rect(0, 0, 400, 200), b: rect(400, 0, 400, 200) },
        viewport,
        reserved
      ),
      []
    );
  });

  test('reports a panel that reaches under the chat', () => {
    const [warning] = layoutWarnings(
      'a',
      { a: rect(500, 20, 400, 200) },
      viewport,
      reserved
    );
    assert.match(warning, /chat/);
    assert.match(warning, /x \+ w <= 800/);
  });

  test('reports a panel that runs off the viewport', () => {
    const [warning] = layoutWarnings(
      'a',
      { a: rect(20, 500, 300, 200) },
      { width: 1000, height: 600 },
      { top: 0, right: 0 }
    );
    assert.match(warning, /bottom edge/);
  });

  test('reports content that does not fit, with the size it needs', () => {
    const [warning] = layoutWarnings(
      'a',
      { a: rect(20, 20, 300, 200) },
      viewport,
      reserved,
      { overflowX: 0, overflowY: 140 }
    );
    assert.match(warning, /140px taller/);
    assert.match(warning, /h of at least 340/);
  });

  test('the free area is the viewport minus the chat', () => {
    assert.deepStrictEqual(freeArea(viewport, reserved), {
      x: 0,
      y: 0,
      w: 800,
      h: 600,
    });
  });
});

function setup(
  overflow: Record<string, { overflowX: number; overflowY: number }> = {}
) {
  const scene = new SceneModel();
  const tools = new ToolRegistry();
  const host: SurfaceHost = {
    viewport: () => viewport,
    reserved: () => reserved,
    renderMode: () => 'html-in-canvas',
    streams: { start: () => 's', stop: () => [], list: () => [] },
    measure: (id) => overflow[id],
  };
  createSurfaceTools(scene, host).forEach((t) => tools.register(t));
  const call = async (name: string, input: Record<string, unknown>) =>
    JSON.parse((await tools.call(name, input)).content);
  return { call };
}

describe('surface tools report layout problems', () => {
  test('create_panel warns when the new panel covers another', async () => {
    const { call } = setup();
    const first = await call('create_panel', {
      id: 'a',
      kind: 'html',
      html: '',
      x: 0,
      y: 0,
      w: 400,
      h: 300,
    });
    assert.strictEqual(first.warnings, undefined);
    const second = await call('create_panel', {
      id: 'b',
      kind: 'html',
      html: '',
      x: 200,
      y: 100,
      w: 400,
      h: 300,
    });
    assert.match(second.warnings[0], /overlaps panel "a"/);
  });

  test('create_panel warns when the content is cut off', async () => {
    const { call } = setup({ a: { overflowX: 0, overflowY: 90 } });
    const result = await call('create_panel', {
      id: 'a',
      kind: 'html',
      html: '<h1>Big</h1>',
      x: 0,
      y: 0,
      w: 400,
      h: 300,
    });
    assert.match(result.warnings[0], /90px taller/);
  });

  test('update_panel reports the problem fixed by leaving warnings out', async () => {
    const { call } = setup();
    await call('create_panel', {
      id: 'a',
      kind: 'html',
      html: '',
      x: 700,
      y: 0,
      w: 300,
      h: 300,
    });
    const moved = await call('update_panel', { id: 'a', x: 0 });
    assert.strictEqual(moved.warnings, undefined);
  });

  test('get_surface gives the free area and each panel’s warnings', async () => {
    const { call } = setup();
    await call('create_panel', {
      id: 'a',
      kind: 'html',
      html: '',
      x: 700,
      y: 0,
      w: 300,
      h: 300,
    });
    const surface = await call('get_surface', {});
    assert.deepStrictEqual(surface.free_area, { x: 0, y: 0, w: 800, h: 600 });
    assert.match(surface.panels[0].warnings[0], /chat/);
  });

  test('arrange_panels reports panels whose content no longer fits', async () => {
    const { call } = setup({ b: { overflowX: 0, overflowY: 50 } });
    await call('create_panel', { id: 'a', kind: 'html', html: '' });
    await call('create_panel', { id: 'b', kind: 'html', html: '' });
    const result = await call('arrange_panels', { layout: 'columns' });
    assert.strictEqual(result.a.warnings, undefined);
    assert.match(result.b.warnings[0], /50px taller/);
  });
});
