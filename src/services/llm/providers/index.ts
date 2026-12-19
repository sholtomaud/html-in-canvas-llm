import type { Provider } from '../types.ts';
import { anthropic } from './anthropic.ts';
import { demo } from './demo.ts';
import { gemini } from './gemini.ts';
import { ollama, openai, openaiCompatible } from './openai.ts';

/** Every provider the chat offers, in the order settings lists them. */
export const providers: Provider[] = [
  demo,
  anthropic,
  openai,
  gemini,
  ollama,
  openaiCompatible,
];

export function getProvider(id: string): Provider {
  return providers.find((p) => p.id === id) ?? demo;
}
