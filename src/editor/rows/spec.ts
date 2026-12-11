import type { NumberingRule } from "./numbering";
import type { BankShape } from "../blocks/transform";

/**
 * The recipe for a bank of seating: N rows of M seats, optionally bowed and
 * staggered.
 *
 * It lives here rather than in the store because a block now *keeps* it
 * (T6.3): `generateRows` used to consume the spec and throw it away, so "make
 * it fourteen rows instead of twelve" meant deleting the bank and drawing it
 * again, losing every seat's status, category and hand-nudged position.
 */
export interface RowsSpec {
  rows: number;
  seatsPerRow: number;
  /** Centre of the front row. */
  x: number;
  y: number;
  /** Gap between seat centres, along the row. */
  seatSpacing: number;
  /** Gap between rows, front to back. */
  rowSpacing: number;
  /** Bow depth of the front row; deeper rows scale with their radius. */
  sagitta: number;
  /** Offset alternate rows by half a seat, so nobody sits directly behind. */
  stagger: boolean;
  /** Seats face the centre of the arc. */
  faceCentre: boolean;
  name?: string;
  rowNumbering?: NumberingRule;
  seatNumbering?: NumberingRule;
  /** Named shape. Absent means straight, or arc when a sagitta is set. */
  shape?: BankShape;
  /** Mirrored across the bank's own axes, numbering reversed with it. */
  flipH?: boolean;
  flipV?: boolean;
}
