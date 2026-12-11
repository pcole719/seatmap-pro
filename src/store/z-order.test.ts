import { describe, expect, it } from "vitest";
import { gridDoc, rig } from "../test/factory";
import { orderForDraw } from "../editor/engine/drawOrder";
import { createBlockFromBounds } from "../editor/models/factory";

describe("reorderSelection", () => {
  it("leaves the draw-order flag off until something is actually reordered", () => {
    const r = rig(gridDoc());
    expect(r.bundle.hasCustomZ).toBe(false);
  });

  it("raises a node above everything else", () => {
    const r = rig(gridDoc());
    const seat = r.seats()[0];
    r.api().select([seat.id], "replace");
    r.api().reorderSelection("front");

    const raised = r.node(seat.id)!;
    for (const other of r.nodes()) {
      if (other.id !== raised.id) expect(raised.zIndex).toBeGreaterThan(other.zIndex);
    }
  });

  it("lowers a node below everything else", () => {
    const r = rig(gridDoc());
    const seat = r.seats()[4];
    r.api().select([seat.id], "replace");
    r.api().reorderSelection("back");

    const lowered = r.node(seat.id)!;
    for (const other of r.nodes()) {
      if (other.id !== lowered.id) expect(lowered.zIndex).toBeLessThan(other.zIndex);
    }
  });

  it("turns the flag on, and undo turns it back off", () => {
    const r = rig(gridDoc());
    r.api().select([r.seats()[0].id], "replace");

    r.api().reorderSelection("front");
    expect(r.bundle.hasCustomZ).toBe(true);

    r.api().undo();
    expect(r.bundle.hasCustomZ).toBe(false);
  });

  it("actually changes what the renderer would paint last", () => {
    const r = rig(gridDoc());
    const seat = r.seats()[0];
    const before = orderForDraw(r.nodes(), r.bundle.hasCustomZ);
    expect(before[before.length - 1].id).not.toBe(seat.id);

    r.api().select([seat.id], "replace");
    r.api().reorderSelection("front");

    const after = orderForDraw(r.nodes(), r.bundle.hasCustomZ);
    expect(after[after.length - 1].id).toBe(seat.id);
  });

  it("moves a whole multi-node selection together", () => {
    const r = rig(gridDoc());
    const chosen = r
      .seats()
      .slice(0, 3)
      .map((s) => s.id);
    r.api().select(chosen, "replace");
    r.api().reorderSelection("front");

    const zs = chosen.map((id) => r.node(id)!.zIndex);
    expect(new Set(zs).size).toBe(1);
    const rest = r.nodes().filter((n) => !chosen.includes(n.id));
    for (const n of rest) expect(zs[0]).toBeGreaterThan(n.zIndex);
  });

  it("restores the previous zIndex on undo", () => {
    const r = rig(gridDoc());
    const before = r.nodes().map((n) => ({ id: n.id, z: n.zIndex }));

    r.api().selectAll();
    r.api().reorderSelection("back");
    r.api().undo();

    expect(r.nodes().map((n) => ({ id: n.id, z: n.zIndex }))).toEqual(before);
  });

  it("reorders blocks by array position, since they paint in document order", () => {
    const doc = gridDoc();
    doc.blocks.push(createBlockFromBounds("Second", { x: 0, y: 0, width: 10, height: 10 }, []));
    const r = rig(doc);
    const second = r.blocks()[1];

    r.api().select([second.id], "replace");
    r.api().reorderSelection("back");
    expect(r.blocks()[0].id).toBe(second.id);

    r.api().undo();
    expect(r.blocks()[1].id).toBe(second.id);
  });

  it("does nothing on an empty selection", () => {
    const r = rig(gridDoc());
    r.api().reorderSelection("front");
    expect(r.api().canUndo).toBe(false);
  });
});
