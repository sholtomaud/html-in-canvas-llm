import { test, describe } from 'node:test';
import assert from 'node:assert';
import { ToolOutput, ToolRegistry } from './registry.ts';

describe('ToolOutput', () => {
  test('a tool can return images alongside its text', async () => {
    const registry = new ToolRegistry();
    registry.register({
      name: 'look',
      description: 'returns a picture',
      inputSchema: { type: 'object' },
      run: () =>
        new ToolOutput('a snapshot', [
          { mediaType: 'image/jpeg', data: 'AAAA' },
        ]),
    });
    assert.deepStrictEqual(await registry.call('look', {}), {
      content: 'a snapshot',
      isError: false,
      images: [{ mediaType: 'image/jpeg', data: 'AAAA' }],
    });
  });

  test('a ToolOutput without images is plain text', async () => {
    const registry = new ToolRegistry();
    registry.register({
      name: 'say',
      description: 'returns text',
      inputSchema: { type: 'object' },
      run: () => new ToolOutput('hi'),
    });
    assert.deepStrictEqual(await registry.call('say', {}), {
      content: 'hi',
      isError: false,
    });
  });
});
