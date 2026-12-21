// Tools for what only a canvas surface can do: move a camera over an
// infinite canvas, give guided tours of it, and take a snapshot of the
// pixels so the model can look at what it drew.
import type { ToolImage } from '../llm/types.ts';
import { ToolOutput, type Tool } from '../tools/registry.ts';
import {
  IDENTITY,
  boundsOf,
  fitCamera,
  visibleWorld,
  type Camera,
} from './camera.ts';
import { resolveRect, type Rect, type Viewport } from './layout.ts';
import type { SceneModel } from './scene.ts';
import { abortableSleep, runTour, type TourStop } from './tour.ts';

export interface Snapshot {
  image: ToolImage;
  width: number;
  height: number;
  /**
   * pixels: exactly what is on screen (HTML-in-Canvas). wireframe: a
   * reconstruction from the laid-out DOM (the fallback, where the browser
   * cannot read HTML back as pixels).
   */
  fidelity: 'pixels' | 'wireframe';
}

/** What the canvas tools need from the page. Every member is optional. */
export interface CanvasHost {
  viewport(): Viewport;
  reserved(): { top: number; right: number };
  /** Animates the camera; without it the camera jumps. */
  fly?(camera: Camera, ms: number, signal?: AbortSignal): Promise<void>;
  /** Shows a caption over the surface during a tour, or hides it. */
  caption?(text: string | undefined): void;
  snapshot?(maxWidth: number): Promise<Snapshot>;
  sleep?(ms: number, signal: AbortSignal): Promise<void>;
}

const round = (n: number) => Math.round(n * 100) / 100;
const roundCamera = (c: Camera): Camera => ({
  x: round(c.x),
  y: round(c.y),
  zoom: round(c.zoom),
});
const roundRect = (r: Rect) => ({
  x: Math.round(r.x),
  y: Math.round(r.y),
  w: Math.round(r.width),
  h: Math.round(r.height),
});

const targetSchema = {
  panel_id: {
    type: 'string' as const,
    description: 'Frame this panel',
  },
  ids: {
    type: 'array' as const,
    items: { type: 'string' as const },
    description: 'Frame all of these panels together',
  },
  fit: {
    type: 'string' as const,
    enum: ['all', 'reset'],
    description: 'all: frame every panel. reset: back to zoom 1 at 0,0',
  },
  x: { type: 'number' as const, description: 'World x at the left edge' },
  y: { type: 'number' as const, description: 'World y at the top edge' },
  zoom: {
    type: 'number' as const,
    description:
      'Screen pixels per world pixel (1 = normal, 2 = twice as large). With panel_id, ids or fit, caps the zoom.',
  },
};

export function createCanvasTools(scene: SceneModel, host: CanvasHost): Tool[] {
  let tour: AbortController | undefined;

  const stopTour = () => {
    const running = Boolean(tour);
    tour?.abort();
    tour = undefined;
    return running;
  };

  // A person panning or zooming takes over from a tour.
  scene.addEventListener('change', (event) => {
    const change = (event as CustomEvent).detail as {
      kind: string;
      source?: string;
    };
    if (change.kind === 'camera' && change.source === 'user') stopTour();
  });

  const rectOf = (id: string): Rect => {
    const panel = scene.get(id);
    if (!panel) {
      const ids = scene.snapshot().panels.map((p) => p.id);
      throw new Error(
        `No panel "${id}". Panels: ${ids.length ? ids.join(', ') : 'none'}`
      );
    }
    return resolveRect(panel, host.viewport());
  };

  /** Resolves a target description to a camera. */
  const target = (input: Record<string, unknown>): Camera => {
    const zoom = input.zoom as number | undefined;
    const fitTo = (rect: Rect | undefined) =>
      rect
        ? fitCamera(rect, host.viewport(), {
            ...host.reserved(),
            padding: (input.padding as number | undefined) ?? 32,
            maxZoom: zoom ?? (input.fit === 'all' ? 1 : 4),
          })
        : { ...IDENTITY };
    if (input.fit === 'reset') return { ...IDENTITY };
    if (input.panel_id) return fitTo(rectOf(String(input.panel_id)));
    if (Array.isArray(input.ids))
      return fitTo(boundsOf((input.ids as string[]).map(rectOf)));
    if (input.fit === 'all')
      return fitTo(
        boundsOf(
          scene.snapshot().panels.map((p) => resolveRect(p, host.viewport()))
        )
      );
    const current = scene.camera;
    return {
      x: (input.x as number | undefined) ?? current.x,
      y: (input.y as number | undefined) ?? current.y,
      zoom: zoom ?? current.zoom,
    };
  };

  const fly = async (camera: Camera, ms: number, signal?: AbortSignal) => {
    if (host.fly && ms > 0) await host.fly(camera, ms, signal);
    else scene.setCamera(camera);
  };

  const describe = () => {
    const camera = scene.camera;
    return {
      camera: roundCamera(camera),
      visible_world: roundRect(visibleWorld(camera, host.viewport())),
    };
  };

  return [
    {
      name: 'set_camera',
      description:
        'Moves the view over the surface, which is an infinite canvas: panels and drawings live in world coordinates (at zoom 1 a world pixel is a CSS pixel, and percentages are of the viewport), and the camera chooses which part is shown and how large. Frame a panel (panel_id), several (ids), everything (fit: "all"), or give x, y and zoom. The move is animated. Use it to lay out more than fits on one screen and then zoom into each part, to focus attention, or to zoom out for an overview. The person can also pan (drag the background) and zoom (ctrl/cmd + scroll, or pinch).',
      inputSchema: {
        type: 'object',
        properties: {
          ...targetSchema,
          padding: {
            type: 'number',
            description: 'Screen pixels of margin when framing. Default 32',
          },
          duration_ms: {
            type: 'integer',
            minimum: 0,
            maximum: 10000,
            description: 'Default 800; 0 jumps',
          },
        },
      },
      run: async (input) => {
        stopTour();
        const camera = target(input);
        await fly(camera, (input.duration_ms as number | undefined) ?? 800);
        return describe();
      },
    },
    {
      name: 'play_tour',
      description:
        'Presents the surface like a zooming slideshow: the camera flies to each stop in turn, shows its caption at the bottom of the screen, and holds. Each stop frames a panel, several panels, everything, or an explicit camera, exactly as set_camera does. Build the whole explanation as panels first (it can spread well beyond one screen), then tour it. Returns at once; the tour plays in the background until it ends, the person pans or zooms, or stop_tour is called.',
      inputSchema: {
        type: 'object',
        required: ['stops'],
        properties: {
          stops: {
            type: 'array',
            minItems: 1,
            maxItems: 30,
            items: {
              type: 'object',
              properties: {
                ...targetSchema,
                caption: {
                  type: 'string',
                  description: 'One short sentence of narration',
                },
                hold_ms: {
                  type: 'integer',
                  minimum: 300,
                  maximum: 60000,
                  description: 'Default 3500',
                },
                fly_ms: {
                  type: 'integer',
                  minimum: 0,
                  maximum: 10000,
                  description: 'Default 1200',
                },
              },
            },
          },
          loop: { type: 'boolean', description: 'Repeat until stopped' },
          finish: {
            type: 'string',
            enum: ['overview', 'stay'],
            description:
              'Where to end: zoomed out to everything (default) or at the last stop',
          },
        },
      },
      run: (input) => {
        const raw = input.stops as Record<string, unknown>[];
        // Resolve every stop now, so a bad id is reported to the model.
        const stops: TourStop[] = raw.map((stop) => ({
          camera: target(stop),
          caption: stop.caption as string | undefined,
          flyMs: (stop.fly_ms as number | undefined) ?? 1200,
          holdMs: (stop.hold_ms as number | undefined) ?? 3500,
        }));
        stopTour();
        const controller = new AbortController();
        tour = controller;
        const finish =
          input.finish === 'stay' ? undefined : target({ fit: 'all' });
        const total =
          stops.reduce((sum, s) => sum + s.flyMs + s.holdMs, 0) +
          (finish ? 1200 : 0);
        void runTour(
          stops,
          {
            fly: (camera, ms, signal) => fly(camera, ms, signal),
            caption: (text) => host.caption?.(text),
            sleep: host.sleep ?? abortableSleep,
          },
          { loop: Boolean(input.loop), finish, signal: controller.signal }
        ).finally(() => {
          if (tour === controller) tour = undefined;
        });
        return {
          playing: true,
          stops: stops.length,
          seconds: input.loop
            ? 'loops until stopped'
            : Math.round(total / 1000),
        };
      },
    },
    {
      name: 'stop_tour',
      description: 'Stops a running tour and leaves the camera where it is.',
      inputSchema: { type: 'object', properties: {} },
      run: () => (stopTour() ? 'Tour stopped' : 'No tour was running'),
    },
    {
      name: 'snapshot_surface',
      description:
        'Takes a picture of the surface as the person sees it now and returns it to you as an image. Use it after building or changing a layout to check your work with your own eyes: overlapping or clipped panels, text that overflows or is too small, poor contrast, annotations that miss their target, empty space. Then fix what you see with update_panel, and snapshot again if the change was large. The chat column covers the right edge of the screen; the snapshot shows the surface beneath it.',
      inputSchema: {
        type: 'object',
        properties: {
          max_width: {
            type: 'integer',
            minimum: 256,
            maximum: 2048,
            description: 'Width of the image in pixels. Default 1280',
          },
        },
      },
      run: async (input) => {
        if (!host.snapshot)
          throw new Error('Snapshots are not available on this page');
        const shot = await host.snapshot(
          (input.max_width as number | undefined) ?? 1280
        );
        const { top, right } = host.reserved();
        const viewport = host.viewport();
        const lines = [
          `Snapshot of the surface, ${shot.width}x${shot.height} pixels for a ${viewport.width}x${viewport.height} viewport.`,
          shot.fidelity === 'pixels'
            ? 'It shows the exact pixels on screen.'
            : 'This browser cannot read HTML back as pixels, so this is a reconstruction: panel boxes and every word of text at their real positions, sizes and colours, with charts, diagrams, drawings and the background exact. Graphics inside HTML panels (SVG, images) appear as dashed outlines, and gradients and shader effects are not shown.',
          `The chat covers ${right}px at the right edge${top ? ` and ${top}px at the top` : ''}.`,
          `Camera: ${JSON.stringify(describe())}.`,
        ];
        return new ToolOutput(lines.join(' '), [shot.image]);
      },
    },
  ];
}
