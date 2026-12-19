import { getProvider } from './llm/providers/index.ts';
import type { ProviderConfig } from './llm/types.ts';

export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface Settings {
  providerId: string;
  providers: Record<string, Partial<ProviderConfig>>;
  /** Keep API keys in this browser's storage between visits. */
  rememberKeys: boolean;
  maxSteps: number;
  /** Extra instructions added to the system prompt. */
  instructions: string;
}

const KEY = 'html-in-canvas-llm:settings';

const defaults = (): Settings => ({
  providerId: 'demo',
  providers: {},
  rememberKeys: false,
  maxSteps: 24,
  instructions: '',
});

export function loadSettings(store: KeyValueStore): Settings {
  try {
    const saved = JSON.parse(
      store.getItem(KEY) ?? 'null'
    ) as Partial<Settings> | null;
    return { ...defaults(), ...saved };
  } catch {
    return defaults();
  }
}

export function saveSettings(store: KeyValueStore, settings: Settings): void {
  const copy: Settings = structuredClone(settings);
  if (!copy.rememberKeys) {
    for (const config of Object.values(copy.providers)) delete config.apiKey;
  }
  store.setItem(KEY, JSON.stringify(copy));
}

/** The provider's settings with its defaults filled in. */
export function configFor(
  settings: Settings,
  providerId: string
): ProviderConfig {
  const provider = getProvider(providerId);
  const saved = settings.providers[providerId] ?? {};
  return {
    ...saved,
    model: saved.model || provider.defaultModel,
    apiKey: saved.apiKey ?? '',
    baseUrl: saved.baseUrl ?? '',
    effort: saved.effort ?? 'medium',
  };
}
