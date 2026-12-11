import { describe, expect, it } from "vitest";
import { emptyDoc, gridDoc, rig } from "../test/factory";

describe("undo restores the selection", () => {
  it("re-selects what a delete removed", () => {
    const r = rig(gridDoc());
    const chosen = r
      .seats()
      .slice(0, 3)
      .map((s) => s.id)
      .sort();

    r.api().select(chosen, "replace");
    r.api().deleteSelected();
    expect(r.selection()).toEqual([]);

    r.api().undo();
    expect(r.selection()).toEqual(chosen);
  });

  it("re-selects a deleted block along with its members", () => {
    const r = rig(gridDoc());
    const block = r.blocks()[0];

    r.api().select([block.id], "replace");
    r.api().deleteSelected();
    r.api().undo();

    expect(r.selection()).toEqual([block.id]);
    expect(r.blocks()).toHaveLength(1);
    expect(r.seats()).toHaveLength(9);
  });

  it("returns to the originals after undoing a duplicate", () => {
    const r = rig(gridDoc());
    const originals = r
      .seats()
      .slice(0, 2)
      .map((s) => s.id)
      .sort();

    r.api().select(originals, "replace");
    r.api().duplicateSelected();
    expect(r.selection()).not.toEqual(originals);

    r.api().undo();
    expect(r.selection()).toEqual(originals);
  });

  it("returns to the empty selection after undoing a paste into nothing", () => {
    const r = rig(gridDoc());
    r.api().select([r.seats()[0].id], "replace");
    r.api().copySelected();
    r.api().clearSelection();

    r.api().paste({ x: 0, y: 0 });
    expect(r.selection()).toHaveLength(1);

    r.api().undo();
    expect(r.selection()).toEqual([]);
  });

  it("restores the selection that existed before a seat was added", () => {
    const r = rig(gridDoc());
    const prior = [r.seats()[0].id];
    r.api().select(prior, "replace");

    r.api().addSeatAt(400, 400);
    expect(r.selection()).not.toEqual(prior);

    r.api().undo();
    expect(r.selection()).toEqual(prior);
  });

  it("restores the selection after undoing a generation", () => {
    const r = rig(gridDoc());
    const prior = r.selection();

    r.api().generateGrid(2, 2, 20, 500, 500);
    r.api().undo();
    expect(r.selection()).toEqual(prior);
  });

  it("leaves the selection alone across a move, which never changes it", () => {
    const r = rig(gridDoc());
    const chosen = r
      .seats()
      .slice(0, 4)
      .map((s) => s.id)
      .sort();
    r.api().select(chosen, "replace");

    const ctx = r.api().getMoveContext();
    r.api().moveBy(ctx.before, 12, 12);
    r.api().commitMove(ctx.before);
    r.api().undo();

    expect(r.selection()).toEqual(chosen);
  });

  it("does not resurrect a selection of things that are gone", () => {
    // Delete, undo (selection comes back), redo — nothing may point at a
    // node that no longer exists.
    const r = rig(gridDoc());
    r.api().select([r.seats()[0].id], "replace");
    r.api().deleteSelected();
    r.api().undo();
    r.api().redo();

    const live = new Set(r.nodes().map((n) => n.id));
    for (const id of r.selection()) expect(live.has(id)).toBe(true);
  });
});

describe("clearCanvas", () => {
  it("wipes the document and resets the camera", () => {
    const r = rig(gridDoc());
    r.bundle.camera.state.x = 250;
    r.bundle.camera.state.y = -80;
    r.bundle.camera.state.zoom = 3;

    r.api().clearCanvas();

    expect(r.nodes()).toEqual([]);
    expect(r.blocks()).toEqual([]);
    expect(r.bundle.camera.state).toEqual({ x: 0, y: 0, zoom: 1 });
  });

  it("restores the camera as well as the geometry on undo", () => {
    const r = rig(gridDoc());
    r.bundle.camera.state.x = 250;
    r.bundle.camera.state.y = -80;
    r.bundle.camera.state.zoom = 3;

    r.api().clearCanvas();
    r.api().undo();

    expect(r.seats()).toHaveLength(9);
    expect(r.blocks()).toHaveLength(1);
    expect(r.bundle.camera.state).toEqual({ x: 250, y: -80, zoom: 3 });
  });

  it("keeps the camera object identity, so the document still exports it", () => {
    const r = rig(gridDoc());
    r.bundle.camera.state.zoom = 2;

    r.api().clearCanvas();
    r.api().undo();

    // Camera and doc.camera are the same object by design; a reassignment
    // inside the command would silently break export.
    expect(r.doc().camera).toBe(r.bundle.camera.state);
    expect(JSON.parse(r.api().exportJSON()).camera.zoom).toBe(2);
  });

  it("re-clears on redo, camera included", () => {
    const r = rig(gridDoc());
    r.bundle.camera.state.zoom = 4;

    r.api().clearCanvas();
    r.api().undo();
    r.api().redo();

    expect(r.nodes()).toEqual([]);
    expect(r.bundle.camera.state.zoom).toBe(1);
  });

  it("restores the selection that was live before the clear", () => {
    const r = rig(gridDoc());
    const chosen = [r.seats()[0].id];
    r.api().select(chosen, "replace");

    r.api().clearCanvas();
    expect(r.selection()).toEqual([]);

    r.api().undo();
    expect(r.selection()).toEqual(chosen);
  });

  it("works on an already-empty document", () => {
    const r = rig(emptyDoc());
    r.api().clearCanvas();
    expect(r.nodes()).toEqual([]);
    r.api().undo();
    expect(r.nodes()).toEqual([]);
  });
});
