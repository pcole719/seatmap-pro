import { describe, expect, it } from "vitest";
import { emptyDoc, rig } from "../test/factory";
import { isSeat } from "../editor/models";
import { DEFAULT_NUMBERING, ROW_LETTERS } from "../editor/rows/numbering";
import type { RowsSpec } from "../store/types";

const spec = (over: Partial<RowsSpec> = {}): RowsSpec => ({
  rows: 3,
  seatsPerRow: 4,
  x: 0,
  y: 0,
  seatSpacing: 30,
  rowSpacing: 40,
  sagitta: 0,
  stagger: false,
  faceCentre: false,
  ...over,
});

describe("generateRows", () => {
  it("creates rows x seats", () => {
    const r = rig(emptyDoc());
    r.api().generateRows(spec());
    expect(r.seats()).toHaveLength(12);
  });

  it("does nothing for a degenerate spec", () => {
    const r = rig(emptyDoc());
    r.api().generateRows(spec({ rows: 0 }));
    r.api().generateRows(spec({ seatsPerRow: 0 }));
    expect(r.nodes()).toHaveLength(0);
    expect(r.api().canUndo).toBe(false);
  });

  it("labels rows with letters and seats with numbers", () => {
    const r = rig(emptyDoc());
    r.api().generateRows(spec({ rows: 2, seatsPerRow: 3 }));
    expect(r.seats().map((s) => s.label)).toEqual(["A1", "A2", "A3", "B1", "B2", "B3"]);
  });

  it("skips I and O in row letters by default", () => {
    const r = rig(emptyDoc());
    r.api().generateRows(spec({ rows: 10, seatsPerRow: 1 }));
    expect([...new Set(r.seats().map((s) => s.row))]).toEqual([
      "A",
      "B",
      "C",
      "D",
      "E",
      "F",
      "G",
      "H",
      "J",
      "K",
    ]);
  });

  it("honours an odd-only seat numbering", () => {
    const r = rig(emptyDoc());
    r.api().generateRows(
      spec({ rows: 1, seatsPerRow: 4, seatNumbering: { ...DEFAULT_NUMBERING, parity: "odd" } }),
    );
    expect(r.seats().map((s) => s.column)).toEqual(["1", "3", "5", "7"]);
  });

  it("honours right-to-left seat numbering", () => {
    const r = rig(emptyDoc());
    r.api().generateRows(
      spec({ rows: 1, seatsPerRow: 4, seatNumbering: { ...DEFAULT_NUMBERING, direction: "rtl" } }),
    );
    expect(r.seats().map((s) => s.column)).toEqual(["4", "3", "2", "1"]);
  });

  it("gives each row its own rowId", () => {
    const r = rig(emptyDoc());
    r.api().generateRows(spec());
    expect(new Set(r.seats().map((s) => s.rowId)).size).toBe(3);
  });

  it("lays a straight bank out on flat rows", () => {
    const r = rig(emptyDoc());
    r.api().generateRows(spec({ rows: 2, seatsPerRow: 3, sagitta: 0 }));
    const first = r.seats().slice(0, 3);
    expect(new Set(first.map((s) => s.y)).size).toBe(1);
  });

  it("bows a curved bank, deepest at the middle of the row", () => {
    const r = rig(emptyDoc());
    r.api().generateRows(spec({ rows: 1, seatsPerRow: 5, sagitta: 30 }));
    const ys = r.seats().map((s) => s.y);
    const middle = ys[2];
    expect(middle).toBeGreaterThan(ys[0]);
    expect(middle).toBeGreaterThan(ys[4]);
  });

  it("keeps a curved row evenly spaced along the arc", () => {
    const r = rig(emptyDoc());
    r.api().generateRows(spec({ rows: 1, seatsPerRow: 6, sagitta: 40 }));
    const seats = r.seats();
    const gaps: number[] = [];
    for (let i = 1; i < seats.length; i++) {
      gaps.push(Math.hypot(seats[i].x - seats[i - 1].x, seats[i].y - seats[i - 1].y));
    }
    for (const g of gaps) expect(g).toBeCloseTo(gaps[0], 6);
  });

  it("staggers alternate rows by half a seat", () => {
    const r = rig(emptyDoc());
    r.api().generateRows(spec({ rows: 2, seatsPerRow: 4, stagger: true }));
    const seats = r.seats();
    expect(seats[4].x - seats[0].x).toBeCloseTo(15, 6);
  });

  it("leaves rows aligned when stagger is off", () => {
    const r = rig(emptyDoc());
    r.api().generateRows(spec({ rows: 2, seatsPerRow: 4, stagger: false }));
    const seats = r.seats();
    expect(seats[4].x).toBeCloseTo(seats[0].x, 6);
  });

  it("turns seats to face the centre only when asked", () => {
    const straight = rig(emptyDoc());
    straight.api().generateRows(spec({ rows: 1, seatsPerRow: 4, sagitta: 30, faceCentre: false }));
    expect(straight.seats().every((s) => s.rotation === 0)).toBe(true);

    const facing = rig(emptyDoc());
    facing.api().generateRows(spec({ rows: 1, seatsPerRow: 4, sagitta: 30, faceCentre: true }));
    expect(new Set(facing.seats().map((s) => s.rotation)).size).toBeGreaterThan(1);
  });

  it("centres the bank on the requested x", () => {
    const r = rig(emptyDoc());
    r.api().generateRows(spec({ rows: 1, seatsPerRow: 4, x: 500, sagitta: 0 }));
    const xs = r.seats().map((s) => s.x);
    expect((Math.min(...xs) + Math.max(...xs)) / 2).toBeCloseTo(500, 6);
  });

  it("undoes the whole bank as one step", () => {
    const r = rig(emptyDoc());
    r.api().generateRows(spec());
    expect(r.seats()).toHaveLength(12);

    r.api().undo();
    expect(r.nodes()).toHaveLength(0);

    r.api().redo();
    expect(r.seats()).toHaveLength(12);
  });

  it("makes a block, and selects it rather than the loose seats", () => {
    // T6.3: a generated bank is a block, because the block is what carries the
    // recipe that lets it be resized later. Selecting the block is also what
    // puts the row-count controls in front of whoever just drew it.
    const r = rig(emptyDoc());
    r.api().generateRows(spec());
    expect(r.blocks()).toHaveLength(1);
    expect(r.selection()).toEqual([r.blocks()[0].id]);
    expect(r.blocks()[0].nodeIds).toHaveLength(12);
  });

  it("keeps the recipe on the block it made", () => {
    const r = rig(emptyDoc());
    r.api().generateRows(spec());
    expect(r.blocks()[0].generation?.rows).toBe(3);
    expect(r.blocks()[0].generation?.seatsPerRow).toBe(4);
  });

  it("indexes the new seats so they are immediately clickable", () => {
    const r = rig(emptyDoc());
    r.api().generateRows(spec({ rows: 1, seatsPerRow: 3 }));
    for (const s of r.seats()) {
      expect(r.bundle.index.queryPoint({ x: s.x, y: s.y }).some((n) => n.id === s.id)).toBe(true);
    }
  });

  it("accepts a custom row numbering", () => {
    const r = rig(emptyDoc());
    r.api().generateRows(
      spec({
        rows: 2,
        seatsPerRow: 1,
        rowNumbering: { ...ROW_LETTERS, prefix: "R", mode: "numeric" },
      }),
    );
    expect(r.seats().map((s) => s.row)).toEqual(["R1", "R2"]);
  });

  it("puts every seat in the document, not just the last row", () => {
    const r = rig(emptyDoc());
    r.api().generateRows(spec({ rows: 5, seatsPerRow: 5 }));
    expect(r.nodes().filter(isSeat)).toHaveLength(25);
  });
});

describe("addRowAlong — the row tool's action", () => {
  it("fits seats to the length of the drag", () => {
    const r = rig(emptyDoc());
    // 120 long at 30 spacing → gaps of 30, so five seats.
    r.api().addRowAlong({ x: 0, y: 0 }, { x: 120, y: 0 }, 30);
    expect(r.seats()).toHaveLength(5);
  });

  it("puts the first seat at the start and the last at the end", () => {
    const r = rig(emptyDoc());
    r.api().addRowAlong({ x: 10, y: 20 }, { x: 130, y: 20 }, 30);
    const xs = r.seats().map((s) => s.x);
    expect(xs[0]).toBeCloseTo(10, 6);
    expect(xs[xs.length - 1]).toBeCloseTo(130, 6);
  });

  it("names the first row A and the next B", () => {
    const r = rig(emptyDoc());
    r.api().addRowAlong({ x: 0, y: 0 }, { x: 60, y: 0 }, 30);
    r.api().addRowAlong({ x: 0, y: 40 }, { x: 60, y: 40 }, 30);
    expect([...new Set(r.seats().map((s) => s.row))]).toEqual(["A", "B"]);
  });

  it("accepts an explicit row name", () => {
    const r = rig(emptyDoc());
    r.api().addRowAlong({ x: 0, y: 0 }, { x: 60, y: 0 }, 30, 0, "AA");
    expect(r.seats()[0].row).toBe("AA");
  });

  it("bows the row when given a sagitta, and turns the seats", () => {
    const r = rig(emptyDoc());
    r.api().addRowAlong({ x: 0, y: 0 }, { x: 120, y: 0 }, 30, 40);
    const ys = r.seats().map((s) => s.y);
    expect(Math.max(...ys)).toBeGreaterThan(0);
    expect(new Set(r.seats().map((s) => s.rotation)).size).toBeGreaterThan(1);
  });

  it("leaves a straight row unrotated", () => {
    const r = rig(emptyDoc());
    r.api().addRowAlong({ x: 0, y: 0 }, { x: 120, y: 0 }, 30);
    expect(r.seats().every((s) => s.rotation === 0)).toBe(true);
  });

  it("still makes one seat for a very short drag", () => {
    const r = rig(emptyDoc());
    r.api().addRowAlong({ x: 0, y: 0 }, { x: 1, y: 0 }, 30);
    expect(r.seats()).toHaveLength(1);
  });

  it("undoes as one step and selects what it made", () => {
    const r = rig(emptyDoc());
    r.api().addRowAlong({ x: 0, y: 0 }, { x: 120, y: 0 }, 30);
    expect(r.selection()).toHaveLength(5);
    r.api().undo();
    expect(r.nodes()).toHaveLength(0);
  });

  it("gives the row its own rowId", () => {
    const r = rig(emptyDoc());
    r.api().addRowAlong({ x: 0, y: 0 }, { x: 60, y: 0 }, 30);
    r.api().addRowAlong({ x: 0, y: 40 }, { x: 60, y: 40 }, 30);
    expect(new Set(r.seats().map((s) => s.rowId)).size).toBe(2);
  });
});
