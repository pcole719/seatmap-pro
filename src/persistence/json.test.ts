import { describe, expect, it } from "vitest";
import { deserialize, migrate, serialize } from "./json";
import { DOC_VERSION } from "../editor/models/factory";
import { gridDoc } from "../test/factory";
import { isSeat } from "../editor/models";

describe("deserialize", () => {
  it("rejects input that is not JSON", () => {
    expect(() => deserialize("{ not json")).toThrow();
  });

  it("rejects JSON that is not an object", () => {
    expect(() => deserialize("42")).toThrow(/not an object/);
    expect(() => deserialize("null")).toThrow(/not an object/);
  });

  it("accepts an object with nothing in it", () => {
    const doc = deserialize("{}");
    expect(doc.nodes).toEqual([]);
    expect(doc.blocks).toEqual([]);
    expect(doc.version).toBe(DOC_VERSION);
  });
});

describe("round trip", () => {
  it("preserves a real document through serialize → deserialize", () => {
    const original = gridDoc(3, 3);
    const back = deserialize(serialize(original));

    expect(back.nodes).toHaveLength(original.nodes.length);
    expect(back.blocks).toHaveLength(original.blocks.length);
    expect(back.name).toBe(original.name);
    expect(back.camera).toEqual(original.camera);

    const a = original.nodes.filter(isSeat)[4];
    const b = back.nodes.filter(isSeat)[4];
    expect(b.id).toBe(a.id);
    expect(b.x).toBe(a.x);
    expect(b.label).toBe(a.label);
    expect(b.rowId).toBe(a.rowId);
    expect(b.metadata).toEqual(a.metadata);
  });

  it("keeps block membership intact", () => {
    const original = gridDoc(2, 2);
    const back = deserialize(serialize(original));
    expect(back.blocks[0].nodeIds).toEqual(original.blocks[0].nodeIds);
  });
});

describe("migrate — field defaults", () => {
  it("fills in every missing node field", () => {
    const doc = migrate({ nodes: [{ type: "seat" }] });
    const seat = doc.nodes[0];
    expect(seat.type).toBe("seat");
    expect(seat.x).toBe(0);
    expect(seat.width).toBe(18);
    expect(seat.rotation).toBe(0);
    expect(seat.visible).toBe(true);
    expect(seat.locked).toBe(false);
    expect(seat.id).toMatch(/^node_/);
  });

  it("defaults an untyped node to a seat", () => {
    expect(migrate({ nodes: [{ x: 5 }] }).nodes[0].type).toBe("seat");
  });

  it("folds an older file's scaleX/scaleY into the extents", () => {
    // The fields were removed in T2.9. A document carrying them must import to
    // the same visual size, not to the raw unscaled extents.
    const doc = migrate({
      nodes: [{ type: "seat", width: 10, height: 20, scaleX: 3, scaleY: 0.5 }],
    });
    expect(doc.nodes[0].width).toBe(30);
    expect(doc.nodes[0].height).toBe(10);
    expect("scaleX" in doc.nodes[0]).toBe(false);
  });

  it("ignores a persisted `selected` flag from an older file", () => {
    // The field was dropped from the model in T1.10; selection truth is the
    // store's Set. Old documents carrying it must still import cleanly.
    const doc = migrate({ nodes: [{ type: "seat", selected: true }] });
    expect(doc.nodes).toHaveLength(1);
    expect("selected" in doc.nodes[0]).toBe(false);
  });

  it("refreshes updatedAt but keeps createdAt", () => {
    const doc = migrate({ metadata: { createdAt: "2020-01-01T00:00:00.000Z" } });
    expect(doc.metadata.createdAt).toBe("2020-01-01T00:00:00.000Z");
    expect(doc.metadata.updatedAt).not.toBe("2020-01-01T00:00:00.000Z");
  });
});

describe("migrate — hostile input", () => {
  it("keeps an image node, which used to be dropped silently", () => {
    // `ImageNode` was in the model but had no branch here, so a floorplan
    // underlay vanished on the first export/import round trip.
    const doc = migrate({
      nodes: [{ type: "image", src: "data:image/png;base64,AAA", width: 400, opacity: 0.4 }],
    });
    expect(doc.nodes).toHaveLength(1);
    expect(doc.nodes[0]).toMatchObject({ type: "image", width: 400, opacity: 0.4 });
  });

  it("drops an image with no source, which is a hole not a node", () => {
    expect(migrate({ nodes: [{ type: "image" }] }).nodes).toEqual([]);
  });

  it("clamps image opacity to 0-1", () => {
    const doc = migrate({ nodes: [{ type: "image", src: "x", opacity: 5 }] });
    expect(doc.nodes[0]).toMatchObject({ opacity: 1 });
  });

  it("drops node types it does not understand", () => {
    const doc = migrate({
      nodes: [{ type: "seat" }, { type: "hologram" }, { type: "label" }],
    });
    expect(doc.nodes.map((n) => n.type)).toEqual(["seat", "label"]);
  });

  it("falls back on an unknown seat shape and status", () => {
    const doc = migrate({
      nodes: [{ type: "seat", shape: "trapezoid", status: "on-fire" }],
    });
    const seat = doc.nodes[0];
    expect(isSeat(seat) && seat.shape).toBe("circle");
    expect(isSeat(seat) && seat.status).toBe("available");
  });

  it("falls back on an unknown block shape", () => {
    expect(migrate({ blocks: [{ shape: "blob" }] }).blocks[0].shape).toBe("roundedRectangle");
  });

  it("coerces non-numeric coordinates to their defaults", () => {
    const doc = migrate({ nodes: [{ type: "seat", x: "left", y: null, width: NaN }] });
    expect(doc.nodes[0].x).toBe(0);
    expect(doc.nodes[0].y).toBe(0);
    expect(doc.nodes[0].width).toBe(18);
  });

  it("rejects Infinity, which would poison every bounds calculation", () => {
    expect(migrate({ nodes: [{ type: "seat", x: Infinity }] }).nodes[0].x).toBe(0);
  });

  it("survives nodes and blocks being the wrong type entirely", () => {
    const doc = migrate({ nodes: "lots", blocks: 3 });
    expect(doc.nodes).toEqual([]);
    expect(doc.blocks).toEqual([]);
  });

  it("keeps only string entries in nodeIds", () => {
    // Nodes must exist, or the referential-integrity prune (T1.9) drops the
    // surviving strings too — which is the correct behaviour, just not what
    // this test is about.
    const doc = migrate({
      nodes: [
        { type: "seat", id: "a" },
        { type: "seat", id: "b" },
      ],
      blocks: [{ nodeIds: ["a", 7, null, "b"] }],
    });
    expect(doc.blocks[0].nodeIds).toEqual(["a", "b"]);
  });

  it("drops every nodeId when the block's members are all missing", () => {
    const doc = migrate({ blocks: [{ nodeIds: ["a", 7, null, "b"] }] });
    expect(doc.blocks[0].nodeIds).toEqual([]);
  });

  it("defaults a missing camera", () => {
    expect(migrate({}).camera).toEqual({ x: 0, y: 0, zoom: 1 });
  });

  it("falls back when the camera is not an object", () => {
    expect(migrate({ camera: "far" }).camera).toEqual({ x: 0, y: 0, zoom: 1 });
  });

  it("keeps a label's kind only when it is a real kind", () => {
    const doc = migrate({
      nodes: [
        { type: "label", kind: "row", refId: "r1" },
        { type: "label", kind: "diagonal" },
      ],
    });
    expect(doc.nodes.map((n) => (n.type === "label" ? n.kind : null))).toEqual(["row", "block"]);
  });
});

/** Written as `it.fails` when the review flagged finding C8; the modifier came
 *  off when T1.9 landed the behaviour. */
describe("migrate — referential integrity", () => {
  it("drops nodeIds that reference no node", () => {
    const doc = migrate({
      nodes: [{ type: "seat", id: "s1" }],
      blocks: [{ id: "b1", nodeIds: ["s1", "ghost"] }],
    });
    expect(doc.blocks[0].nodeIds).toEqual(["s1"]);
  });

  it("de-duplicates colliding node ids", () => {
    const doc = migrate({
      nodes: [
        { type: "seat", id: "dup" },
        { type: "seat", id: "dup" },
      ],
    });
    expect(new Set(doc.nodes.map((n) => n.id)).size).toBe(2);
  });

  it("clamps camera zoom to the range the Camera accepts", () => {
    expect(migrate({ camera: { x: 0, y: 0, zoom: 1e9 } }).camera.zoom).toBe(8);
    expect(migrate({ camera: { x: 0, y: 0, zoom: 0.0001 } }).camera.zoom).toBe(0.05);
    expect(migrate({ camera: { x: 0, y: 0, zoom: 2 } }).camera.zoom).toBe(2);
  });

  it("keeps the surviving members when only some ids dangle", () => {
    const doc = migrate({
      nodes: [
        { type: "seat", id: "s1" },
        { type: "seat", id: "s2" },
      ],
      blocks: [{ id: "b1", nodeIds: ["s1", "ghost", "s2"] }],
    });
    expect(doc.blocks[0].nodeIds).toEqual(["s1", "s2"]);
  });

  it("de-duplicates block ids too", () => {
    const doc = migrate({ blocks: [{ id: "dup" }, { id: "dup" }] });
    expect(new Set(doc.blocks.map((b) => b.id)).size).toBe(2);
  });

  it("leaves a clean document untouched", () => {
    const doc = migrate({
      nodes: [{ type: "seat", id: "s1" }],
      blocks: [{ id: "b1", nodeIds: ["s1"] }],
    });
    expect(doc.nodes[0].id).toBe("s1");
    expect(doc.blocks[0].nodeIds).toEqual(["s1"]);
  });

  it("accepts an unknown future version rather than refusing the file", () => {
    // No migration is registered for it, so the fields are read as-is and the
    // document is stamped with the current version.
    const doc = migrate({ version: "99.0", nodes: [{ type: "seat", id: "s1" }] });
    expect(doc.version).toBe(DOC_VERSION);
    expect(doc.nodes).toHaveLength(1);
  });
});
