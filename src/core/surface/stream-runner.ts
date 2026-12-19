import type { SceneModel } from '../../services/surface/scene.ts';
import { makeGenerator, pickPath } from '../../services/surface/streams.ts';
import type {
  StreamInfo,
  StreamSpec,
} from '../../services/surface/surface-tools.ts';

/** Runs chart streams on timers and feeds their values into the scene. */
export class StreamRunner {
  #scene: SceneModel;
  #streams = new Map<
    string,
    StreamInfo & { timer: ReturnType<typeof setInterval> }
  >();
  #next = 1;

  constructor(scene: SceneModel) {
    this.#scene = scene;
  }

  start(spec: StreamSpec): string {
    const id = `stream-${this.#next++}`;
    const source = spec.source;
    let tick: () => Promise<number | undefined>;
    if (source.kind === 'poll') {
      let busy = false;
      tick = async () => {
        if (busy) return undefined;
        busy = true;
        try {
          const response = await fetch(source.url, { credentials: 'omit' });
          const value = Number(
            source.path
              ? pickPath(await response.json(), source.path)
              : await response.text()
          );
          return Number.isFinite(value) ? value : undefined;
        } catch {
          return undefined;
        } finally {
          busy = false;
        }
      };
    } else {
      const next = makeGenerator(source);
      tick = async () => next();
    }
    const timer = setInterval(
      async () => {
        const value = await tick();
        if (value === undefined) return;
        try {
          this.#scene.appendData(spec.panelId, spec.series, [
            Math.round(value * 1000) / 1000,
          ]);
        } catch {
          this.stop(id); // the panel was removed or changed kind
        }
      },
      Math.max(100, spec.intervalMs)
    );
    this.#streams.set(id, { id, ...spec, timer });
    return id;
  }

  stop(id?: string): string[] {
    const ids = id ? [id] : [...this.#streams.keys()];
    const stopped: string[] = [];
    for (const sid of ids) {
      const stream = this.#streams.get(sid);
      if (!stream) continue;
      clearInterval(stream.timer);
      this.#streams.delete(sid);
      stopped.push(sid);
    }
    return stopped;
  }

  list(): StreamInfo[] {
    return [...this.#streams.values()].map(
      ({ timer: _timer, ...info }) => info
    );
  }
}
