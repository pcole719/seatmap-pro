import type { SeatNode } from "../models";
import { placeSeats } from "./geometry";
import { facesCentre, mirror, rowPath } from "../blocks/transform";
import { ROW_LETTERS, blockNumbers, seatNumbers } from "./numbering";
import type { RowsSpec } from "./spec";

/**
 * Changing the size of a bank without rebuilding it.
 *
 * `generateRows` was one-way: it produced seats and forgot how, so the only way
 * to go from twelve rows to fourteen was to delete the bank and draw it again —
 * losing every seat's id, and with the ids every status, category, price and
 * hand-nudged position that had been set on them.
 *
 * This returns a **diff** instead: which seats survive and where they move to,
 * which are new, and which go. Surviving seats keep their ids, so everything
 * hung off them survives too.
 */

/** One seat's place in a freshly computed bank. */
export interface SeatPlacement {
  x: number;
  y: number;
  rotation: number;
  row: string;
  column: string;
  label: string;
}

export interface RowPlacement {
  /** Human-facing row name, e.g. "C". */
  name: string;
  seats: SeatPlacement[];
}

/**
 * Where every seat in a bank goes, given its recipe.
 *
 * Extracted from `generateRows` so that generating and resizing compute
 * positions through the same code. Two placement routines for one bank is how
 * a resized row ends up a pixel out from a fresh one.
 */
export function bankPlacements(spec: RowsSpec): RowPlacement[] {
  const rowCount = Math.max(0, Math.floor(spec.rows));
  const perRow = Math.max(0, Math.floor(spec.seatsPerRow));
  if (!rowCount || !perRow) return [];

  const rowLabels = seatNumbers(spec.rowNumbering ?? ROW_LETTERS, rowCount);
  const seatLabels = blockNumbers(
    spec.seatNumbering ?? { ...ROW_LETTERS, mode: "numeric", skip: [] },
    new Array<number>(rowCount).fill(perRow),
  );

  const facing = facesCentre(spec);
  const rows: RowPlacement[] = [];
  for (let r = 0; r < rowCount; r++) {
    // The row's path is entirely the shape's business — straight, bowed,
    // widened toward the back — so this loop never learns about any of them.
    const path = rowPath(spec, r, perRow);
    const offset = spec.stagger && r % 2 === 1 ? 0.5 : 0;
    const places = placeSeats(path, perRow, offset);

    rows.push({
      name: rowLabels[r],
      seats: places.map((place, c) => ({
        x: place.x,
        y: place.y,
        rotation: facing ? place.rotation : 0,
        row: rowLabels[r],
        column: seatLabels[r][c],
        label: rowLabels[r] + seatLabels[r][c],
      })),
    });
  }
  return applyFlips(rows, spec);
}

/**
 * Mirror the bank, and reverse the numbering with it.
 *
 * Both halves matter. A mirror that leaves seat 1 on the wrong side is a mirror
 * nobody can use: the point of flipping a stand is that the map still reads
 * correctly for the audience sitting in it.
 *
 * Positions are mirrored about the bank's own centre and the array is then
 * reversed, so index 0 is still the left-hand (or front) end and the labels —
 * assigned before the mirror — now run the other way. Doing both makes the
 * operation an involution: applying it twice is the identity, in position and
 * in numbering alike.
 */
function applyFlips(rows: RowPlacement[], spec: RowsSpec): RowPlacement[] {
  if (!spec.flipH && !spec.flipV) return rows;

  const xs = rows.flatMap((r) => r.seats.map((s) => s.x));
  const ys = rows.flatMap((r) => r.seats.map((s) => s.y));
  if (!xs.length) return rows;
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const cy = (Math.min(...ys) + Math.max(...ys)) / 2;

  let out = rows.map((row) => ({
    name: row.name,
    seats: row.seats.map((seat) => ({
      ...seat,
      x: spec.flipH ? mirror(seat.x, cx) : seat.x,
      y: spec.flipV ? mirror(seat.y, cy) : seat.y,
    })),
  }));

  if (spec.flipH) {
    out = out.map((row) => ({ ...row, seats: [...row.seats].reverse() }));
  }
  if (spec.flipV) out = [...out].reverse();
  return out;
}

export interface KeptSeat {
  id: string;
  place: SeatPlacement;
  /** The row it now belongs to, so a row that grew keeps one `rowId`. */
  rowIndex: number;
}

export interface AddedSeat {
  place: SeatPlacement;
  rowIndex: number;
}

export interface RowsDiff {
  /** Surviving seats, with where they move to and what they are now called. */
  kept: KeptSeat[];
  /** Seats that must be created. */
  added: AddedSeat[];
  /** Ids to delete. */
  removed: string[];
  /** How many rows the reconciled bank has. */
  rowCount: number;
}

/**
 * Group a bank's existing seats into rows, in the order the rows were created.
 *
 * Document order is creation order, so the first row to appear is the front
 * row. Grouping by `rowId` rather than by geometry keeps a row together even
 * after somebody has dragged one of its seats out of line.
 */
function rowsOf(seats: readonly SeatNode[]): { rowId: string; seats: SeatNode[] }[] {
  const byId = new Map<string, SeatNode[]>();
  const order: string[] = [];
  for (const seat of seats) {
    let list = byId.get(seat.rowId);
    if (!list) {
      list = [];
      byId.set(seat.rowId, list);
      order.push(seat.rowId);
    }
    list.push(seat);
  }
  return order.map((rowId) => ({ rowId, seats: byId.get(rowId) ?? [] }));
}

/**
 * Resize a bank, keeping what it can.
 *
 * **Seats come off the tail of a row and rows off the back of the bank**,
 * because that is where a venue actually loses capacity — taking them off the
 * front would renumber everything in the house.
 *
 * Hand-moved seats are repositioned along with the rest. The alternative is a
 * per-seat "dirty" flag, which is a second source of truth for position and is
 * not worth what it buys.
 */
export function reconcileRows(existing: readonly SeatNode[], spec: RowsSpec): RowsDiff {
  const target = bankPlacements(spec);
  const current = rowsOf(existing);

  const kept: KeptSeat[] = [];
  const added: AddedSeat[] = [];
  const removed: string[] = [];

  for (let r = 0; r < target.length; r++) {
    const wanted = target[r].seats;
    const have = current[r]?.seats ?? [];
    for (let c = 0; c < wanted.length; c++) {
      const seat = have[c];
      if (seat) kept.push({ id: seat.id, place: wanted[c], rowIndex: r });
      else added.push({ place: wanted[c], rowIndex: r });
    }
    // Anything past the new width comes off the end of the row.
    for (let c = wanted.length; c < have.length; c++) removed.push(have[c].id);
  }
  // Whole rows past the new depth come off the back of the bank.
  for (let r = target.length; r < current.length; r++) {
    for (const seat of current[r].seats) removed.push(seat.id);
  }

  return { kept, added, removed, rowCount: target.length };
}
