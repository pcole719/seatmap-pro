import { describe, expect, it } from "vitest";
import { gridDoc, rig } from "../test/factory";
import { doubleClaimed } from "../editor/models/membership";
import { migrate } from "../persistence/json";
import { createBlockFromBounds } from "../editor/models/factory";

describe("a node belongs to at most one block", () => {
  it("holds for a freshly built document", () => {
    const r = rig(gridDoc());
    expect(doubleClaimed(r.doc())).toEqual([]);
  });

  it("moves seats out of their old block when a new one wraps them", () => {
    const r = rig(gridDoc());
    const original = r.blocks()[0];
    const taken = r.seats().slice(0, 3);

    r.api().select(
      taken.map((s) => s.id),
      "replace",
    );
    r.api().createBlockFromSelection("Inner");

    const inner = r.blocks().find((b) => b.name === "Inner")!;
    expect(inner.nodeIds).toHaveLength(3);
    expect(r.block(original.id)!.nodeIds).toHaveLength(6);
    expect(doubleClaimed(r.doc())).toEqual([]);
  });

  it("gives the seats back to the original block on undo", () => {
    const r = rig(gridDoc());
    const original = r.blocks()[0];
    const membershipBefore = [...original.nodeIds];

    r.api().select(
      r
        .seats()
        .slice(0, 3)
        .map((s) => s.id),
      "replace",
    );
    r.api().createBlockFromSelection("Inner");
    r.api().undo();

    expect(r.blocks()).toHaveLength(1);
    expect(r.block(original.id)!.nodeIds).toEqual(membershipBefore);
    expect(doubleClaimed(r.doc())).toEqual([]);
  });

  it("survives redo", () => {
    const r = rig(gridDoc());
    r.api().select([r.seats()[0].id], "replace");
    r.api().createBlockFromSelection("Inner");
    r.api().undo();
    r.api().redo();
    expect(doubleClaimed(r.doc())).toEqual([]);
  });

  it("repairs a document that arrives with two blocks claiming a node", () => {
    const doc = migrate({
      nodes: [
        { type: "seat", id: "s1" },
        { type: "seat", id: "s2" },
      ],
      blocks: [
        { id: "b1", nodeIds: ["s1", "s2"] },
        { id: "b2", nodeIds: ["s2"] },
      ],
    });
    expect(doubleClaimed(doc)).toEqual([]);
    // Document order decides: the first block keeps what it claimed.
    expect(doc.blocks[0].nodeIds).toEqual(["s1", "s2"]);
    expect(doc.blocks[1].nodeIds).toEqual([]);
  });

  it("holds after a duplicate, which copies a block and its members", () => {
    const r = rig(gridDoc());
    r.api().select([r.blocks()[0].id], "replace");
    r.api().duplicateSelected();
    expect(doubleClaimed(r.doc())).toEqual([]);
  });

  it("holds after ungrouping and re-wrapping", () => {
    const r = rig(gridDoc());
    r.api().ungroupBlock(r.blocks()[0].id);
    r.api().selectAll();
    r.api().createBlockFromSelection("Again");
    expect(doubleClaimed(r.doc())).toEqual([]);
  });

  it("is not disturbed by a block that shares no members", () => {
    const doc = gridDoc();
    doc.blocks.push(createBlockFromBounds("Far", { x: 900, y: 900, width: 20, height: 20 }, []));
    const r = rig(doc);

    r.api().select([r.seats()[0].id], "replace");
    r.api().createBlockFromSelection("Inner");

    expect(r.blocks().find((b) => b.name === "Far")!.nodeIds).toEqual([]);
    expect(doubleClaimed(r.doc())).toEqual([]);
  });
});
