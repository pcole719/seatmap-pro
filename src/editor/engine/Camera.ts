import type { Camera as CameraState, Point, Rect } from "../models";

const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));

/** The zoom range the camera will ever hold. Exported so the persistence layer
 *  can clamp an imported camera without depending on the class. */
export const MIN_ZOOM = 0.05;
export const MAX_ZOOM = 8;

/**
 * Owns the world<->screen transform. Renderer-agnostic; the same math drives
 * culling and hit-testing so a WebGL backend would reuse it unchanged.
 */
export class Camera {
  readonly minZoom = MIN_ZOOM;
  readonly maxZoom = MAX_ZOOM;
  viewportW = 1;
  viewportH = 1;

  private listeners = new Set<() => void>();

  constructor(public state: CameraState) {}

  /**
   * Watch for camera movement. Returns an unsubscribe function.
   *
   * Callers are notified on every frame of a pan or pinch, so anything that
   * touches React must coalesce — see `ManagementBar`, which reads the value on
   * the next animation frame and only re-renders when the displayed number
   * actually changes.
   */
  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  /** Announce a change. Call after mutating `state` directly. */
  notify(): void {
    for (const fn of this.listeners) fn();
  }

  /** Absolute move — the engine's pan path, so it can notify. */
  moveTo(x: number, y: number): void {
    this.state.x = x;
    this.state.y = y;
    this.notify();
  }

  setViewport(w: number, h: number): void {
    this.viewportW = w;
    this.viewportH = h;
  }

  worldToScreen(wx: number, wy: number): Point {
    return {
      x: (wx - this.state.x) * this.state.zoom + this.viewportW / 2,
      y: (wy - this.state.y) * this.state.zoom + this.viewportH / 2,
    };
  }

  screenToWorld(sx: number, sy: number): Point {
    return {
      x: (sx - this.viewportW / 2) / this.state.zoom + this.state.x,
      y: (sy - this.viewportH / 2) / this.state.zoom + this.state.y,
    };
  }

  zoomAt(sx: number, sy: number, factor: number): void {
    const before = this.screenToWorld(sx, sy);
    this.state.zoom = clamp(this.state.zoom * factor, this.minZoom, this.maxZoom);
    const after = this.screenToWorld(sx, sy);
    this.state.x += before.x - after.x;
    this.state.y += before.y - after.y;
    this.notify();
  }

  zoomBy(factor: number): void {
    this.zoomAt(this.viewportW / 2, this.viewportH / 2, factor);
  }

  panScreen(dx: number, dy: number): void {
    this.state.x -= dx / this.state.zoom;
    this.state.y -= dy / this.state.zoom;
    this.notify();
  }

  worldViewport(): Rect {
    const hw = this.viewportW / 2 / this.state.zoom;
    const hh = this.viewportH / 2 / this.state.zoom;
    return { x: this.state.x - hw, y: this.state.y - hh, width: hw * 2, height: hh * 2 };
  }

  fit(bounds: Rect | null, padding = 80): void {
    if (!bounds || bounds.width <= 0 || bounds.height <= 0) {
      this.state.x = 0;
      this.state.y = 0;
      this.state.zoom = 1;
      this.notify();
      return;
    }
    this.state.zoom = clamp(
      Math.min(
        (this.viewportW - padding) / bounds.width,
        (this.viewportH - padding) / bounds.height,
      ),
      this.minZoom,
      4,
    );
    this.state.x = bounds.x + bounds.width / 2;
    this.state.y = bounds.y + bounds.height / 2;
    this.notify();
  }
}
