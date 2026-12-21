// Pan and zoom for people: drag the background to pan, scroll to pan,
// ctrl/cmd + scroll (or a trackpad pinch) to zoom at the cursor, and two
// fingers to pinch-zoom on touch screens. Gestures that start on a panel are
// left to the panel, so text selection, links and scrolling still work.
import { zoomAt, type Camera } from '../../services/surface/camera.ts';
import type { Point } from '../../services/surface/scene.ts';

export interface CameraControlsOptions {
  get(): Camera;
  set(camera: Camera): void;
  /** True when a gesture on this target belongs to the page, not the camera. */
  ignore(target: EventTarget | null): boolean;
}

export function attachCameraControls(
  host: HTMLElement,
  { get, set, ignore }: CameraControlsOptions
): () => void {
  const pointers = new Map<number, Point>();
  let start: { camera: Camera; points: Point[] } | undefined;

  const centre = (points: Point[]): Point => [
    points.reduce((s, p) => s + p[0], 0) / points.length,
    points.reduce((s, p) => s + p[1], 0) / points.length,
  ];
  const spread = (points: Point[]) =>
    points.length < 2
      ? 0
      : Math.hypot(points[0][0] - points[1][0], points[0][1] - points[1][1]);

  const begin = () => {
    start = { camera: get(), points: [...pointers.values()] };
  };

  const onDown = (event: PointerEvent) => {
    if (event.button !== 0 || ignore(event.target)) return;
    pointers.set(event.pointerId, [event.clientX, event.clientY]);
    host.setPointerCapture?.(event.pointerId);
    host.dataset.panning = '';
    begin();
    event.preventDefault();
  };

  const onMove = (event: PointerEvent) => {
    if (!pointers.has(event.pointerId) || !start) return;
    pointers.set(event.pointerId, [event.clientX, event.clientY]);
    const now = [...pointers.values()];
    if (now.length !== start.points.length) return begin();
    const [x0, y0] = centre(start.points);
    const [x1, y1] = centre(now);
    let camera = start.camera;
    const before = spread(start.points);
    if (before > 0) camera = zoomAt(camera, [x0, y0], spread(now) / before);
    set({
      x: camera.x - (x1 - x0) / camera.zoom,
      y: camera.y - (y1 - y0) / camera.zoom,
      zoom: camera.zoom,
    });
  };

  const onUp = (event: PointerEvent) => {
    if (!pointers.delete(event.pointerId)) return;
    if (pointers.size) begin();
    else {
      start = undefined;
      delete host.dataset.panning;
    }
  };

  const onWheel = (event: WheelEvent) => {
    const zoom = event.ctrlKey || event.metaKey;
    if (!zoom && ignore(event.target)) return;
    event.preventDefault();
    const unit =
      event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? innerHeight : 1;
    const camera = get();
    if (zoom) {
      const factor = Math.exp(-event.deltaY * unit * 0.0025);
      set(zoomAt(camera, [event.clientX, event.clientY], factor));
    } else {
      set({
        x: camera.x + (event.deltaX * unit) / camera.zoom,
        y: camera.y + (event.deltaY * unit) / camera.zoom,
        zoom: camera.zoom,
      });
    }
  };

  host.addEventListener('pointerdown', onDown);
  host.addEventListener('pointermove', onMove);
  host.addEventListener('pointerup', onUp);
  host.addEventListener('pointercancel', onUp);
  host.addEventListener('wheel', onWheel, { passive: false });
  return () => {
    host.removeEventListener('pointerdown', onDown);
    host.removeEventListener('pointermove', onMove);
    host.removeEventListener('pointerup', onUp);
    host.removeEventListener('pointercancel', onUp);
    host.removeEventListener('wheel', onWheel);
  };
}
