// A model that gets a panel call wrong must be able to put it right with its
// next call. Seen with Gemini flash-lite: create_panel without html failed,
// update_panel then failed because the panel did not exist, and nothing was
// ever drawn.
import { test, describe } from 'node:test';
import assert from 'node:assert';
import { SceneModel } from './scene.ts';
import { createSurfaceTools, type SurfaceHost } from './surface-tools.ts';
import { ToolRegistry } from '../tools/registry.ts';

function setup() {
  const scene = new SceneModel();
  const tools = new ToolRegistry();
  const host: SurfaceHost = {
    viewport: () => ({ width: 1400, height: 700 }),
    reserved: () => ({ top: 0, right: 400 }),
    renderMode: () => 'html-in-canvas',
    streams: { start: () => 's', stop: () => [], list: () => [] },
  };
  createSurfaceTools(scene, host).forEach((t) => tools.register(t));
  return { scene, tools };
}

describe('panel calls recover from a missing field or panel', () => {
  test('create_panel without html makes an empty panel and says how to fill it', async () => {
    const { scene, tools } = setup();
    const result = await tools.call('create_panel', {
      id: 'hero',
      kind: 'html',
      x: 18,
      y: 35,
      w: 970,
      h: 620,
      style: { radius: 16 },
    });
    assert.strictEqual(result.isError, false);
    assert.strictEqual(scene.get('hero')?.html, '');
    assert.strictEqual(scene.get('hero')?.style?.radius, 16);
    assert.match(result.content, /update_panel/);
    assert.match(result.content, /"hero"/);
  });

  test('then update_panel fills it', async () => {
    const { scene, tools } = setup();
    await tools.call('create_panel', { id: 'hero', kind: 'html' });
    const result = await tools.call('update_panel', {
      id: 'hero',
      html: '<h1>Hi</h1>',
    });
    assert.strictEqual(result.isError, false);
    assert.strictEqual(scene.get('hero')?.html, '<h1>Hi</h1>');
  });

  test('update_panel with content creates a panel that does not exist yet', async () => {
    const { scene, tools } = setup();
    const result = await tools.call('update_panel', {
      id: 'hero',
      html: '<h1>Hi</h1>',
    });
    assert.strictEqual(result.isError, false);
    assert.strictEqual(scene.get('hero')?.kind, 'html');
    assert.strictEqual(scene.get('hero')?.html, '<h1>Hi</h1>');
    assert.match(result.content, /"created":true/);
  });

  test('update_panel with only a move says to use create_panel', async () => {
    const { tools } = setup();
    const result = await tools.call('update_panel', { id: 'hero', x: 10 });
    assert.strictEqual(result.isError, true);
    assert.match(result.content, /No panel "hero"/);
    assert.match(result.content, /create_panel/);
  });

  test('a chart without data names the field to add and says to resend', async () => {
    const { tools } = setup();
    const result = await tools.call('create_panel', { id: 'c', kind: 'chart' });
    assert.strictEqual(result.isError, true);
    assert.match(result.content, /needs a "chart" field/);
    assert.match(result.content, /Nothing was created/);
  });

  test('an empty create_panel call says which fields are required', async () => {
    const { tools } = setup();
    const result = await tools.call('create_panel', {});
    assert.strictEqual(result.isError, true);
    assert.match(result.content, /kind/);
  });
});
