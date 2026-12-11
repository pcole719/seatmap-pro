import type { Rect } from "../models";

export interface Guide {
  orient: "v" | "h";
  pos: number;
  from: number;
  to: number;
}

export interface SnapResult {
  dx: number;
  dy: number;
  guides: Guide[];
}

const xLines = (r: Rect): number[] => [r.x, r.x + r.width / 2, r.x + r.width];
const yLines = (r: Rect): number[] => [r.y, r.y + r.height / 2, r.y + r.height];

/**
 * Snap a moving bounding box to the edges/centers of nearby static boxes.
 * Returns the correcting delta (to be added to the drag offset) and up to two
 * alignment guides (one per axis) to draw. Pure and deterministic — testable.
 */
export function computeSnap(moving: Rect, statics: Rect[], threshold: number): SnapResult {
  const mx = xLines(moving);
  const my = yLines(moving);

  let bestX: { dist: number; delta: number; other: Rect } | null = null;
  let bestY: { dist: number; delta: number; other: Rect } | null = null;

  for (const st of statics) {
    for (const sx of xLines(st)) {
      for (const m of mx) {
        const dist = Math.abs(sx - m);
        if (dist <= threshold && (!bestX || dist < bestX.dist))
          bestX = { dist, delta: sx - m, other: st };
      }
    }
    for (const sy of yLines(st)) {
      for (const m of my) {
        const dist = Math.abs(sy - m);
        if (dist <= threshold && (!bestY || dist < bestY.dist))
          bestY = { dist, delta: sy - m, other: st };
      }
    }
  }

  const dx = bestX ? bestX.delta : 0;
  const dy = bestY ? bestY.delta : 0;
  const guides: Guide[] = [];

  if (bestX) {
    const snapped = { ...moving, x: moving.x + dx };
    const pos = // which snapped line coincides with the static line
      Math.abs(bestX.other.x - snapped.x) < 0.5
        ? snapped.x
        : Math.abs(bestX.other.x + bestX.other.width / 2 - (snapped.x + snapped.width / 2)) < 0.5
          ? snapped.x + snapped.width / 2
          : snapped.x + snapped.width;
    guides.push({
      orient: "v",
      pos,
      from: Math.min(snapped.y, bestX.other.y),
      to: Math.max(snapped.y + snapped.height, bestX.other.y + bestX.other.height),
    });
  }
  if (bestY) {
    const snapped = { ...moving, y: moving.y + dy };
    const pos =
      Math.abs(bestY.other.y - snapped.y) < 0.5
        ? snapped.y
        : Math.abs(bestY.other.y + bestY.other.height / 2 - (snapped.y + snapped.height / 2)) < 0.5
          ? snapped.y + snapped.height / 2
          : snapped.y + snapped.height;
    guides.push({
      orient: "h",
      pos,
      from: Math.min(snapped.x, bestY.other.x),
      to: Math.max(snapped.x + snapped.width, bestY.other.x + bestY.other.width),
    });
  }

  return { dx, dy, guides };
}
