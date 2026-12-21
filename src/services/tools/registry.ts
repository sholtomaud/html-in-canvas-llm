import type { JsonSchema, ToolImage, ToolSpec } from '../llm/types.ts';
import { validate } from './schema.ts';

export interface Tool extends ToolSpec {
  /** Runs the tool. The input has already been checked against the schema. */
  run(input: Record<string, unknown>): unknown;
}

export interface ToolResult {
  content: string;
  isError: boolean;
  images?: ToolImage[];
}

/** Return this from `run` to send images back with the text. */
export class ToolOutput {
  readonly content: string;
  readonly images: ToolImage[];
  constructor(content: string, images: ToolImage[] = []) {
    this.content = content;
    this.images = images;
  }
}

/**
 * The functions the page exposes. The same registry feeds the chat's model,
 * `window.surface` (for scripts and browser agents) and WebMCP when the
 * browser supports it. Dispatches a `call` event after each call, with
 * `{ name, input, result }` as its detail.
 */
export class ToolRegistry extends EventTarget {
  #tools = new Map<string, Tool>();

  register(tool: Tool): void {
    if (this.#tools.has(tool.name))
      throw new Error(`Tool "${tool.name}" is already registered`);
    this.#tools.set(tool.name, tool);
  }

  get(name: string): Tool | undefined {
    return this.#tools.get(name);
  }

  specs(): ToolSpec[] {
    return [...this.#tools.values()].map(
      ({ name, description, inputSchema }) => ({
        name,
        description,
        inputSchema: inputSchema as JsonSchema,
      })
    );
  }

  async call(
    name: string,
    input: Record<string, unknown>
  ): Promise<ToolResult> {
    const result = await this.#run(name, input);
    this.dispatchEvent(
      new CustomEvent('call', { detail: { name, input, result } })
    );
    return result;
  }

  async #run(
    name: string,
    input: Record<string, unknown>
  ): Promise<ToolResult> {
    const tool = this.#tools.get(name);
    if (!tool) {
      return {
        content: `Unknown tool "${name}". Available tools: ${[...this.#tools.keys()].join(', ')}`,
        isError: true,
      };
    }
    const problems = validate(input ?? {}, tool.inputSchema);
    if (problems.length) {
      return {
        content: `Invalid input for ${name}: ${problems.join('; ')}`,
        isError: true,
      };
    }
    try {
      const value = await tool.run(input ?? {});
      if (value instanceof ToolOutput) {
        return value.images.length
          ? { content: value.content, isError: false, images: value.images }
          : { content: value.content, isError: false };
      }
      const content =
        value === undefined
          ? 'ok'
          : typeof value === 'string'
            ? value
            : JSON.stringify(value);
      return { content, isError: false };
    } catch (error) {
      return { content: String(error), isError: true };
    }
  }
}
