import { describe, expect, it } from "vitest";
import { emptyDoc, gridDoc, rig } from "../test/factory";
import { isLabel, isSeat } from "../editor/models";
import { createLabel } from "../editor/models/factory";

describe("copy", () => {
  it("takes the whole selection, not only the seats", () => {
    const doc = gridDoc();
    doc.nodes.push(createLabel({ x: 0, y: -80, text: "A", kind: "row", refId: "row_0" }));
    const r = rig(doc);

    r.api().selectAll();
    r.api().copySelected();

    const clip = r.api().clipboard!;
    expect(clip.nodes.filter(isSeat)).toHaveLength(9);
    expect(clip.nodes.filter(isLabel)).toHaveLength(1);
  });

  it("brings a block's members along with the block", () => {
    const r = rig(gridDoc());
    r.api().select([r.blocks()[0].id], "replace");
    r.api().copySelected();

    const clip = r.api().clipboard!;
    expect(clip.blocks).toHaveLength(1);
    expect(clip.nodes).toHaveLength(9);
  });

  it("snapshots — later edits to the original do not reach the clipboard", () => {
    const r = rig(gridDoc());
    const seat = r.seats()[0];
    // `seat` is a live reference into the document, so capture the value now.
    const labelAtCopyTime = seat.label;
    r.api().select([seat.id], "replace");
    r.api().copySelected();

    r.api().patchSeat(seat.id, { label: "changed" });
    expect(r.node(seat.id)).toMatchObject({ label: "changed" });
    expect(r.api().clipboard!.nodes[0]).toMatchObject({ label: labelAtCopyTime });
  });

  it("does nothing with an empty selection", () => {
    const r = rig(gridDoc());
    r.api().copySelected();
    expect(r.api().clipboard).toBeNull();
  });
});

describe("duplicate", () => {
  it("duplicates a block, its members, and nothing else", () => {
    const r = rig(gridDoc());
    r.api().select([r.blocks()[0].id], "replace");
    r.api().duplicateSelected();

    expect(r.blocks()).toHaveLength(2);
    expect(r.seats()).toHaveLength(18);
  });

  it("produces an independent block that owns only its own copies", () => {
    const r = rig(gridDoc());
    const original = r.blocks()[0];
    r.api().select([original.id], "replace");
    r.api().duplicateSelected();

    const copy = r.blocks().find((b) => b.id !== original.id)!;
    expect(copy.nodeIds).toHaveLength(9);
    for (const id of copy.nodeIds) expect(original.nodeIds).not.toContain(id);
  });

  it("duplicates labels and text, which the old seats-only path dropped", () => {
    const doc = emptyDoc();
    doc.nodes.push(createLabel({ x: 0, y: 0, text: "Row A", kind: "row", refId: "row_0" }));
    const r = rig(doc);

    r.api().selectAll();
    r.api().duplicateSelected();
    expect(r.nodes().filter(isLabel)).toHaveLength(2);
  });

  it("gives copies a fresh row identity so renaming the original leaves them alone", () => {
    const r = rig(gridDoc());
    r.api().selectAll();
    r.api().duplicateSelected();

    const copies = r.seats().filter((s) => s.rowId !== "row_0" && s.row === "A");
    expect(copies.length).toBeGreaterThan(0);

    r.api().renameRow("row_0", "RENAMED");
    for (const c of r.seats().filter((s) => copies.some((x) => x.id === s.id))) {
      expect(c.row).toBe("A");
    }
  });

  it("keeps seats that shared a row in the source sharing one in the copy", () => {
    const r = rig(gridDoc());
    r.api().selectAll();
    r.api().duplicateSelected();

    const copyIds = r.selection();
    const copied = r.seats().filter((s) => copyIds.includes(s.id));
    expect(new Set(copied.map((s) => s.rowId)).size).toBe(3);
    expect(new Set(copied.map((s) => s.columnId)).size).toBe(3);
  });

  it("does not share the metadata object with the original", () => {
    const r = rig(gridDoc());
    const seat = r.seats()[0];
    r.api().select([seat.id], "replace");
    r.api().duplicateSelected();

    const copy = r.node(r.selection()[0])!;
    expect(isSeat(copy)).toBe(true);
    if (isSeat(copy)) copy.metadata.accessible = true;
    expect(r.node(seat.id)).toMatchObject({ metadata: { accessible: false } });
  });

  it("selects the copies and undoes as one step", () => {
    const r = rig(gridDoc());
    r.api().select([r.blocks()[0].id], "replace");
    r.api().duplicateSelected();
    expect(r.selection()).toHaveLength(10);

    r.api().undo();
    expect(r.blocks()).toHaveLength(1);
    expect(r.seats()).toHaveLength(9);
  });
});

describe("paste", () => {
  it("lands centred on an explicit target", () => {
    const r = rig(gridDoc());
    r.api().selectAll();
    r.api().copySelected();
    r.api().paste({ x: 500, y: 500 });

    const pasted = r
      .selection()
      .map((id) => r.node(id)!)
      .filter(Boolean);
    const xs = pasted.map((n) => n.x);
    const ys = pasted.map((n) => n.y);
    expect((Math.min(...xs) + Math.max(...xs)) / 2).toBeCloseTo(500, 6);
    expect((Math.min(...ys) + Math.max(...ys)) / 2).toBeCloseTo(500, 6);
  });

  it("falls back to a fixed offset when no pointer is known", () => {
    const r = rig(gridDoc());
    const seat = r.seats()[0];
    r.api().select([seat.id], "replace");
    r.api().copySelected();
    r.api().paste();

    const copy = r.node(r.selection()[0])!;
    expect(copy.x).toBe(seat.x + 28);
    expect(copy.y).toBe(seat.y + 28);
  });

  it("uses the last pointer position the engine recorded", () => {
    const r = rig(gridDoc());
    r.api().select([r.seats()[0].id], "replace");
    r.api().copySelected();
    r.bundle.pointerWorld = { x: -400, y: 250 };
    r.api().paste();

    const copy = r.node(r.selection()[0])!;
    expect(copy.x).toBeCloseTo(-400, 6);
    expect(copy.y).toBeCloseTo(250, 6);
  });

  it("pastes twice without stacking the copies", () => {
    const r = rig(gridDoc());
    r.api().select([r.seats()[0].id], "replace");
    r.api().copySelected();

    r.api().paste({ x: 100, y: 100 });
    const first = r.selection()[0];
    r.api().paste({ x: 300, y: 300 });
    const second = r.selection()[0];

    expect(first).not.toBe(second);
    expect(r.node(first)!.x).not.toBe(r.node(second)!.x);
  });

  it("is a no-op with an empty clipboard", () => {
    const r = rig(gridDoc());
    r.api().paste();
    expect(r.api().canUndo).toBe(false);
    expect(r.nodes()).toHaveLength(9);
  });

  it("survives copy, delete, paste — the clipboard outlives its source", () => {
    const r = rig(gridDoc());
    r.api().select([r.blocks()[0].id], "replace");
    r.api().copySelected();
    r.api().deleteSelected();
    expect(r.nodes()).toHaveLength(0);

    r.api().paste({ x: 0, y: 0 });
    expect(r.seats()).toHaveLength(9);
    expect(r.blocks()).toHaveLength(1);
    expect(r.blocks()[0].nodeIds).toHaveLength(9);
  });
});
