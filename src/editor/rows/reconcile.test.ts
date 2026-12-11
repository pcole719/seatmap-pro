import { describe, expect, it } from "vitest";
import { rig, emptyDoc } from "../../test/factory";
import { isSeat } from "../models";
import type { RowsSpec } from "./spec";
import { bankPlacements, reconcileRows } from "./reconcile";

const spec = (patch: Partial<RowsSpec> = {}): RowsSpec => ({
  rows: 3,
  seatsPerRow: 4,
  x: 0,
  y: 0,
  seatSpacing: 26,
  rowSpacing: 30,
  sagitta: 0,
  stagger: false,
  faceCentre: false,
  name: "Stalls",
  ...patch,
});

describe("placing a bank", () => {
  it("produces the rows and seats the spec asks for", () => {
    const rows = bankPlacements(spec());
    expect(rows).toHaveLength(3);
    expect(rows[0].seats).toHaveLength(4);
  });

  it("spaces seats by the spacing it was given", () => {
    const [row] = bankPlacements(spec({ rows: 1, sagitta: 0 }));
    expect(row.seats[1].x - row.seats[0].x).toBeCloseTo(26, 6);
  });

  it("names rows and seats through the numbering engine", () => {
    const rows = bankPlacements(spec());
    expect(rows.map((r) => r.name)).toEqual(["A", "B", "C"]);
    expect(rows[1].seats.map((s) => s.label)).toEqual(["B1", "B2", "B3", "B4"]);
  });

  it("has nothing to place for a degenerate spec", () => {
    expect(bankPlacements(spec({ rows: 0 }))).toEqual([]);
    expect(bankPlacements(spec({ seatsPerRow: 0 }))).toEqual([]);
  });
});

describe("reconciling a resize", () => {
  const bank = (patch: Partial<RowsSpec> = {}) => {
    const r = rig(emptyDoc());
    r.api().generateRows(spec(patch));
    const block = r.blocks()[0];
    const seats = r.doc().nodes.filter(isSeat);
    return { r, block, seats };
  };

  it("keeps every seat when nothing changed", () => {
    const { seats } = bank();
    const diff = reconcileRows(seats, spec());
    expect(diff.kept).toHaveLength(12);
    expect(diff.added).toHaveLength(0);
    expect(diff.removed).toHaveLength(0);
  });

  it("adds only the difference when the bank grows", () => {
    const { seats } = bank();
    const diff = reconcileRows(seats, spec({ rows: 5 }));
    expect(diff.kept).toHaveLength(12);
    expect(diff.added).toHaveLength(8);
    expect(diff.removed).toHaveLength(0);
  });

  it("takes seats off the tail of a row, not the front", () => {
    // Removing from the front would renumber every seat in the house.
    const { seats } = bank();
    const diff = reconcileRows(seats, spec({ seatsPerRow: 2 }));
    const removed = new Set(diff.removed);
    const rowA = seats.filter((s) => s.row === "A");
    expect(removed.has(rowA[0].id)).toBe(false);
    expect(removed.has(rowA[1].id)).toBe(false);
    expect(removed.has(rowA[2].id)).toBe(true);
    expect(removed.has(rowA[3].id)).toBe(true);
  });

  it("takes rows off the back of the bank, not the front", () => {
    const { seats } = bank();
    const diff = reconcileRows(seats, spec({ rows: 2 }));
    const removed = new Set(diff.removed);
    expect(seats.filter((s) => s.row === "C").every((s) => removed.has(s.id))).toBe(true);
    expect(seats.filter((s) => s.row === "A").some((s) => removed.has(s.id))).toBe(false);
  });

  it("repositions a hand-moved seat along with the rest", () => {
    // The alternative is a per-seat "dirty" flag, which is a second source of
    // truth for position and is not worth what it buys.
    const { seats } = bank();
    seats[0].x = 9999;
    const diff = reconcileRows(seats, spec());
    expect(diff.kept[0].place.x).not.toBe(9999);
  });
});

describe("resizing a bank through the store", () => {
  const bank = () => {
    const r = rig(emptyDoc());
    r.api().generateRows(spec());
    return { r, blockId: r.blocks()[0].id };
  };

  it("keeps surviving seats' ids, and everything hung off them", () => {
    // The whole point of the ticket: a status, a category or a price set on a
    // seat must survive a change of row count.
    const { r, blockId } = bank();
    const seat = r.doc().nodes.filter(isSeat)[0];
    seat.status = "sold";
    seat.metadata.accessible = true;
    const id = seat.id;

    r.api().setBlockRows(blockId, { rows: 5 });

    const after = r.node(id);
    expect(after).toBeDefined();
    expect(after && isSeat(after) && after.status).toBe("sold");
    expect(after && isSeat(after) && after.metadata.accessible).toBe(true);
  });

  it("grows and shrinks the seat count", () => {
    const { r, blockId } = bank();
    r.api().setBlockRows(blockId, { rows: 5 });
    expect(r.seats()).toHaveLength(20);
    r.api().setBlockRows(blockId, { seatsPerRow: 2 });
    expect(r.seats()).toHaveLength(10);
  });

  it("keeps the block's membership in step with what it now holds", () => {
    const { r, blockId } = bank();
    r.api().setBlockRows(blockId, { rows: 5 });
    expect(r.block(blockId)!.nodeIds).toHaveLength(20);
    r.api().setBlockRows(blockId, { rows: 1 });
    expect(r.block(blockId)!.nodeIds).toHaveLength(4);
  });

  it("undo restores the bank exactly, in both directions", () => {
    const { r, blockId } = bank();
    const before = r.positions();

    r.api().setBlockRows(blockId, { rows: 6, seatsPerRow: 7 });
    expect(r.seats()).toHaveLength(42);
    r.api().undo();

    expect(r.seats()).toHaveLength(12);
    expect(r.positions()).toEqual(before);
    expect(r.block(blockId)!.generation!.rows).toBe(3);
  });

  it("undo after a shrink puts the removed seats back where they were", () => {
    const { r, blockId } = bank();
    const before = r.doc().nodes.map((n) => n.id);

    r.api().setBlockRows(blockId, { rows: 1 });
    r.api().undo();

    // Spliced back at their original indices: node order is draw order, and
    // appending would quietly reorder the venue.
    expect(r.doc().nodes.map((n) => n.id)).toEqual(before);
  });

  it("records the new recipe, so the next resize starts from it", () => {
    const { r, blockId } = bank();
    r.api().setBlockRows(blockId, { rows: 4 });
    r.api().setBlockRows(blockId, { seatsPerRow: 5 });
    expect(r.block(blockId)!.generation).toMatchObject({ rows: 4, seatsPerRow: 5 });
    expect(r.seats()).toHaveLength(20);
  });

  it("refuses a degenerate size rather than emptying the block", () => {
    const { r, blockId } = bank();
    r.api().setBlockRows(blockId, { rows: 0 });
    expect(r.seats()).toHaveLength(12);
  });

  it("does nothing to a block that was not generated", () => {
    const r = rig(emptyDoc());
    r.api().generateGrid(2, 2, 30, 0, 0, "Hand made");
    r.api().selectAll();
    r.api().createBlockFromSelection();
    const blockId = r.blocks()[0].id;
    const before = r.seats().length;

    r.api().setBlockRows(blockId, { rows: 9 });
    expect(r.seats()).toHaveLength(before);
  });

  it("leaves the new seats indexed, so they are immediately clickable", () => {
    const { r, blockId } = bank();
    r.api().setBlockRows(blockId, { rows: 5 });
    const fresh = r.seats().find((s) => s.row === "E")!;
    expect(r.bundle.selection.hitTest(r.doc(), { x: fresh.x, y: fresh.y }, 1)).not.toBeNull();
  });
});
