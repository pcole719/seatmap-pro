import type { Point } from "../models";

/**
 * Where the seats of a row sit.
 *
 * This is the spike's answer (T4.1): a row is a *path* plus a count, not a bag
 * of seats that happen to share a `rowId` string. Everything the venue gap
 * needs — curved rows, the row tool, renumbering — reduces to "walk this path
 * and place N seats along it", so that is the one operation worth getting right
 * and the one thing that must stay pure and testable.
 *
 * A row is defined by two endpoints and a **sagitta**: the perpendicular
 * distance from the chord's midpoint to the arc at its deepest. Zero is a
 * straight line. Positive bows to the left of `start → end`, negative to the
 * right. Sagitta is used rather than a radius or an angle because it is the
 * measurement a person can see and drag — the depth of the bow — and it stays
 * finite as the curve flattens, where a radius runs off to infinity.
 */

export interface RowPath {
  start: Point;
  end: Point;
  /** Bow depth at the midpoint. 0 is straight. */
  sagitta: number;
}

export interface SeatPlacement {
  x: number;
  y: number;
  /** Facing, in radians: the outward normal of the path at that point. */
  rotation: number;
}

/** Below this the arc maths is numerically useless and a line is the truth. */
const FLAT = 1e-9;

export interface ArcGeometry {
  centre: Point;
  radius: number;
  /** Angle of `start`, measured from the centre. */
  startAngle: number;
  /** Signed sweep from `start` to `end`; negative sweeps clockwise. */
  sweep: number;
}

/**
 * The circle through both endpoints with the given bow depth.
 *
 * Returns null when the row is straight (or degenerate), which callers treat as
 * the line case rather than as an error.
 */
export function arcOf(path: RowPath): ArcGeometry | null {
  const dx = path.end.x - path.start.x;
  const dy = path.end.y - path.start.y;
  const chord = Math.hypot(dx, dy);
  if (chord < FLAT || Math.abs(path.sagitta) < FLAT) return null;

  const half = chord / 2;
  const s = path.sagitta;
  // r = (h² + s²) / 2s — standard sagitta relation, signed with s.
  const radius = (half * half + s * s) / (2 * s);

  const midX = (path.start.x + path.end.x) / 2;
  const midY = (path.start.y + path.end.y) / 2;
  // Left-hand normal of start → end.
  const nx = -dy / chord;
  const ny = dx / chord;
  // The centre sits at distance (r − s) back along the normal from the midpoint.
  const centre: Point = { x: midX + nx * (s - radius), y: midY + ny * (s - radius) };

  const startAngle = Math.atan2(path.start.y - centre.y, path.start.x - centre.x);
  const endAngle = Math.atan2(path.end.y - centre.y, path.end.x - centre.x);

  // Choose the sweep that bows the way the sagitta asks for.
  let sweep = endAngle - startAngle;
  while (sweep <= -Math.PI) sweep += Math.PI * 2;
  while (sweep > Math.PI) sweep -= Math.PI * 2;
  if (Math.abs(s) > half) {
    // A bow deeper than half the chord is a major arc — the short way round is
    // not the curve the user drew.
    sweep = sweep >= 0 ? sweep - Math.PI * 2 : sweep + Math.PI * 2;
  }

  return { centre, radius: Math.abs(radius), startAngle, sweep };
}

/** Total length a row occupies: the chord, or the arc when it is bowed. */
export function pathLength(path: RowPath): number {
  const arc = arcOf(path);
  if (!arc) return Math.hypot(path.end.x - path.start.x, path.end.y - path.start.y);
  return Math.abs(arc.sweep) * arc.radius;
}

/**
 * A point at fraction `t` (0 → 1) along the path, with the outward facing.
 *
 * `t` is fraction of *path length*, so seats stay evenly spaced along a curve
 * rather than bunching toward the ends the way an even split of the chord does.
 */
export function pointAt(path: RowPath, t: number): SeatPlacement {
  const arc = arcOf(path);
  if (!arc) {
    const dx = path.end.x - path.start.x;
    const dy = path.end.y - path.start.y;
    return {
      x: path.start.x + dx * t,
      y: path.start.y + dy * t,
      // Facing is the left normal of the direction of travel.
      rotation: Math.atan2(dy, dx) - Math.PI / 2,
    };
  }
  const angle = arc.startAngle + arc.sweep * t;
  return {
    x: arc.centre.x + Math.cos(angle) * arc.radius,
    y: arc.centre.y + Math.sin(angle) * arc.radius,
    // Radially outward from the centre — every seat in an arc faces the middle.
    rotation: angle,
  };
}

/**
 * Placements for `count` seats along the path.
 *
 * Seats sit **on** the path: the first at `start`, the last at `end`, the rest
 * evenly between. That is what someone dragging a row expects — they drag from
 * the first seat to the last — and it is what makes `pathForCount` exact: a path
 * built for N seats at spacing S puts neighbours exactly S apart.
 *
 * `stagger` shifts the whole row along its own direction by that fraction of
 * **one gap**, which is how alternate rows are offset in an auditorium so
 * nobody sits directly behind the head in front. A staggered row deliberately
 * overhangs its path by half a seat rather than bunching at the ends, so the
 * offset is not clamped; pass 0…1.
 */
export function placeSeats(path: RowPath, count: number, stagger = 0): SeatPlacement[] {
  if (count <= 0) return [];
  // One seat has no gap to divide, so it takes the head of the path.
  if (count === 1) return [pointAt(path, 0)];

  const out: SeatPlacement[] = [];
  const gap = 1 / (count - 1);
  const offset = stagger * gap;
  for (let i = 0; i < count; i++) out.push(pointAt(path, i * gap + offset));
  return out;
}

/**
 * A path that fits `count` seats at `spacing` apart, centred on `start → end`.
 *
 * The row tool works the other way round from `placeSeats`: a person says how
 * many seats and how far apart, and the path has to accommodate them.
 */
export function pathForCount(
  start: Point,
  direction: number,
  count: number,
  spacing: number,
  sagitta = 0,
): RowPath {
  const length = Math.max(0, count - 1) * spacing;
  return {
    start,
    end: { x: start.x + Math.cos(direction) * length, y: start.y + Math.sin(direction) * length },
    sagitta,
  };
}
