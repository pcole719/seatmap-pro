import { describe, expect, it } from "vitest";
import { rig, gridDoc } from "../test/factory";
import { doubleClaimed, doubleClaimedBlocks } from "../editor/models/membership";
import {
  floorOfBlock,
  hiddenBlockIds,
  hiddenNodeIds,
  sectionOfBlock,
  sortedFloors,
  visibleBlocks,
} from "../editor/models/venue";
import { deserialize, serialize } from "../persistence/json";
import { decodeCompact, encodeCompact } from "../persistence/compact";

const firstFloor = (r: ReturnType<typeof rig>) => r.doc().floors![0];
const firstSection = (r: ReturnType<typeof rig>) => r.doc().sections![0];

describe("floors", () => {
  it("adds, renames and reorders as undoable steps", () => {
    const r = rig(gridDoc(2, 2));
    r.api().addFloor("Stalls", 0);
    expect(firstFloor(r).name).toBe("Stalls");

    r.api().renameFloor(firstFloor(r).id, "Ground");
    expect(firstFloor(r).name).toBe("Ground");
    r.api().undo();
    expect(firstFloor(r).name).toBe("Stalls");

    r.api().setFloorLevel(firstFloor(r).id, 3);
    expect(firstFloor(r).level).toBe(3);
    r.api().undo();
    expect(firstFloor(r).level).toBe(0);
  });

  it("orders bottom to top whatever order they were added in", () => {
    const r = rig(gridDoc(2, 2));
    r.api().addFloor("Balcony", 2);
    r.api().addFloor("Stalls", 0);
    expect(sortedFloors(r.doc()).map((f) => f.name)).toEqual(["Stalls", "Balcony"]);
  });

  it("deleting a floor leaves its sections, merely unplaced", () => {
    // A floor is a label over sections, the same way a section is a label over
    // blocks. Removing the label must not remove what it described.
    const r = rig(gridDoc(2, 2));
    r.api().addFloor("Balcony", 1);
    const floorId = firstFloor(r).id;
    r.api().addSection("Upper", floorId);

    r.api().deleteFloor(floorId);
    expect(r.doc().floors).toHaveLength(0);
    expect(r.doc().sections).toHaveLength(1);
    expect(r.doc().sections![0].floorId).toBeUndefined();
  });

  it("undo puts a deleted floor back at its original index and re-places its sections", () => {
    const r = rig(gridDoc(2, 2));
    r.api().addFloor("A", 0);
    r.api().addFloor("B", 1);
    const a = r.doc().floors![0].id;
    r.api().addSection("On A", a);

    r.api().deleteFloor(a);
    r.api().undo();

    expect(r.doc().floors!.map((f) => f.name)).toEqual(["A", "B"]);
    expect(r.doc().sections![0].floorId).toBe(a);
  });
});

describe("sections", () => {
  it("claims a block, and reassigning detaches it from the old owner", () => {
    const r = rig(gridDoc(2, 2));
    const blockId = r.doc().blocks[0].id;
    r.api().addSection("Left");
    r.api().addSection("Right");
    const [left, right] = r.doc().sections!;

    r.api().assignBlockToSection(blockId, left.id);
    expect(sectionOfBlock(r.doc(), blockId)?.id).toBe(left.id);

    r.api().assignBlockToSection(blockId, right.id);
    expect(sectionOfBlock(r.doc(), blockId)?.id).toBe(right.id);
    // The rule that matters: one parent, never two.
    expect(doubleClaimedBlocks(r.doc())).toEqual([]);
  });

  it("undo restores the previous ownership exactly", () => {
    const r = rig(gridDoc(2, 2));
    const blockId = r.doc().blocks[0].id;
    r.api().addSection("Left");
    r.api().addSection("Right");
    const [left, right] = r.doc().sections!;
    r.api().assignBlockToSection(blockId, left.id);
    r.api().assignBlockToSection(blockId, right.id);

    r.api().undo();
    expect(sectionOfBlock(r.doc(), blockId)?.id).toBe(left.id);
  });

  it("deleting a section keeps every block and every seat", () => {
    // The opposite of the block/node rule, and deliberate: blocks own nodes,
    // sections only reference blocks.
    const r = rig(gridDoc(3, 3));
    const seats = r.seats().length;
    const blockId = r.doc().blocks[0].id;
    r.api().addSection("Stalls");
    r.api().assignBlockToSection(blockId, firstSection(r).id);

    r.api().deleteSection(firstSection(r).id);
    expect(r.doc().sections).toHaveLength(0);
    expect(r.doc().blocks).toHaveLength(1);
    expect(r.seats()).toHaveLength(seats);
  });

  it("a section's floor is single-parent by construction", () => {
    const r = rig(gridDoc(2, 2));
    r.api().addFloor("A", 0);
    r.api().addFloor("B", 1);
    const [a, b] = r.doc().floors!;
    r.api().addSection("S", a.id);
    r.api().assignSectionToFloor(firstSection(r).id, b.id);
    // One field, so reassigning *is* the detach — no enforcement needed.
    expect(firstSection(r).floorId).toBe(b.id);
  });

  it("leaves node membership entirely alone", () => {
    const r = rig(gridDoc(3, 3));
    r.api().addSection("Stalls");
    r.api().assignBlockToSection(r.doc().blocks[0].id, firstSection(r).id);
    r.api().deleteSection(firstSection(r).id);
    expect(doubleClaimed(r.doc())).toEqual([]);
  });
});

describe("a floor is a filter", () => {
  const venue = () => {
    const r = rig(gridDoc(3, 3));
    r.api().addFloor("Stalls", 0);
    r.api().addFloor("Balcony", 1);
    const [stalls, balcony] = r.doc().floors!;
    r.api().addSection("Front", stalls.id);
    r.api().addSection("Upper", balcony.id);
    const [front] = r.doc().sections!;
    r.api().assignBlockToSection(r.doc().blocks[0].id, front.id);
    return { r, stalls, balcony };
  };

  it("hides nothing when no floor is active", () => {
    const { r } = venue();
    expect(hiddenBlockIds(r.doc(), null).size).toBe(0);
    expect(visibleBlocks(r.doc(), null)).toHaveLength(1);
  });

  it("hides the blocks of every other floor", () => {
    const { r, balcony } = venue();
    const hidden = hiddenBlockIds(r.doc(), balcony.id);
    expect(hidden.has(r.doc().blocks[0].id)).toBe(true);
    expect(visibleBlocks(r.doc(), balcony.id)).toHaveLength(0);
  });

  it("hides the seats inside them, so they leave hit testing too", () => {
    const { r, balcony } = venue();
    // A block you cannot see but can still click is worse than either.
    expect(hiddenNodeIds(r.doc(), balcony.id).size).toBe(r.doc().blocks[0].nodeIds.length);
    expect(hiddenNodeIds(r.doc(), r.doc().floors![0].id).size).toBe(0);
  });

  it("keeps a block on no floor visible from every floor", () => {
    // Unplaced, not hidden. Dropping them the moment someone adds a first
    // floor would make the feature look like it deleted their venue.
    const { r, balcony } = venue();
    r.api().assignBlockToSection(r.doc().blocks[0].id, null);
    expect(hiddenBlockIds(r.doc(), balcony.id).size).toBe(0);
  });

  it("takes the hidden set out of the hit test", () => {
    const { r, balcony } = venue();
    r.api().setActiveFloor(balcony.id);
    const seat = r.seats()[0];
    expect(r.bundle.selection.hitTest(r.doc(), { x: seat.x, y: seat.y }, 1)).toBeNull();

    r.api().setActiveFloor(null);
    expect(r.bundle.selection.hitTest(r.doc(), { x: seat.x, y: seat.y }, 1)).not.toBeNull();
  });

  it("is a lens, not an edit: switching floors is not undoable", () => {
    const { r, balcony } = venue();
    const before = r.api().canUndo;
    r.api().setActiveFloor(balcony.id);
    expect(r.api().canUndo).toBe(before);
    expect(r.api().activeFloorId).toBe(balcony.id);
  });
});

describe("structure survives persistence", () => {
  const built = () => {
    const doc = gridDoc(2, 2);
    doc.floors = [{ id: "f1", name: "Stalls", level: 0 }];
    doc.sections = [{ id: "s1", name: "Front", floorId: "f1", blockIds: [doc.blocks[0].id] }];
    return doc;
  };

  it("round-trips through export and import", () => {
    const back = deserialize(serialize(built()));
    expect(back.floors).toHaveLength(1);
    expect(back.sections![0].blockIds).toHaveLength(1);
    expect(floorOfBlock(back, back.blocks[0].id)?.name).toBe("Stalls");
  });

  it("round-trips through the compact codec", () => {
    const back = decodeCompact(encodeCompact(built()));
    expect(back.sections![0].floorId).toBe("f1");
  });

  it("prunes a section pointing at a block that is gone", () => {
    const doc = built();
    doc.sections![0].blockIds.push("ghost");
    expect(deserialize(serialize(doc)).sections![0].blockIds).toHaveLength(1);
  });

  it("drops a floor reference nothing defines", () => {
    const doc = built();
    doc.sections![0].floorId = "nowhere";
    expect(deserialize(serialize(doc)).sections![0].floorId).toBeUndefined();
  });

  it("resolves a block claimed by two sections in favour of the first", () => {
    const doc = built();
    doc.sections!.push({ id: "s2", name: "Second", blockIds: [doc.blocks[0].id] });
    const back = deserialize(serialize(doc));
    expect(doubleClaimedBlocks(back)).toEqual([]);
    expect(back.sections![0].blockIds).toHaveLength(1);
    expect(back.sections![1].blockIds).toHaveLength(0);
  });

  it("leaves a document with no structure without the fields", () => {
    const back = deserialize(serialize(gridDoc(2, 2)));
    expect(back.floors).toBeUndefined();
    expect(back.sections).toBeUndefined();
  });
});
