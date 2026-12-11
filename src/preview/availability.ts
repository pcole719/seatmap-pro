import type { SeatNode, SeatmapDocument } from "../editor/models";
import { isSeat } from "../editor/models";

/**
 * What a ticket buyer sees, as opposed to what the editor stores.
 *
 * The editor's `SeatStatus` is an authoring vocabulary — `locked` means "do not
 * move this", `disabled` means "not part of the sale". A buyer only needs three
 * answers: you can have it, someone else has it, or it is not for sale. Folding
 * the editor's four statuses and four metadata flags down to these three is the
 * whole job of this module.
 */
export type SeatAvailability = "available" | "reserved" | "unavailable";

/** The share of seats the preview shows as taken. */
export const PREVIEW_UNAVAILABLE_RATIO = 0.15;

/** Changing this reshuffles which seats the preview marks. */
export const DEFAULT_SEED = "seatmap-preview";

export interface AvailabilityOptions {
  /** Fraction of all seats that should end up not available. */
  ratio?: number;
  /** Any string; the same seed always marks the same seats. */
  seed?: string;
}

/**
 * FNV-1a, 32-bit.
 *
 * Any stable hash would do. What matters is that it is *deterministic*: a
 * seat's fate must not change between two repaints of the same map, or the
 * preview would flicker seats in and out of stock while someone reads it.
 */
function hash32(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * What the document itself says about a seat, before the preview invents
 * anything. Returns `null` when the document has no opinion and the seat is
 * therefore a candidate for the synthetic fill.
 */
function statedAvailability(seat: SeatNode): SeatAvailability | null {
  // Killed and disabled are stronger than held: the seat is not merely spoken
  // for, it is not sellable at all.
  if (seat.metadata.killed || seat.status === "disabled") return "unavailable";
  if (seat.status === "sold" || seat.status === "locked" || seat.metadata.held) return "reserved";
  return null;
}

/**
 * Decide, for every seat, what a buyer would see.
 *
 * The document's own truth always wins — a seat the venue marked sold is sold,
 * and the preview never sells it. The synthetic 15% is drawn only from what is
 * left, and it *counts what is already taken* toward the target, so a map that
 * already has a fifth of its seats sold is not pushed to a third.
 *
 * Returns a map rather than mutating the document: a preview that could damage
 * the venue it is previewing would be a bad trade for a demo.
 */
export function buildAvailability(
  doc: SeatmapDocument,
  options: AvailabilityOptions = {},
): Map<string, SeatAvailability> {
  const ratio = Math.min(1, Math.max(0, options.ratio ?? PREVIEW_UNAVAILABLE_RATIO));
  const seed = options.seed ?? DEFAULT_SEED;

  const out = new Map<string, SeatAvailability>();
  const candidates: { id: string; h: number }[] = [];
  let total = 0;
  let taken = 0;

  for (const node of doc.nodes) {
    if (!isSeat(node)) continue;
    total += 1;
    const stated = statedAvailability(node);
    if (stated) {
      out.set(node.id, stated);
      taken += 1;
      continue;
    }
    out.set(node.id, "available");
    candidates.push({ id: node.id, h: hash32(`${seed}:${node.id}`) });
  }

  const target = Math.round(total * ratio);
  const need = Math.min(candidates.length, Math.max(0, target - taken));
  if (need === 0) return out;

  // Rank by hash and take the head. Thresholding each seat independently would
  // give 15% only on average — on a 40-seat room that is a visible lie.
  // Ties break on id so the order is total, not merely mostly-ordered.
  candidates.sort((a, b) => a.h - b.h || (a.id < b.id ? -1 : 1));
  for (let i = 0; i < need; i++) {
    const { id, h } = candidates[i];
    // Roughly two thirds reserved, one third not for sale. A room where every
    // taken seat is greyed out the same way reads as broken rather than busy.
    out.set(id, h % 3 === 0 ? "unavailable" : "reserved");
  }
  return out;
}

export interface AvailabilityTally {
  total: number;
  available: number;
  reserved: number;
  unavailable: number;
}

export function tallyAvailability(map: ReadonlyMap<string, SeatAvailability>): AvailabilityTally {
  const tally: AvailabilityTally = { total: 0, available: 0, reserved: 0, unavailable: 0 };
  for (const value of map.values()) {
    tally.total += 1;
    tally[value] += 1;
  }
  return tally;
}
