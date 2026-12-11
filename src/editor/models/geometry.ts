import type { AnyNode, Block, CanvasNode, Point, Rect } from "./index";

/** Half-extents of a node. Extents are the size; there is no scale factor. */
export function halfExtents(n: CanvasNode): { hw: number; hh: number } {
  return { hw: n.width / 2, hh: n.height / 2 };
}

/** World-space AABB of a single node (ignores rotation for the cheap path). */
export function nodeAABB(n: CanvasNode): Rect {
  const { hw, hh } = halfExtents(n);
  // account for rotation by taking the rotated bounding box
  const cos = Math.abs(Math.cos(n.rotation));
  const sin = Math.abs(Math.sin(n.rotation));
  const ew = hw * cos + hh * sin;
  const eh = hw * sin + hh * cos;
  return { x: n.x - ew, y: n.y - eh, width: ew * 2, height: eh * 2 };
}

/** Smallest rect containing all of them, or null when there are none. */
export function unionRects(rects: readonly Rect[]): Rect | null {
  if (!rects.length) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const r of rects) {
    minX = Math.min(minX, r.x);
    minY = Math.min(minY, r.y);
    maxX = Math.max(maxX, r.x + r.width);
    maxY = Math.max(maxY, r.y + r.height);
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

/** Combined AABB of a set of nodes (world). Returns null if empty. */
export function boundsOf(nodes: CanvasNode[]): Rect | null {
  return unionRects(nodes.map(nodeAABB));
}

/**
 * Everything in the document, for "fit to content".
 *
 * Uses `nodeAABB`, not the raw extents — a rotated or scaled node occupies more
 * space than `width`/`height` say, and fitting to the raw box clips it at the
 * viewport edge.
 */
export function documentBounds(
  nodes: readonly CanvasNode[],
  blocks: readonly Block[],
): Rect | null {
  const rects: Rect[] = nodes.map(nodeAABB);
  for (const b of blocks) rects.push(blockAABB(b));
  return unionRects(rects);
}

export function blockAABB(b: Block): Rect {
  return { x: b.x - b.width / 2, y: b.y - b.height / 2, width: b.width, height: b.height };
}

export function rectsIntersect(a: Rect, b: Rect): boolean {
  return !(
    a.x + a.width < b.x ||
    b.x + b.width < a.x ||
    a.y + a.height < b.y ||
    b.y + b.height < a.y
  );
}

export function rectContainsPoint(r: Rect, p: Point): boolean {
  return p.x >= r.x && p.x <= r.x + r.width && p.y >= r.y && p.y <= r.y + r.height;
}

/** Transform a world point into a node's local (unrotated) frame. */
export function worldToLocal(n: CanvasNode, p: Point): Point {
  const dx = p.x - n.x;
  const dy = p.y - n.y;
  const cos = Math.cos(-n.rotation);
  const sin = Math.sin(-n.rotation);
  const rx = dx * cos - dy * sin;
  const ry = dx * sin + dy * cos;
  return { x: rx, y: ry };
}

/**
 * Precise hit test respecting shape and rotation.
 *
 * `tolerance` is a world-space slack added to the target, and callers derive it
 * from the zoom: an 18px seat at 10% zoom is a two-pixel target on screen, and
 * asking someone to hit that exactly is not a hit test, it is a dexterity game.
 */
export function hitNode(n: AnyNode, p: Point, tolerance = 0): boolean {
  const local = worldToLocal(n, p);
  const hw = n.width / 2 + tolerance;
  const hh = n.height / 2 + tolerance;
  if (n.type === "seat" && n.shape === "circle") {
    const rx = local.x / hw;
    const ry = local.y / hh;
    return rx * rx + ry * ry <= 1;
  }
  return Math.abs(local.x) <= hw && Math.abs(local.y) <= hh;
}

/**
 * World-space slack for a pointer at a given zoom, so the clickable target
 * never shrinks below roughly a finger-width on screen. Zero at 1:1 and above —
 * a seat drawn at full size needs no help.
 */
export const HIT_SLACK_PX = 4;
export function hitTolerance(zoom: number): number {
  if (!(zoom > 0) || zoom >= 1) return 0;
  return HIT_SLACK_PX / zoom - HIT_SLACK_PX;
}
