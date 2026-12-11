import type { Point, SeatNode, SeatmapDocument } from "../editor/models";
import { isSeat } from "../editor/models";
import type { SpatialIndex } from "../editor/engine/SpatialIndex";
import { hitNode, hitTolerance } from "../editor/models/geometry";

/**
 * Choosing which seats a price applies to.
 *
 * Pure, and separate from the engine that drives it, because the interesting
 * part is a sampling question rather than a pointer question: a fast drag at
 * 60fps moves the cursor tens of pixels between frames, and a picker that only
 * tests the pointer's current position skips every seat in between.
 */

/** How selections combine. Add is the default; a modifier removes. */
export type PaintMode = "add" | "remove";

/**
 * Seats under a straight run of the pointer.
 *
 * **Sampled along the segment between the last two pointer positions**, not at
 * the pointer alone. The buyer of this feature is someone dragging quickly
 * across a stand; at 60fps that drag can cover a hundred pixels a frame, and
 * sampling only the endpoint leaves a dotted line of missed seats behind it.
 *
 * The step is a fraction of a seat, so no seat can fall between two samples.
 */
export function seatsAlong(
  index: SpatialIndex,
  from: Point,
  to: Point,
  zoom: number,
  seatSize: number,
): string[] {
  const distance = Math.hypot(to.x - from.x, to.y - from.y);
  const step = Math.max(1, seatSize * 0.4);
  const samples = Math.max(1, Math.ceil(distance / step));
  const slack = hitTolerance(zoom);

  const found = new Set<string>();
  for (let i = 0; i <= samples; i++) {
    const t = samples === 0 ? 0 : i / samples;
    const p = { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
    for (const n of index.queryPoint(p)) {
      if (!n.visible || !isSeat(n)) continue;
      if (hitNode(n, p, slack)) found.add(n.id);
    }
  }
  return [...found];
}

/** Every seat a block claims. */
export function seatsInBlock(doc: SeatmapDocument, blockId: string): string[] {
  const block = doc.blocks.find((b) => b.id === blockId);
  if (!block) return [];
  const members = new Set(block.nodeIds);
  return doc.nodes.filter((n) => isSeat(n) && members.has(n.id)).map((n) => n.id);
}

/**
 * Every seat sharing a row, or a column.
 *
 * Deliberately by `rowId`/`columnId` rather than by geometry, and deliberately
 * the same rule the editor's own `selectRow` uses: two answers to "what is in
 * this row" is one answer too many.
 */
export function seatsInRow(doc: SeatmapDocument, rowId: string): string[] {
  return doc.nodes.filter((n) => isSeat(n) && n.rowId === rowId).map((n) => n.id);
}

export function seatsInColumn(doc: SeatmapDocument, columnId: string): string[] {
  return doc.nodes.filter((n) => isSeat(n) && n.columnId === columnId).map((n) => n.id);
}

/**
 * Fold a gesture's result into the running selection.
 *
 * **Additive across gestures.** A block, then two rows, then a hand-painted
 * patch is one selection; replacing on each gesture would make a mixed
 * selection impossible to build, which is most of what pricing a real venue
 * involves.
 */
export function applyGesture(
  current: Set<string>,
  ids: readonly string[],
  mode: PaintMode,
): Set<string> {
  const next = new Set(current);
  for (const id of ids) {
    if (mode === "remove") next.delete(id);
    else next.add(id);
  }
  return next;
}

/** The typical seat size in world units, for choosing a sampling step. */
export function seatScale(doc: SeatmapDocument): number {
  for (const n of doc.nodes) if (isSeat(n)) return Math.min(n.width, n.height);
  return 24;
}

/** Seats by id, for the summary the React layer shows after a commit. */
export function seatsById(doc: SeatmapDocument): Map<string, SeatNode> {
  const out = new Map<string, SeatNode>();
  for (const n of doc.nodes) if (isSeat(n)) out.set(n.id, n);
  return out;
}

/**
 * The row and column handles a block offers.
 *
 * The pricing view draws these itself rather than reusing the block's own edge
 * labels, because here they are not decoration — they are the targets you click
 * to price a whole row. They therefore appear whatever the block's layout says,
 * and they carry the lane's **id**, which is what the selection needs and what
 * a drawn label does not have.
 */
export interface LaneHandle {
  kind: "row" | "column";
  /** `rowId` or `columnId`. */
  id: string;
  text: string;
  x: number;
  y: number;
}

/** Gap between a block's edge and its handles, in world units. */
export const HANDLE_GAP = 14;

export function laneHandles(doc: SeatmapDocument, blockId: string): LaneHandle[] {
  const block = doc.blocks.find((b) => b.id === blockId);
  if (!block) return [];
  const members = new Set(block.nodeIds);
  const seats = doc.nodes.filter((n): n is SeatNode => isSeat(n) && members.has(n.id));
  if (!seats.length) return [];

  const rows = new Map<string, { text: string; total: number; count: number }>();
  const columns = new Map<string, { text: string; total: number; count: number }>();
  for (const seat of seats) {
    const row = rows.get(seat.rowId);
    if (row) {
      row.total += seat.y;
      row.count += 1;
    } else rows.set(seat.rowId, { text: seat.row, total: seat.y, count: 1 });

    const column = columns.get(seat.columnId);
    if (column) {
      column.total += seat.x;
      column.count += 1;
    } else columns.set(seat.columnId, { text: seat.column, total: seat.x, count: 1 });
  }

  const left = block.x - block.width / 2 - HANDLE_GAP;
  const top = block.y - block.height / 2 - HANDLE_GAP;
  const out: LaneHandle[] = [];
  for (const [id, r] of rows) {
    out.push({ kind: "row", id, text: r.text, x: left, y: r.total / r.count });
  }
  for (const [id, c] of columns) {
    out.push({ kind: "column", id, text: c.text, x: c.total / c.count, y: top });
  }
  return out;
}

/** Half-width of a handle's hit box, in world units. */
export const HANDLE_RADIUS = 9;

/** The handle under a world point, if any. */
export function handleAt(handles: readonly LaneHandle[], p: Point): LaneHandle | null {
  for (const h of handles) {
    if (Math.abs(p.x - h.x) <= HANDLE_RADIUS && Math.abs(p.y - h.y) <= HANDLE_RADIUS) return h;
  }
  return null;
}
