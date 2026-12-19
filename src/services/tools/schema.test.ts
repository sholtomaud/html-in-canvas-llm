import { test, describe } from 'node:test';
import assert from 'node:assert';
import { validate } from './schema.ts';
import type { JsonSchema } from '../llm/types.ts';

const schema: JsonSchema = {
  type: 'object',
  required: ['id', 'kind'],
  additionalProperties: false,
  properties: {
    id: { type: 'string' },
    kind: { type: 'string', enum: ['html', 'chart'] },
    x: { anyOf: [{ type: 'number' }, { type: 'string' }] },
    count: { type: 'integer', minimum: 0, maximum: 3 },
    tags: { type: 'array', items: { type: 'string' }, maxItems: 2 },
  },
};

describe('validate', () => {
  test('accepts valid input', () => {
    assert.deepStrictEqual(
      validate(
        { id: 'a', kind: 'html', x: '50%', count: 2, tags: ['t'] },
        schema
      ),
      []
    );
  });

  test('reports each problem with its path', () => {
    assert.deepStrictEqual(
      validate(
        { kind: 'pie', x: true, count: 1.5, tags: ['a', 'b', 'c'], extra: 1 },
        schema
      ),
      [
        'input.id is required',
        'input.kind must be one of "html", "chart"',
        'input.x does not match any allowed shape',
        'input.count must be an integer',
        'input.tags must have at most 2 items',
        'input.extra is not an allowed property',
      ]
    );
  });

  test('checks nested items and numeric bounds', () => {
    assert.deepStrictEqual(
      validate({ id: 'a', kind: 'chart', count: 9, tags: [1] }, schema),
      ['input.count must be at most 3', 'input.tags[0] must be a string']
    );
  });
});
