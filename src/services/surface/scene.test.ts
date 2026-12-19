import { test, describe } from 'node:test';
import assert from 'node:assert';
import { SceneModel } from './scene.ts';

describe('SceneModel', () => {
  test('adds, patches and removes panels, emitting a change each time', () => {
    const scene = new SceneModel();
    const changes: string[] = [];
    scene.addEventListener('change', (e) =>
      changes.push((e as CustomEvent).detail.kind)
    );

    const panel = scene.upsertPanel({
      kind: 'markdown',
      markdown: '# Hi',
      x: 0,
      y: 0,
      w: 100,
      h: 50,
    });
    assert.strictEqual(panel.id, 'panel-1');
    assert.strictEqual(panel.z, 1);
    scene.patchPanel('panel-1', {
      title: 'Greeting',
      style: { background: '#fff' },
    });
    scene.patchPanel('panel-1', { style: { color: '#000' } });
    assert.deepStrictEqual(scene.get('panel-1')?.style, {
      background: '#fff',
      color: '#000',
    });
    scene.removePanel('panel-1');
    assert.deepStrictEqual(scene.snapshot().panels, []);
    assert.deepStrictEqual(changes, ['panels', 'panels', 'panels', 'panels']);
  });

  test('new panels stack above existing ones', () => {
    const scene = new SceneModel();
    scene.upsertPanel({
      id: 'a',
      kind: 'html',
      html: '',
      x: 0,
      y: 0,
      w: 1,
      h: 1,
    });
    const b = scene.upsertPanel({
      id: 'b',
      kind: 'html',
      html: '',
      x: 0,
      y: 0,
      w: 1,
      h: 1,
    });
    assert.strictEqual(b.z, 2);
  });

  test('patching an unknown panel throws a helpful error', () => {
    assert.throws(() => new SceneModel().patchPanel('x', {}), /No panel "x"/);
  });

  test('appends streamed points and keeps only the newest', () => {
    const scene = new SceneModel();
    scene.upsertPanel({
      id: 'c',
      kind: 'chart',
      x: 0,
      y: 0,
      w: 1,
      h: 1,
      chart: {
        type: 'line',
        maxPoints: 3,
        series: [{ name: 'cpu', data: [[0, 1]] }],
      },
    });
    scene.appendData('c', 'cpu', [
      [1, 2],
      [2, 3],
      [3, 4],
    ]);
    scene.appendData('c', 'mem', [5]);
    const series = scene.get('c')?.chart?.series;
    assert.deepStrictEqual(series?.[0].data, [
      [1, 2],
      [2, 3],
      [3, 4],
    ]);
    assert.deepStrictEqual(series?.[1], { name: 'mem', data: [[0, 5]] });
  });

  test('numbers appended to a series continue its x axis', () => {
    const scene = new SceneModel();
    scene.upsertPanel({
      id: 'c',
      kind: 'chart',
      x: 0,
      y: 0,
      w: 1,
      h: 1,
      chart: { type: 'bar', series: [{ name: 's', data: [7, 8] }] },
    });
    scene.appendData('c', 's', [9]);
    assert.deepStrictEqual(scene.get('c')?.chart?.series[0].data, [
      [0, 7],
      [1, 8],
      [2, 9],
    ]);
  });

  test('draws, appends to and clears layers', () => {
    const scene = new SceneModel();
    scene.setLayer('notes', [{ type: 'circle', x: 1, y: 1, r: 4 }]);
    scene.setLayer('notes', [{ type: 'text', x: 0, y: 0, text: 'hi' }], {
      mode: 'append',
    });
    assert.strictEqual(scene.snapshot().layers[0].shapes.length, 2);
    scene.setLayer('notes', []);
    assert.deepStrictEqual(scene.snapshot().layers, []);
  });

  test('clear keeps the background unless asked', () => {
    const scene = new SceneModel();
    scene.setBackground({ color: '#123' });
    scene.upsertPanel({ kind: 'html', html: '', x: 0, y: 0, w: 1, h: 1 });
    scene.clear();
    assert.deepStrictEqual(scene.snapshot(), {
      panels: [],
      layers: [],
      background: { color: '#123' },
    });
  });

  test('snapshots are copies', () => {
    const scene = new SceneModel();
    scene.upsertPanel({
      id: 'a',
      kind: 'html',
      html: 'x',
      x: 0,
      y: 0,
      w: 1,
      h: 1,
    });
    scene.snapshot().panels[0].html = 'changed';
    assert.strictEqual(scene.get('a')?.html, 'x');
  });
});
