// The page's shared objects: the scene the model edits, the tools it calls,
// and the stream runner. Components import these instead of creating their
// own, so the chat, the surface and window.surface all see the same state.
import type { Overflow } from '../services/surface/layout.ts';
import { SceneModel } from '../services/surface/scene.ts';
import { createSurfaceTools } from '../services/surface/surface-tools.ts';
import {
  createCanvasTools,
  type Snapshot,
} from '../services/surface/canvas-tools.ts';
import type { Camera } from '../services/surface/camera.ts';
import { ToolRegistry } from '../services/tools/registry.ts';
import { StreamRunner } from './surface/stream-runner.ts';
import {
  supportsHtmlInCanvas,
  type RenderMode,
} from './surface/html-in-canvas.ts';

export const scene = new SceneModel();
export const streams = new StreamRunner(scene);
export const tools = new ToolRegistry();

/**
 * Space the chat covers, updated by the chat dock, and how far a panel's
 * content overflows its box, measured by the surface once it has rendered.
 */
export const layout: {
  reservedRight: number;
  reservedTop: number;
  measure?: (id: string) => Overflow | undefined;
} = { reservedRight: 0, reservedTop: 0 };

/**
 * What the surface component offers the canvas tools: animated camera moves,
 * tour captions and snapshots. Filled in when the surface is on the page.
 */
export const view: {
  fly?: (camera: Camera, ms: number, signal?: AbortSignal) => Promise<void>;
  caption?: (text: string | undefined) => void;
  snapshot?: (maxWidth: number) => Promise<Snapshot>;
} = {};

/** html-in-canvas when the browser supports it, unless ?render=dom asks otherwise. */
export function renderMode(): RenderMode {
  const forced = new URLSearchParams(location.search).get('render');
  if (forced === 'dom') return 'dom-fallback';
  return supportsHtmlInCanvas() ? 'html-in-canvas' : 'dom-fallback';
}

createSurfaceTools(scene, {
  viewport: () => ({ width: innerWidth, height: innerHeight }),
  reserved: () => ({ top: layout.reservedTop, right: layout.reservedRight }),
  renderMode,
  measure: (id) => layout.measure?.(id),
  streams,
}).forEach((tool) => tools.register(tool));

createCanvasTools(scene, {
  viewport: () => ({ width: innerWidth, height: innerHeight }),
  reserved: () => ({ top: layout.reservedTop, right: layout.reservedRight }),
  fly: async (camera, ms, signal) => {
    if (view.fly) await view.fly(camera, ms, signal);
    else scene.setCamera(camera);
  },
  caption: (text) => view.caption?.(text),
  snapshot: (maxWidth) => {
    if (!view.snapshot) throw new Error('The surface is not on the page');
    return view.snapshot(maxWidth);
  },
}).forEach((tool) => tools.register(tool));

/** The same tools, for scripts, devtools and browser agents. */
declare global {
  interface Window {
    surface: {
      tools: () => ReturnType<ToolRegistry['specs']>;
      call: ToolRegistry['call'];
      scene: SceneModel;
    };
  }
}
window.surface = {
  tools: () => tools.specs(),
  call: (name, input) => tools.call(name, input),
  scene,
};

// WebMCP (an early proposal) lets agents in the browser call a page's tools.
// Register them when the browser offers it; nothing happens otherwise.
type ModelContext = {
  registerTool?: (tool: {
    name: string;
    description: string;
    inputSchema: unknown;
    execute: (input: Record<string, unknown>) => Promise<unknown>;
  }) => void;
};
const modelContext = (navigator as Navigator & { modelContext?: ModelContext })
  .modelContext;
if (typeof modelContext?.registerTool === 'function') {
  for (const spec of tools.specs()) {
    try {
      modelContext.registerTool({
        ...spec,
        execute: async (input) => {
          const result = await tools.call(spec.name, input);
          return {
            content: [{ type: 'text', text: result.content }],
            isError: result.isError,
          };
        },
      });
    } catch (error) {
      console.warn(`WebMCP: could not register ${spec.name}`, error);
    }
  }
}
