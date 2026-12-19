import { test, describe } from 'node:test';
import assert from 'node:assert';
import { ToolRegistry } from './registry.ts';

function registry() {
  const tools = new ToolRegistry();
  tools.register({
    name: 'add',
    description: 'Adds two numbers.',
    inputSchema: {
      type: 'object',
      required: ['a', 'b'],
      properties: { a: { type: 'number' }, b: { type: 'number' } },
    },
    run: ({ a, b }) => ({ sum: Number(a) + Number(b) }),
  });
  tools.register({
    name: 'fail',
    description: 'Always throws.',
    inputSchema: { type: 'object', properties: {} },
    run: () => {
      throw new Error('boom');
    },
  });
  return tools;
}

describe('ToolRegistry', () => {
  test('lists specs for the model in registration order', () => {
    assert.deepStrictEqual(
      registry()
        .specs()
        .map((s) => s.name),
      ['add', 'fail']
    );
  });

  test('runs a tool and returns its result as JSON text', async () => {
    assert.deepStrictEqual(await registry().call('add', { a: 1, b: 2 }), {
      content: '{"sum":3}',
      isError: false,
    });
  });

  test('passes strings through unchanged and reports undefined as ok', async () => {
    const tools = new ToolRegistry();
    tools.register({
      name: 's',
      description: '',
      inputSchema: { type: 'object' },
      run: () => 'done',
    });
    tools.register({
      name: 'u',
      description: '',
      inputSchema: { type: 'object' },
      run: () => undefined,
    });
    assert.strictEqual((await tools.call('s', {})).content, 'done');
    assert.strictEqual((await tools.call('u', {})).content, 'ok');
  });

  test('rejects invalid input without running the tool', async () => {
    assert.deepStrictEqual(await registry().call('add', { a: 'x' }), {
      content:
        'Invalid input for add: input.b is required; input.a must be a number',
      isError: true,
    });
  });

  test('reports unknown tools and thrown errors as errors', async () => {
    assert.deepStrictEqual(await registry().call('nope', {}), {
      content: 'Unknown tool "nope". Available tools: add, fail',
      isError: true,
    });
    assert.deepStrictEqual(await registry().call('fail', {}), {
      content: 'Error: boom',
      isError: true,
    });
  });

  test('refuses to register a duplicate name', () => {
    const tools = registry();
    assert.throws(
      () =>
        tools.register({
          name: 'add',
          description: '',
          inputSchema: {},
          run: () => 1,
        }),
      /already registered/
    );
  });

  test('notifies listeners of each call', async () => {
    const tools = registry();
    const seen: string[] = [];
    tools.addEventListener('call', (e) =>
      seen.push((e as CustomEvent).detail.name)
    );
    await tools.call('add', { a: 1, b: 1 });
    assert.deepStrictEqual(seen, ['add']);
  });
});
