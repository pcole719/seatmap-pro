import { describe, expect, it } from "vitest";
import { emptyDoc, gridDoc, rig } from "../test/factory";
import { isFurniture, isZone } from "../editor/models";
import { capacityOf } from "../editor/models/capacity";
import { decodeCompact, encodeCompact } from "../persistence/compact";
import { serialize } from "../persistence/json";

describe("general-admission zones", () => {
  it("adds a zone with a capacity", () => {
    const r = rig(emptyDoc());
    r.api().addZone(100, 100, 250, "Lawn");

    const zone = r.nodes().find(isZone)!;
    expect(zone).toMatchObject({ name: "Lawn", capacity: 250 });
    expect(r.selection()).toEqual([zone.id]);
  });

  it("undoes and redoes as one step", () => {
    const r = rig(emptyDoc());
    r.api().addZone(0, 0);
    r.api().undo();
    expect(r.nodes()).toHaveLength(0);
    r.api().redo();
    expect(r.nodes()).toHaveLength(1);
  });

  it("counts toward capacity without inventing seats", () => {
    const r = rig(gridDoc());
    r.api().addZone(400, 400, 250, "Lawn");

    const report = capacityOf(r.doc());
    expect(report.total).toBe(9); // seats only
    expect(report.standing).toBe(250);
    expect(report.totalCapacity).toBe(259);
    expect(report.sellable).toBe(259);
  });

  it("is indexed, so it can be clicked", () => {
    const r = rig(emptyDoc());
    r.api().addZone(300, 300);
    const zone = r.nodes().find(isZone)!;
    expect(r.bundle.index.queryPoint({ x: 300, y: 300 }).some((n) => n.id === zone.id)).toBe(true);
  });

  it("round-trips through the export format", () => {
    const r = rig(emptyDoc());
    r.api().addZone(10, 20, 75, "Pit");
    const back = JSON.parse(serialize(r.doc()));
    expect(back.nodes[0]).toMatchObject({ type: "zone", capacity: 75, name: "Pit" });
  });

  it("round-trips through the compact autosave", () => {
    const r = rig(emptyDoc());
    r.api().addZone(10, 20, 75, "Pit");
    const back = decodeCompact(encodeCompact(r.doc()));
    expect(back.nodes[0]).toMatchObject({ type: "zone", capacity: 75, name: "Pit" });
  });
});

describe("non-seat furniture", () => {
  it("adds a stage with a sensible default size", () => {
    const r = rig(emptyDoc());
    r.api().addFurniture("stage", 0, -200);

    const stage = r.nodes().find(isFurniture)!;
    expect(stage).toMatchObject({ kind: "stage", label: "Stage" });
    expect(stage.width).toBeGreaterThan(stage.height);
  });

  it("supports every kind the model declares", () => {
    const r = rig(emptyDoc());
    const kinds = [
      "stage",
      "aisle",
      "stairs",
      "entrance",
      "exit",
      "barrier",
      "restroom",
      "bar",
    ] as const;
    for (const k of kinds) r.api().addFurniture(k, 0, 0);
    expect(r.nodes().filter(isFurniture)).toHaveLength(kinds.length);
  });

  it("never counts as capacity", () => {
    const r = rig(gridDoc());
    r.api().addFurniture("stage", 0, -300);
    const report = capacityOf(r.doc());
    expect(report.total).toBe(9);
    expect(report.totalCapacity).toBe(9);
  });

  it("round-trips through both formats", () => {
    const r = rig(emptyDoc());
    r.api().addFurniture("bar", 50, 60);

    const viaJson = JSON.parse(serialize(r.doc()));
    expect(viaJson.nodes[0]).toMatchObject({ type: "furniture", kind: "bar" });

    const viaCompact = decodeCompact(encodeCompact(r.doc()));
    expect(viaCompact.nodes[0]).toMatchObject({ type: "furniture", kind: "bar", label: "Bar" });
  });

  it("falls back to a stage for an unknown kind on import", () => {
    const r = rig(emptyDoc());
    r.api().importJSON(JSON.stringify({ nodes: [{ type: "furniture", kind: "trapdoor" }] }));
    expect(r.nodes()[0]).toMatchObject({ type: "furniture", kind: "stage" });
  });

  it("undoes as one step", () => {
    const r = rig(emptyDoc());
    r.api().addFurniture("aisle", 0, 0);
    r.api().undo();
    expect(r.nodes()).toHaveLength(0);
  });
});

describe("mixed documents", () => {
  it("keeps seats, zones and furniture in document order through the codec", () => {
    const r = rig(emptyDoc());
    r.api().addFurniture("stage", 0, -200);
    r.api().generateRows({
      rows: 1,
      seatsPerRow: 3,
      x: 0,
      y: 0,
      seatSpacing: 30,
      rowSpacing: 30,
      sagitta: 0,
      stagger: false,
      faceCentre: false,
    });
    r.api().addZone(0, 200, 150);

    const back = decodeCompact(encodeCompact(r.doc()));
    expect(back.nodes.map((n) => n.type)).toEqual(r.nodes().map((n) => n.type));
  });
});
