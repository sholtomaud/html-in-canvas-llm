import type { StopReason } from '../types.ts';

/** Parses streamed tool arguments. Empty input means no arguments. */
export function parseArgs(text: string): {
  args: Record<string, unknown>;
  error?: string;
} {
  if (!text.trim()) return { args: {} };
  try {
    const value: unknown = JSON.parse(text);
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      return { args: value as Record<string, unknown> };
    }
    return { args: {}, error: 'Tool arguments must be a JSON object.' };
  } catch {
    return {
      args: {},
      error: `Tool arguments were not valid JSON (possibly cut off): ${text.slice(0, 200)}`,
    };
  }
}

export function safeJson(data: string): Record<string, unknown> | undefined {
  try {
    const value: unknown = JSON.parse(data);
    return value && typeof value === 'object'
      ? (value as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}

export const trimSlash = (url: string) => url.replace(/\/+$/, '');

export function stopFrom(
  value: unknown,
  map: Record<string, StopReason>
): StopReason {
  return (typeof value === 'string' && map[value]) || 'other';
}
