import type { Block, Point, Rect, SeatmapDocument } from "../editor/models";
import { isSeat } from "../editor/models";
import { blockAABB } from "../editor/models/geometry";
import { hiddenBlockIds } from "../editor/models/venue";
import { MAX_ZOOM } from "../editor/engine/Camera";
import type { SeatAvailability } from "./availability";

/**
 * Three ways to look at a venue.
 *
 * A seatmap is not one map at three sizes — it answers a different question at
 * each. Zoomed out, the question is "which part of the house do I want?", and
 * ten thousand two-pixel dots answer nothing. Closer in, it is "how full is
 * that section?". Only at the top zoom is it "that seat, please" — and only
 * there is a seat number legible enough to be worth drawing.
 *
 *   1 venue  — blocks only, each labelled with what it holds
 *   2 hall   — seats appear, coloured by availability, still unlabelled
 *   3 seats  — numbers legible, seats pickable, one block at a time
 */
export type ZoomLevel = 1 | 2 | 3;

/**
 * What separates the levels.
 *
 * Each boundary is the answer to "what fits on screen":
 *
 *   1 venue — the whole venue fits
 *   2 hall  — one section fits
 *   3 seats — you are inside a section, closer than it fits
 *
 * Defining them that way makes the model self-consistent. Selecting a section
 * fits that section, which by definition lands on level 2; fitting the venue
 * lands on level 1; and there is no arithmetic anywhere that can disagree with
 * what the buyer can see.
 *
 * The alternative — fixed zoom thresholds — is wrong for every venue but the
 * one it was tuned on. A stadium fits on screen at zoom 0.08 and a studio
 * theatre at zoom 3, so any fixed number pins one of them to the wrong level
 * forever.
 */

/** Margin left around a section when it is fitted: 5% of the viewport a side. */
export const HALL_FIT_MARGIN = 0.05;

/** How far past a fitting zoom still counts as looking at the whole thing. */
export const OVERVIEW_SLACK = 1.15;

/** How far inside a section the seat level sits. */
export const SEAT_LEVEL_FACTOR = 2.2;

/** Both match `Camera.fit`, so "the venue fits" means what it means there. */
export const FIT_PADDING = 80;
export const MAX_FIT_ZOOM = 4;

/**
 * The fallback boundary for a venue with no sections at all.
 *
 * With no section to fit there is no level 2 to define, so loose seats fall
 * back to the older question: is a seat big enough to click?
 */
export const SEAT_PX_SEATS = 34;

/** Fallback when a document has no seats to measure. */
const DEFAULT_SEAT_SIZE = 24;

/**
 * The size of a typical seat in this venue, in world units.
 *
 * The median rather than the mean: one enormous accessible bay or a stray
 * mis-sized seat should not move the thresholds for the other nine thousand.
 */
export function typicalSeatSize(doc: SeatmapDocument): number {
  const sizes: number[] = [];
  for (const node of doc.nodes) if (isSeat(node)) sizes.push(Math.min(node.width, node.height));
  if (!sizes.length) return DEFAULT_SEAT_SIZE;
  sizes.sort((a, b) => a - b);
  return sizes[sizes.length >> 1] || DEFAULT_SEAT_SIZE;
}

/** Everything the level rule needs to know about the current view. */
export interface LevelContext {
  seatSize: number;
  /** The whole document's bounds, or null for an empty venue. */
  venue: Rect | null;
  /**
   * The section the levels are measured against — the one selected, or failing
   * that the one the camera is over. Null when the venue has no sections.
   */
  block: Rect | null;
  viewportW: number;
  viewportH: number;
}

/**
 * The zoom at which the venue exactly fills the viewport.
 *
 * Capped at `MAX_FIT_ZOOM` the way `Camera.fit` caps it, so a venue smaller
 * than the screen does not report a fitting zoom the camera will never adopt —
 * which would leave every level above the first unreachable.
 */
export function fitZoom(venue: Rect | null, viewportW: number, viewportH: number): number | null {
  if (!venue || venue.width <= 0 || venue.height <= 0) return null;
  const z = Math.min(
    (viewportW - FIT_PADDING) / venue.width,
    (viewportH - FIT_PADDING) / venue.height,
  );
  if (!Number.isFinite(z) || z <= 0) return null;
  return Math.min(z, MAX_FIT_ZOOM);
}

/**
 * The zoom at which one section fills the viewport, leaving a margin.
 *
 * The margin is a **fraction of the viewport**, not a fixed number of pixels:
 * a section fitted on a phone and the same section fitted on a desktop should
 * be framed alike, and 80px of slack is generous on one and most of the screen
 * on the other. `HALL_FIT_MARGIN` is applied to each side, so the section is
 * drawn across 90% of the width and 90% of the height.
 *
 * Capped at the camera's own ceiling rather than `MAX_FIT_ZOOM`: a small
 * section legitimately fits at a much closer zoom than a whole venue ever does.
 */
export function fitZoomWithin(
  bounds: Rect | null,
  viewportW: number,
  viewportH: number,
  margin = HALL_FIT_MARGIN,
  maxZoom = MAX_ZOOM,
): number | null {
  if (!bounds || bounds.width <= 0 || bounds.height <= 0) return null;
  const usable = 1 - margin * 2;
  const z = Math.min((viewportW * usable) / bounds.width, (viewportH * usable) / bounds.height);
  if (!Number.isFinite(z) || z <= 0) return null;
  return Math.min(z, maxZoom);
}

export function levelForZoom(zoom: number, ctx: LevelContext): ZoomLevel {
  const venue = fitZoom(ctx.venue, ctx.viewportW, ctx.viewportH);
  // The wider view wins the tie. On a venue small enough that the whole house
  // and one section fit at the same zoom, "you are looking at the whole house"
  // is the truer statement, and zooming in at all leaves it.
  if (venue !== null && zoom <= venue * OVERVIEW_SLACK) return 1;

  const hall = fitZoomWithin(ctx.block, ctx.viewportW, ctx.viewportH);
  if (hall === null) {
    // No sections to fit: fall back to whether a seat is big enough to click.
    return zoom * ctx.seatSize >= SEAT_PX_SEATS ? 3 : 2;
  }
  return zoom <= hall * OVERVIEW_SLACK ? 2 : 3;
}

/** A zoom that lands squarely inside a level. */
export function zoomForLevel(level: ZoomLevel, ctx: LevelContext): number {
  const venue = fitZoom(ctx.venue, ctx.viewportW, ctx.viewportH) ?? 1;
  if (level === 1) return venue;

  const hall = fitZoomWithin(ctx.block, ctx.viewportW, ctx.viewportH);
  if (hall === null) {
    // Same fallback as the level rule, so the two cannot disagree.
    const seats = SEAT_PX_SEATS / (ctx.seatSize || DEFAULT_SEAT_SIZE);
    const past = venue * (OVERVIEW_SLACK + 0.2);
    if (level === 3) return Math.max(seats * 1.3, past);
    const upper = seats * 0.85;
    return upper > past ? (past + upper) / 2 : past;
  }

  // Selecting a section fits that section — the whole point of the level.
  if (level === 2) return hall;
  return hall * SEAT_LEVEL_FACTOR;
}

export interface BlockSummary {
  block: Block;
  bounds: Rect;
  /** Every seat the block claims. */
  seats: number;
  /** Seats still on sale — what is left to choose from. */
  available: number;
  /** Seats from this block already in the basket. */
  picked: number;
}

/**
 * What each block holds, for the venue-level overlay.
 *
 * One pass over the seats rather than one pass per block: a venue with forty
 * sections and ten thousand seats would otherwise be four hundred thousand
 * membership tests every time the basket changed.
 */
export function blockSummaries(
  doc: SeatmapDocument,
  availability: ReadonlyMap<string, SeatAvailability>,
  picked: ReadonlySet<string>,
  activeFloorId: string | null = null,
): BlockSummary[] {
  const hidden = hiddenBlockIds(doc, activeFloorId);
  const owner = new Map<string, string>();
  for (const block of doc.blocks) {
    for (const id of block.nodeIds) if (!owner.has(id)) owner.set(id, block.id);
  }

  const seats = new Map<string, number>();
  const free = new Map<string, number>();
  const held = new Map<string, number>();
  const bump = (map: Map<string, number>, key: string): void => {
    map.set(key, (map.get(key) ?? 0) + 1);
  };

  for (const node of doc.nodes) {
    if (!isSeat(node)) continue;
    const blockId = owner.get(node.id);
    if (!blockId) continue;
    bump(seats, blockId);
    if ((availability.get(node.id) ?? "available") === "available") bump(free, blockId);
    if (picked.has(node.id)) bump(held, blockId);
  }

  return doc.blocks
    .filter((b) => b.visible && !hidden.has(b.id))
    .map((block) => ({
      block,
      bounds: blockAABB(block),
      seats: seats.get(block.id) ?? 0,
      available: free.get(block.id) ?? 0,
      picked: held.get(block.id) ?? 0,
    }));
}

/**
 * The block containing a world point, topmost first.
 *
 * Takes the blocks rather than the document so the caller decides which ones
 * exist: at the seat level that is the whole venue, and with a floor active it
 * is only that floor's. A hidden floor must be invisible to navigation as well
 * as to the eye.
 */
export function blockAtPoint(blocks: readonly Block[], p: Point): Block | null {
  for (let i = blocks.length - 1; i >= 0; i--) {
    const b = blocks[i];
    if (!b.visible) continue;
    const r = blockAABB(b);
    if (p.x >= r.x && p.x <= r.x + r.width && p.y >= r.y && p.y <= r.y + r.height) return b;
  }
  return null;
}

/**
 * The block to work in, given where the camera is looking.
 *
 * Falls back to the nearest block by centre distance, because crossing into the
 * seat level while looking at an aisle should still put you somewhere rather
 * than nowhere.
 */
export function blockNear(blocks: readonly Block[], p: Point): Block | null {
  const hit = blockAtPoint(blocks, p);
  if (hit) return hit;
  let best: Block | null = null;
  let bestDistance = Infinity;
  for (const b of blocks) {
    if (!b.visible) continue;
    const d = Math.hypot(b.x - p.x, b.y - p.y);
    if (d < bestDistance) {
      bestDistance = d;
      best = b;
    }
  }
  return best;
}

/** Room left around a block before the camera is stopped. */
export const BLOCK_PADDING = 60;

/**
 * Keep the camera inside one block.
 *
 * At the seat level the buyer is choosing *within* a section, so drifting into
 * the next one — where the numbering restarts and the prices differ — is a way
 * to pick the wrong seat while feeling certain. When the block is smaller than
 * the viewport the axis is simply centred: clamping something that already fits
 * would jitter it against the edges.
 */
export function clampToBounds(bounds: Rect, camera: Point, halfW: number, halfH: number): Point {
  const padded = {
    x: bounds.x - BLOCK_PADDING,
    y: bounds.y - BLOCK_PADDING,
    width: bounds.width + BLOCK_PADDING * 2,
    height: bounds.height + BLOCK_PADDING * 2,
  };
  const clampAxis = (value: number, min: number, size: number, half: number): number => {
    // Two cases, and in both the rule is the same: the block and the viewport
    // must overlap completely along this axis. When the block is the larger,
    // the viewport stays inside it; when the block fits, it stays inside the
    // viewport. Snapping a block that already fits to the centre would yank the
    // view out from under someone who had only nudged it.
    if (size <= half * 2) return Math.min(Math.max(value, min + size - half), min + half);
    return Math.min(Math.max(value, min + half), min + size - half);
  };
  return {
    x: clampAxis(camera.x, padded.x, padded.width, halfW),
    y: clampAxis(camera.y, padded.y, padded.height, halfH),
  };
}

export interface Projection {
  scale: number;
  offsetX: number;
  offsetY: number;
}

/**
 * Fit a world rectangle into a box, centred.
 *
 * The mini-map's transform. Centred rather than corner-pinned so a wide house
 * and a deep one both sit in the middle of the box, and pure so it can be
 * checked without a DOM.
 */
export function fitProjection(
  bounds: Rect | null,
  width: number,
  height: number,
  pad = 8,
): Projection | null {
  if (!bounds || bounds.width <= 0 || bounds.height <= 0) return null;
  const scale = Math.min((width - pad * 2) / bounds.width, (height - pad * 2) / bounds.height);
  if (!Number.isFinite(scale) || scale <= 0) return null;
  return {
    scale,
    offsetX: width / 2 - (bounds.x + bounds.width / 2) * scale,
    offsetY: height / 2 - (bounds.y + bounds.height / 2) * scale,
  };
}
