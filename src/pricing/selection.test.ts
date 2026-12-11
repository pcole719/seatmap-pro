import { describe, expect, it } from "vitest";
import { gridDoc, rig } from "../test/factory";
import { isSeat } from "../editor/models";
import { SpatialIndex } from "../editor/engine/SpatialIndex";
import {
  applyGesture,
  handleAt,
  laneHandles,
  seatScale,
  seatsAlong,
  seatsInBlock,
  seatsInColumn,
  seatsInRow,
} from "./selection";

const indexed = (doc: ReturnType<typeof gridDoc>) => {
  const index = new SpatialIndex();
  index.build(doc.nodes);
  return index;
};

describe("selecting by structure", () => {
  it("takes every seat a block claims", () => {
    const doc = gridDoc(3, 4);
    expect(seatsInBlock(doc, doc.blocks[0].id)).toHaveLength(12);
  });

  it("has nothing for a block that is not there", () => {
    expect(seatsInBlock(gridDoc(2, 2), "ghost")).toEqual([]);
  });

  it("agrees with the editor about what a row is", () => {
    // Two answers to "what is in this row" is one answer too many, so this
    // goes by `rowId` exactly as `selectRow` does.
    const doc = gridDoc(3, 4);
    const r = rig(doc);
    const rowId = r.seats()[0].rowId;
    r.api().selectRow(rowId);

    expect(seatsInRow(r.doc(), rowId).sort()).toEqual(r.selection());
  });

  it("agrees with the editor about what a column is", () => {
    const doc = gridDoc(3, 4);
    const r = rig(doc);
    const columnId = r.seats()[0].columnId;
    r.api().selectColumn(columnId);

    expect(seatsInColumn(r.doc(), columnId).sort()).toEqual(r.selection());
  });
});

describe("painting across seats", () => {
  it("catches every seat under a fast drag", () => {
    // The property that matters: sampling only the pointer's position at 60fps
    // leaves a dotted line of misses across a dense stand.
    const doc = gridDoc(1, 20, 26);
    const seats = doc.nodes.filter(isSeat);
    const from = { x: seats[0].x, y: seats[0].y };
    const to = { x: seats[seats.length - 1].x, y: seats[seats.length - 1].y };

    const hit = seatsAlong(indexed(doc), from, to, 1, seatScale(doc));
    expect(hit).toHaveLength(20);
  });

  it("misses nothing however few frames the drag took", () => {
    const doc = gridDoc(6, 6, 26);
    const seats = doc.nodes.filter(isSeat);
    const index = indexed(doc);
    // One enormous step, as a drag that jumped half the venue in a frame.
    const hit = seatsAlong(
      index,
      { x: seats[0].x, y: seats[0].y },
      { x: seats[5].x, y: seats[5].y },
      1,
      seatScale(doc),
    );
    expect(hit).toHaveLength(6);
  });

  it("finds nothing where there are no seats", () => {
    const doc = gridDoc(2, 2);
    expect(seatsAlong(indexed(doc), { x: 9000, y: 9000 }, { x: 9100, y: 9100 }, 1, 24)).toEqual([]);
  });

  it("handles a drag that never moved", () => {
    const doc = gridDoc(2, 2);
    const seat = doc.nodes.filter(isSeat)[0];
    const p = { x: seat.x, y: seat.y };
    expect(seatsAlong(indexed(doc), p, p, 1, seatScale(doc))).toEqual([seat.id]);
  });
});

describe("combining gestures", () => {
  it("adds across gestures rather than replacing", () => {
    // A block, then two rows, then a hand-painted patch is one selection.
    // Replacing on each gesture makes a mixed selection impossible to build,
    // which is most of what pricing a real venue involves.
    let set = new Set<string>();
    set = applyGesture(set, ["a", "b"], "add");
    set = applyGesture(set, ["c"], "add");
    expect([...set].sort()).toEqual(["a", "b", "c"]);
  });

  it("removes with the modifier", () => {
    const set = applyGesture(new Set(["a", "b", "c"]), ["b"], "remove");
    expect([...set].sort()).toEqual(["a", "c"]);
  });

  it("does not mutate the set it was given", () => {
    const original = new Set(["a"]);
    applyGesture(original, ["b"], "add");
    expect([...original]).toEqual(["a"]);
  });

  it("ignores a seat already in the set", () => {
    const set = applyGesture(new Set(["a"]), ["a"], "add");
    expect(set.size).toBe(1);
  });
});

describe("pricing writes once, for any size of selection", () => {
  it("sets a tier on two thousand seats as one undo step", () => {
    const doc = gridDoc(40, 50); // 2,000 seats
    const r = rig(doc);
    const ids = r.seats().map((s) => s.id);
    const revBefore = r.api().rev;

    r.api().setSeatCategory(ids, "tier-1");

    expect(r.seats().every((s) => s.metadata.categoryId === "tier-1")).toBe(true);
    // One revision, so one render — not two thousand.
    expect(r.api().rev).toBe(revBefore + 1);

    r.api().undo();
    expect(r.seats().every((s) => s.metadata.categoryId === undefined)).toBe(true);
  });

  it("prices two thousand seats individually as one undo step", () => {
    const r = rig(gridDoc(40, 50));
    const ids = r.seats().map((s) => s.id);
    r.api().setSeatPriceOverride(ids, 12.5);
    expect(r.seats().every((s) => s.metadata.priceOverride === 12.5)).toBe(true);
    r.api().undo();
    expect(r.seats().every((s) => s.metadata.priceOverride === undefined)).toBe(true);
  });

  it("never moves a seat", () => {
    // The pricing view writes prices and nothing else; geometry is not its
    // business and a stray transform here would be invisible until export.
    const r = rig(gridDoc(4, 4));
    const before = r.positions();
    r.api().setSeatCategory(
      r.seats().map((s) => s.id),
      "tier-1",
    );
    expect(r.positions()).toEqual(before);
  });
});

describe("row and column handles", () => {
  it("offers one handle per row and per column", () => {
    const doc = gridDoc(3, 4);
    const handles = laneHandles(doc, doc.blocks[0].id);
    expect(handles.filter((h) => h.kind === "row")).toHaveLength(3);
    expect(handles.filter((h) => h.kind === "column")).toHaveLength(4);
  });

  it("carries the lane's id, which is what the selection needs", () => {
    // A drawn label has only text; the handle has to name the row it selects.
    const doc = gridDoc(2, 2);
    const handle = laneHandles(doc, doc.blocks[0].id).find((h) => h.kind === "row")!;
    expect(seatsInRow(doc, handle.id)).toHaveLength(2);
  });

  it("sits outside the block, on the side its lane runs from", () => {
    const doc = gridDoc(2, 2);
    const block = doc.blocks[0];
    const handles = laneHandles(doc, block.id);
    for (const h of handles.filter((x) => x.kind === "row")) {
      expect(h.x).toBeLessThan(block.x - block.width / 2);
    }
    for (const h of handles.filter((x) => x.kind === "column")) {
      expect(h.y).toBeLessThan(block.y - block.height / 2);
    }
  });

  it("has none for an empty or missing block", () => {
    expect(laneHandles(gridDoc(2, 2), "ghost")).toEqual([]);
    const doc = gridDoc(2, 2);
    doc.blocks[0].nodeIds = [];
    expect(laneHandles(doc, doc.blocks[0].id)).toEqual([]);
  });

  it("is hit within its own box and nowhere else", () => {
    const doc = gridDoc(2, 2);
    const handles = laneHandles(doc, doc.blocks[0].id);
    const target = handles[0];
    expect(handleAt(handles, { x: target.x, y: target.y })).toBe(target);
    expect(handleAt(handles, { x: target.x + 500, y: target.y })).toBeNull();
  });
});
