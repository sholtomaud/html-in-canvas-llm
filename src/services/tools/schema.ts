import type { JsonSchema } from '../llm/types.ts';

function typeOf(value: unknown): string {
  if (Array.isArray(value)) return 'array';
  if (value === null) return 'null';
  return typeof value;
}

/**
 * Checks a value against the JSON Schema subset tools use. Returns a list of
 * problems, empty when the value is valid. Models sometimes send arguments
 * that don't match the schema (or that were cut off), so every tool input is
 * checked before a tool runs and the problems are sent back to the model.
 */
export function validate(
  value: unknown,
  schema: JsonSchema,
  path = 'input'
): string[] {
  if (schema.anyOf) {
    return schema.anyOf.some(
      (option) => validate(value, option, path).length === 0
    )
      ? []
      : [`${path} does not match any allowed shape`];
  }
  const errors: string[] = [];
  const actual = typeOf(value);
  if (schema.type) {
    const ok =
      schema.type === 'integer'
        ? Number.isInteger(value)
        : schema.type === 'number'
          ? actual === 'number' && Number.isFinite(value)
          : actual === schema.type;
    if (!ok) {
      if (schema.type === 'integer' && actual === 'number')
        return [`${path} must be an integer`];
      return [
        `${path} must be ${schema.type === 'array' || schema.type === 'object' ? 'an' : 'a'} ${schema.type}`,
      ];
    }
  }
  if (schema.enum && !schema.enum.includes(value as string | number)) {
    errors.push(
      `${path} must be one of ${schema.enum.map((v) => JSON.stringify(v)).join(', ')}`
    );
  }
  if (typeof value === 'number') {
    if (schema.minimum !== undefined && value < schema.minimum)
      errors.push(`${path} must be at least ${schema.minimum}`);
    if (schema.maximum !== undefined && value > schema.maximum)
      errors.push(`${path} must be at most ${schema.maximum}`);
  }
  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems)
      errors.push(`${path} must have at least ${schema.minItems} items`);
    if (schema.maxItems !== undefined && value.length > schema.maxItems)
      errors.push(`${path} must have at most ${schema.maxItems} items`);
    if (schema.items) {
      value.forEach((item, i) =>
        errors.push(
          ...validate(item, schema.items as JsonSchema, `${path}[${i}]`)
        )
      );
    }
  }
  if (actual === 'object') {
    const record = value as Record<string, unknown>;
    for (const key of schema.required ?? []) {
      if (record[key] === undefined) errors.push(`${path}.${key} is required`);
    }
    for (const [key, item] of Object.entries(record)) {
      const child = schema.properties?.[key];
      if (child) errors.push(...validate(item, child, `${path}.${key}`));
      else if (schema.additionalProperties === false)
        errors.push(`${path}.${key} is not an allowed property`);
    }
  }
  return errors;
}
