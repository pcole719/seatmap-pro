import type { SeatNode, SeatmapDocument } from "../editor/models";
import { isSeat } from "../editor/models";
import type { Category } from "../editor/models/categories";
import type { SeatAvailability } from "./availability";

/**
 * The buyer's side of a seat: what the tooltip says and what the basket holds.
 *
 * Pure over the document so the tooltip, the basket and the tests all read the
 * same description. Two code paths describing one seat is how a tooltip ends up
 * quoting a price the basket disagrees with.
 */

/** How many seats one person may hold at once. */
export const MAX_BASKET = 10;

export interface SeatInfo {
  id: string;
  /** The seat's own label, e.g. "A12". */
  label: string;
  row: string;
  column: string;
  /** Name of the block that claims it, if any. */
  block: string | null;
  category: Category | null;
  price: number | null;
  accessible: boolean;
  obstructed: boolean;
  availability: SeatAvailability;
}

/**
 * Lookups a description needs, built once per document rather than per seat.
 *
 * `blockOf` is the reason this exists: finding a seat's block means scanning
 * every block's `nodeIds`, which is O(blocks × members) per seat and would be
 * run once per pointer move if the tooltip did it itself.
 */
export interface SeatLookup {
  blockOf: Map<string, string>;
  categories: Map<string, Category>;
}

export function buildLookup(doc: SeatmapDocument): SeatLookup {
  const blockOf = new Map<string, string>();
  for (const block of doc.blocks) {
    // A node belongs to at most one block, but a malformed import could claim
    // one twice; first claim wins, matching the capacity report.
    for (const id of block.nodeIds) if (!blockOf.has(id)) blockOf.set(id, block.name);
  }
  const categories = new Map((doc.categories ?? []).map((c) => [c.id, c]));
  return { blockOf, categories };
}

export function describeSeat(
  seat: SeatNode,
  availability: SeatAvailability,
  lookup: SeatLookup,
): SeatInfo {
  const category = seat.metadata.categoryId
    ? (lookup.categories.get(seat.metadata.categoryId) ?? null)
    : null;
  return {
    id: seat.id,
    label: seat.label,
    row: seat.row,
    column: seat.column,
    block: lookup.blockOf.get(seat.id) ?? null,
    category,
    price: category?.price ?? null,
    accessible: seat.metadata.accessible,
    obstructed: seat.metadata.obstructed === true,
    availability,
  };
}

export interface BasketSummary {
  lines: SeatInfo[];
  /** Sum of the priced lines. */
  total: number;
  /** False when no seat in the basket carries a price — hide the money then,
   *  rather than showing a confident 0.00 for a map that was never priced. */
  priced: boolean;
  full: boolean;
}

/**
 * The basket, in the order the seats were picked.
 *
 * Picking order is deliberate: it is the order the buyer chose, and reordering
 * it by row would quietly renumber what they think they are holding.
 */
export function summarise(
  doc: SeatmapDocument,
  picked: readonly string[],
  availability: ReadonlyMap<string, SeatAvailability>,
  lookup: SeatLookup,
): BasketSummary {
  const seats = new Map<string, SeatNode>();
  for (const node of doc.nodes) if (isSeat(node)) seats.set(node.id, node);

  const lines: SeatInfo[] = [];
  let total = 0;
  let priced = false;
  for (const id of picked) {
    const seat = seats.get(id);
    if (!seat) continue; // deleted underneath us
    const info = describeSeat(seat, availability.get(id) ?? "available", lookup);
    lines.push(info);
    if (info.price !== null) {
      total += info.price;
      priced = true;
    }
  }
  return { lines, total, priced, full: lines.length >= MAX_BASKET };
}

export type PickResult =
  { ok: true; picked: string[]; added: boolean } | { ok: false; reason: "unavailable" | "full" };

/**
 * Add or remove one seat.
 *
 * Removing is always allowed — including a seat that has since become
 * unavailable, which is the only way out of a basket that went stale.
 */
export function togglePick(
  picked: readonly string[],
  seatId: string,
  availability: SeatAvailability,
): PickResult {
  const at = picked.indexOf(seatId);
  if (at >= 0) {
    const next = picked.slice();
    next.splice(at, 1);
    return { ok: true, picked: next, added: false };
  }
  if (availability !== "available") return { ok: false, reason: "unavailable" };
  if (picked.length >= MAX_BASKET) return { ok: false, reason: "full" };
  return { ok: true, picked: [...picked, seatId], added: true };
}

/** The basket as text, for the clipboard. Tab-separated so it pastes into a
 *  spreadsheet as columns rather than one mangled cell. */
export function basketText(summary: BasketSummary): string {
  const rows = summary.lines.map((l) =>
    [l.block ?? "", `Row ${l.row}`, `Seat ${l.column}`, l.category?.name ?? "", l.price ?? ""].join(
      "\t",
    ),
  );
  return rows.join("\n");
}

/** Money, in the venue's implied currency. The document does not carry one, so
 *  this formats the number and leaves the symbol to the caller's context. */
export function formatPrice(value: number): string {
  return value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
