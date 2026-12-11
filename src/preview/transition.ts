/**
 * Moving the camera from one view to another, over time.
 *
 * A jump between zoom levels is disorienting in a way a jump between seats is
 * not: the whole map changes scale at once, and there is nothing left on screen
 * to tell you which part of it you are now looking at. Animating the move keeps
 * that thread — the section you clicked grows into the section you are in.
 *
 * Pure, so the maths can be checked without a canvas or a clock.
 */
export interface CameraPose {
  x: number;
  y: number;
  zoom: number;
}

/** Long enough to follow, short enough not to be in the way. */
export const TRANSITION_MS = 420;

/**
 * Stepping between neighbouring seats with the arrow keys.
 *
 * Much shorter: these come one after another as fast as the key repeats, and a
 * full-length animation would leave the camera permanently behind the cursor.
 */
export const SEAT_STEP_MS = 160;

/** Slow out of the old view, slow into the new one. */
export function easeInOutCubic(t: number): number {
  const c = Math.min(1, Math.max(0, t));
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

/**
 * A pose part-way between two others.
 *
 * **Zoom is interpolated geometrically, position linearly.** Zoom is a ratio,
 * not a distance: half-way between 0.1 and 4 is 0.63, not 2.05. Interpolating
 * it linearly spends nearly the whole animation at the far end of the range and
 * reads as a lurch followed by a crawl, while a constant ratio per frame is the
 * even, continuous zoom people expect.
 *
 * `t` is expected already eased; easing is the caller's to choose.
 */
export function interpolatePose(from: CameraPose, to: CameraPose, t: number): CameraPose {
  const c = Math.min(1, Math.max(0, t));
  // A non-positive zoom has no logarithm and no meaning; fall back to the
  // linear reading rather than producing NaN for the rest of the flight.
  const zoom =
    from.zoom > 0 && to.zoom > 0
      ? from.zoom * Math.pow(to.zoom / from.zoom, c)
      : from.zoom + (to.zoom - from.zoom) * c;
  return {
    x: from.x + (to.x - from.x) * c,
    y: from.y + (to.y - from.y) * c,
    zoom,
  };
}

/** How far through a transition a given elapsed time is. */
export function progress(elapsed: number, duration: number): number {
  if (duration <= 0) return 1;
  return Math.min(1, Math.max(0, elapsed / duration));
}

/** True when two poses are near enough that animating between them is noise. */
export function samePose(a: CameraPose, b: CameraPose): boolean {
  return (
    Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5 && Math.abs(a.zoom / b.zoom - 1) < 0.005
  );
}

/**
 * Whether this viewer has asked for less movement.
 *
 * Honoured by jumping straight to the destination. Motion of this size is a
 * common migraine and vestibular trigger, and the transition is a courtesy —
 * nothing about the picker depends on it.
 */
export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
