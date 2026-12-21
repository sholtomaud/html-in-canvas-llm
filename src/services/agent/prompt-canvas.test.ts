import { test, describe } from 'node:test';
import assert from 'node:assert';
import { systemPrompt } from './prompt.ts';

describe('system prompt: canvas powers', () => {
  test('tells the model to look at its work and how to use the canvas', () => {
    const prompt = systemPrompt();
    for (const tool of ['snapshot_surface', 'set_camera', 'play_tour'])
      assert.ok(prompt.includes(tool), tool);
    assert.match(prompt, /effects\.shader/);
    assert.match(prompt, /blend/);
  });
});
