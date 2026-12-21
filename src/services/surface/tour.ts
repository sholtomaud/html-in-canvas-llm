// A guided tour: the camera flies from one part of the surface to the next,
// holding on each with an optional caption, like a presenter with a zoomable
// slide. The timing and the browser work are injected, so it runs in tests.
import type { Camera } from './camera.ts';

export interface TourStop {
  camera: Camera;
  caption?: string;
  /** How long the flight to this stop takes. */
  flyMs: number;
  /** How long to stay once there. */
  holdMs: number;
}

export interface TourDeps {
  fly(camera: Camera, ms: number, signal: AbortSignal): Promise<void>;
  caption(text: string | undefined): void;
  sleep(ms: number, signal: AbortSignal): Promise<void>;
}

export interface TourOptions {
  loop?: boolean;
  /** Where to end: back at this camera (e.g. an overview), or stay. */
  finish?: Camera;
  signal: AbortSignal;
}

/** Plays the stops in order. Resolves 'stopped' if the signal aborts. */
export async function runTour(
  stops: TourStop[],
  deps: TourDeps,
  { loop = false, finish, signal }: TourOptions
): Promise<'done' | 'stopped'> {
  try {
    do {
      for (const stop of stops) {
        if (signal.aborted) return 'stopped';
        deps.caption(undefined);
        await deps.fly(stop.camera, stop.flyMs, signal);
        if (signal.aborted) return 'stopped';
        deps.caption(stop.caption);
        await deps.sleep(stop.holdMs, signal);
      }
    } while (loop && !signal.aborted);
    if (signal.aborted) return 'stopped';
    deps.caption(undefined);
    if (finish) await deps.fly(finish, stops.at(-1)?.flyMs ?? 800, signal);
    return signal.aborted ? 'stopped' : 'done';
  } finally {
    deps.caption(undefined);
  }
}

/** A sleep that ends early when the signal aborts. */
export function abortableSleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const timer = setTimeout(done, ms);
    signal.addEventListener('abort', done, { once: true });
    function done() {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    }
  });
}
