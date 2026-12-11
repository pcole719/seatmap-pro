import { describe, expect, it } from "vitest";
import { gridDoc, emptyDoc, rig } from "../test/factory";
import { isLabel, isSeat } from "../editor/models";

describe("test rig", () => {
  it("builds a working bundle with no DOM", () => {
    const r = rig(gridDoc());
    expect(r.seats()).toHaveLength(9);
    expect(r.blocks()).toHaveLength(1);
    expect(r.bundle.history.canUndo()).toBe(false);
    expect(r.bundle.camera.state).toEqual({ x: 0, y: 0, zoom: 1 });
  });

  it("indexes the seeded document so hit-testing works immediately", () => {
    const r = rig(gridDoc());
    // The centre seat of a 3x3 grid sits on the origin.
    const hit = r.bundle.selection.hitTest(r.doc(), { x: 0, y: 0 });
    expect(hit?.kind).toBe("node");
  });
});

describe("selection", () => {
  it("replaces, adds and toggles", () => {
    const r = rig(gridDoc());
    const [a, b] = r.seats();

    r.api().select([a.id], "replace");
    expect(r.selection()).toEqual([a.id]);

    r.api().select([b.id], "add");
    expect(r.selection()).toEqual([a.id, b.id].sort());

    r.api().select([a.id], "toggle");
    expect(r.selection()).toEqual([b.id]);
  });

  it("selects every visible, unlocked node", () => {
    const r = rig(gridDoc());
    r.api().selectAll();
    expect(r.selection()).toHaveLength(9);
  });

  it("skips locked nodes in select-all", () => {
    const r = rig(gridDoc());
    r.nodes()[0].locked = true;
    r.api().selectAll();
    expect(r.selection()).toHaveLength(8);
  });

  it("selects a whole row by its shared rowId", () => {
    const r = rig(gridDoc());
    r.api().selectRow("row_1");
    expect(r.selection()).toHaveLength(3);
    for (const id of r.selection()) {
      const n = r.node(id)!;
      expect(isSeat(n) && n.rowId).toBe("row_1");
    }
  });
});

describe("generation", () => {
  it("emits seats plus one label per row and column", () => {
    const r = rig(emptyDoc());
    r.api().generateGrid(4, 5, 20, 0, 0, "Stalls");

    expect(r.nodes().filter(isSeat)).toHaveLength(20);
    expect(r.nodes().filter(isLabel)).toHaveLength(9);
    // Only the seats end up selected.
    expect(r.selection()).toHaveLength(20);
  });

  it("gives seats in a row a shared rowId and composes their labels", () => {
    const r = rig(emptyDoc());
    r.api().generateGrid(2, 3, 20, 0, 0);
    const seats = r.seats();
    expect(new Set(seats.map((s) => s.rowId)).size).toBe(2);
    expect(new Set(seats.map((s) => s.columnId)).size).toBe(3);
    expect(seats.map((s) => s.label)).toEqual(["A1", "A2", "A3", "B1", "B2", "B3"]);
  });

  it("undoes a whole generation as one step", () => {
    const r = rig(emptyDoc());
    r.api().generateGrid(3, 3, 20, 0, 0);
    expect(r.nodes()).toHaveLength(15);

    r.api().undo();
    expect(r.nodes()).toHaveLength(0);

    r.api().redo();
    expect(r.nodes()).toHaveLength(15);
  });
});

describe("move", () => {
  it("moves the selection and records one undoable step", () => {
    const r = rig(gridDoc());
    const seat = r.seats()[0];
    r.api().select([seat.id], "replace");

    const ctx = r.api().getMoveContext();
    const before = { x: seat.x, y: seat.y };

    r.api().moveBy(ctx.before, 15, -25);
    expect(r.node(seat.id)).toMatchObject({ x: before.x + 15, y: before.y - 25 });

    r.api().commitMove(ctx.before);
    expect(r.api().canUndo).toBe(true);

    r.api().undo();
    expect(r.node(seat.id)).toMatchObject(before);
  });

  it("carries a block's members with it", () => {
    const r = rig(gridDoc());
    const block = r.blocks()[0];
    r.api().select([block.id], "replace");

    const ctx = r.api().getMoveContext();
    const seatBefore = { ...r.seats()[0] };

    r.api().moveBy(ctx.before, 100, 0);
    r.api().commitMove(ctx.before);

    expect(r.block(block.id)!.x).toBe(block.x);
    expect(r.seats()[0].x).toBe(seatBefore.x + 100);
  });

  it("records nothing when the drag ends where it started", () => {
    const r = rig(gridDoc());
    r.api().selectAll();
    const ctx = r.api().getMoveContext();

    r.api().moveBy(ctx.before, 40, 40);
    r.api().moveBy(ctx.before, 0, 0);
    r.api().commitMove(ctx.before);

    expect(r.api().canUndo).toBe(false);
  });

  it("nudges by an exact delta, undoably", () => {
    const r = rig(gridDoc());
    const seat = r.seats()[0];
    const before = { x: seat.x, y: seat.y };
    r.api().select([seat.id], "replace");

    r.api().nudge(0, 10);
    expect(r.node(seat.id)!.y).toBe(before.y + 10);

    r.api().undo();
    expect(r.node(seat.id)!.y).toBe(before.y);
  });
});

describe("transform", () => {
  it("scales a selection about a pivot and undoes as one step", () => {
    const r = rig(gridDoc());
    r.api().selectAll();
    const before = r.positions();

    const ctx = r.api().getTransformContext();
    r.api().applyTransform(ctx, { x: 0, y: 0 }, 2, 2, 0);

    const seat = r.seats()[0];
    expect(seat.x).toBe(before[seat.id].x * 2);
    expect(seat.width).toBe(36);

    r.api().commitTransform(ctx.before);
    r.api().undo();

    expect(r.seats()[0].x).toBe(before[r.seats()[0].id].x);
    expect(r.seats()[0].width).toBe(18);
  });

  it("rotates positions about the pivot and the nodes themselves", () => {
    const r = rig(gridDoc());
    r.api().selectAll();
    const ctx = r.api().getTransformContext();

    r.api().applyTransform(ctx, { x: 0, y: 0 }, 1, 1, Math.PI / 2);

    for (const s of r.seats()) expect(s.rotation).toBeCloseTo(Math.PI / 2, 6);
    // The seat that was at (-30, -30) lands at (30, -30) after a quarter turn.
    const moved = r.seats()[0];
    expect(moved.x).toBeCloseTo(30, 6);
    expect(moved.y).toBeCloseTo(-30, 6);
  });
});

describe("blocks", () => {
  it("wraps the current selection in a padded block", () => {
    const r = rig(gridDoc());
    r.api().selectAll();
    r.api().createBlockFromSelection("VIP");

    const created = r.blocks().find((b) => b.name === "VIP")!;
    expect(created.nodeIds).toHaveLength(9);
    // 3x3 at 30px spacing spans 60px plus the seat extents, plus 40 padding.
    expect(created.width).toBeCloseTo(60 + 18 + 40, 6);
    expect(r.selection()).toEqual([created.id]);
  });

  it("renames a block undoably", () => {
    const r = rig(gridDoc());
    const id = r.blocks()[0].id;

    r.api().renameBlock(id, "Balcony");
    expect(r.block(id)!.name).toBe("Balcony");

    r.api().undo();
    expect(r.block(id)!.name).toBe("Block 1");
  });
});

describe("bulk rename", () => {
  it("renames every seat in a row and recomposes their labels", () => {
    const r = rig(gridDoc());
    r.api().renameRow("row_0", "AA");

    const row = r.seats().filter((s) => s.rowId === "row_0");
    expect(row.map((s) => s.row)).toEqual(["AA", "AA", "AA"]);
    expect(row.map((s) => s.label)).toEqual(["AA1", "AA2", "AA3"]);
    // Other rows are untouched.
    expect(r.seats().filter((s) => s.rowId === "row_1")[0].row).toBe("B");
  });

  it("undoes a row rename completely", () => {
    const r = rig(gridDoc());
    const before = r.seats().map((s) => ({ row: s.row, label: s.label }));

    r.api().renameRow("row_0", "ZZ");
    r.api().undo();

    expect(r.seats().map((s) => ({ row: s.row, label: s.label }))).toEqual(before);
  });
});

describe("import / export", () => {
  it("round-trips a document through JSON", () => {
    const r = rig(gridDoc());
    const json = r.api().exportJSON();

    const fresh = rig(emptyDoc());
    fresh.api().importJSON(json);

    expect(fresh.seats()).toHaveLength(9);
    expect(fresh.blocks()).toHaveLength(1);
    expect(fresh.seats().map((s) => s.label)).toEqual(r.seats().map((s) => s.label));
  });

  it("clears history and selection on import", () => {
    const r = rig(gridDoc());
    r.api().selectAll();
    r.api().nudge(5, 5);
    expect(r.api().canUndo).toBe(true);

    r.api().importJSON(r.api().exportJSON());
    expect(r.api().canUndo).toBe(false);
    expect(r.selection()).toEqual([]);
  });

  it("restores the camera from the imported document", () => {
    const r = rig(gridDoc());
    r.bundle.camera.state.x = 120;
    r.bundle.camera.state.zoom = 2.5;
    const json = r.api().exportJSON();

    const fresh = rig(emptyDoc());
    fresh.api().importJSON(json);
    expect(fresh.bundle.camera.state.x).toBe(120);
    expect(fresh.bundle.camera.state.zoom).toBe(2.5);
  });
});
