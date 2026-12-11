import { describe, expect, it } from "vitest";
import { decodeCompact, encodeCompact } from "./compact";
import { serialize } from "./json";
import { emptyDoc, gridDoc, stressDoc } from "../test/factory";
import { createLabel, createSeat } from "../editor/models/factory";
import { createCategory } from "../editor/models/categories";
import type { SeatmapDocument } from "../editor/models";

/**
 * The round trip must be lossless.
 *
 * Compared structurally rather than as strings: JSON key order follows
 * insertion order, and `createDocument` already emits `blocks` before `nodes`
 * while `migrate()` does the reverse — so the existing import/export pipeline
 * never preserved byte order either. What must survive is the content.
 */
const roundTrips = (doc: SeatmapDocument): void => {
  const back = decodeCompact(encodeCompact(doc));
  expect(JSON.parse(serialize(back))).toEqual(JSON.parse(serialize(doc)));
};

describe("round trip", () => {
  it("preserves an empty document", () => {
    roundTrips(emptyDoc());
  });

  it("preserves a grid with a block", () => {
    roundTrips(gridDoc());
  });

  it("preserves seats, labels and blocks together", () => {
    const doc = gridDoc();
    doc.nodes.push(createLabel({ x: 0, y: -80, text: "A", kind: "row", refId: "row_0" }));
    doc.nodes.push(createLabel({ x: 0, y: 80, text: "1", kind: "column", refId: "col_0" }));
    roundTrips(doc);
  });

  it("preserves node order when types are interleaved", () => {
    const doc = gridDoc();
    // Slot a label between seats, which is what a paste or an undo produces.
    doc.nodes.splice(4, 0, createLabel({ x: 0, y: 0, text: "mid", kind: "block", refId: "b" }));
    const back = decodeCompact(encodeCompact(doc));
    expect(back.nodes.map((n) => n.type)).toEqual(doc.nodes.map((n) => n.type));
    expect(back.nodes.map((n) => n.id)).toEqual(doc.nodes.map((n) => n.id));
  });

  it("preserves a renamed label that is not row + column", () => {
    const doc = emptyDoc();
    const seat = createSeat({ x: 0, y: 0, row: "A", column: "1" });
    seat.label = "Wheelchair bay";
    doc.nodes.push(seat);
    roundTrips(doc);
  });

  it("preserves seat metadata, status and shape", () => {
    const doc = emptyDoc();
    const seat = createSeat({ x: 5, y: 6, category: "Premium", accessible: true });
    seat.status = "sold";
    seat.shape = "rounded";
    doc.nodes.push(seat);
    roundTrips(doc);
  });

  it("preserves custom SVG markup", () => {
    const doc = emptyDoc();
    const seat = createSeat({ x: 0, y: 0 });
    seat.shape = "custom";
    seat.svg = '<svg viewBox="0 0 4 4"><rect width="4" height="4"/></svg>';
    doc.nodes.push(seat);
    roundTrips(doc);
  });

  it("preserves locked, hidden and z-ordered nodes", () => {
    const doc = gridDoc();
    doc.nodes[0].locked = true;
    doc.nodes[1].visible = false;
    doc.nodes[2].zIndex = 7;
    roundTrips(doc);
  });

  it("preserves fractional coordinates exactly", () => {
    const doc = emptyDoc();
    doc.nodes.push(createSeat({ x: 0.1 + 0.2, y: -1 / 3 }));
    roundTrips(doc);
  });

  it("preserves categories and the seats that reference them", () => {
    const doc = gridDoc();
    const premium = createCategory("Premium", 0, 42);
    doc.categories = [premium];
    const seat = doc.nodes.find((n) => n.type === "seat")!;
    if (seat.type === "seat") seat.metadata.categoryId = premium.id;
    roundTrips(doc);
  });

  it("preserves obstructed, held and killed seats", () => {
    const doc = gridDoc();
    const seats = doc.nodes.filter((n) => n.type === "seat");
    if (seats[0].type === "seat") seats[0].metadata.obstructed = true;
    if (seats[1].type === "seat") seats[1].metadata.held = true;
    if (seats[2].type === "seat") seats[2].metadata.killed = true;
    if (seats[3].type === "seat") seats[3].metadata.companionTo = seats[4].id;
    roundTrips(doc);
  });

  it("preserves every flag on one seat at once", () => {
    const doc = gridDoc();
    const seat = doc.nodes.find((n) => n.type === "seat")!;
    if (seat.type === "seat") {
      seat.locked = true;
      seat.visible = false;
      seat.metadata.accessible = true;
      seat.metadata.obstructed = true;
      seat.metadata.held = true;
      seat.metadata.killed = true;
    }
    roundTrips(doc);
  });

  it("preserves the camera and metadata", () => {
    const doc = gridDoc();
    doc.camera = { x: -12.5, y: 900, zoom: 3.25 };
    doc.name = "Royal Albert Hall";
    roundTrips(doc);
  });
});

describe("size", () => {
  it("keeps a 10,000-seat venue well under the localStorage quota", () => {
    const doc = stressDoc(10_000);
    const compact = encodeCompact(doc).length;
    const verbose = serialize(doc).length;

    expect(compact).toBeLessThan(1_000_000);
    // The point of the exercise: several times smaller than the export format.
    expect(compact).toBeLessThan(verbose / 3);
  });

  it("collapses a uniform column to a single value", () => {
    // Every seat in a stress grid shares width, height, rotation and status.
    const encoded = encodeCompact(stressDoc(500));
    expect(encoded).toContain('"w":18');
    expect(encoded).toContain('"rot":0');
  });
});

describe("compatibility", () => {
  it("reads a plain exported document, not just its own format", () => {
    const doc = gridDoc();
    const back = decodeCompact(serialize(doc));
    expect(back.nodes).toHaveLength(doc.nodes.length);
    expect(back.blocks[0].nodeIds).toEqual(doc.blocks[0].nodeIds);
  });

  it("runs a plain document through migrate, so it is repaired on the way in", () => {
    const back = decodeCompact(
      JSON.stringify({
        nodes: [{ type: "seat", id: "s1" }],
        blocks: [{ id: "b", nodeIds: ["ghost"] }],
      }),
    );
    expect(back.blocks[0].nodeIds).toEqual([]);
  });

  it("rejects input that is not an object", () => {
    expect(() => decodeCompact("42")).toThrow(/not an object/);
  });

  it("rejects unparseable text", () => {
    expect(() => decodeCompact("{oops")).toThrow();
  });
});
