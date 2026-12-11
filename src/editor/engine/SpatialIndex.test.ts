import { describe, expect, it } from "vitest";
import { SpatialIndex } from "./SpatialIndex";
import { createSeat } from "../models/factory";
import type { SeatNode } from "../models";

// Overrides are Partial<SeatNode>, not Partial<AnyNode> — the latter widens
// `type` to the whole union and stops the result being a valid node.
const seat = (id: string, x: number, y: number, over: Partial<SeatNode> = {}): SeatNode => ({
  ...createSeat({ x, y, size: 20 }),
  id,
  ...over,
});

const idsAt = (index: SpatialIndex, x: number, y: number): string[] =>
  index
    .queryPoint({ x, y })
    .map((n) => n.id)
    .sort();

describe("build", () => {
  it("finds a node at its own position", () => {
    const index = new SpatialIndex();
    index.build([seat("a", 0, 0)]);
    expect(idsAt(index, 0, 0)).toEqual(["a"]);
  });

  it("skips hidden nodes", () => {
    const index = new SpatialIndex();
    index.build([seat("a", 0, 0, { visible: false })]);
    expect(idsAt(index, 0, 0)).toEqual([]);
  });

  it("registers a node in every cell its box spans", () => {
    const index = new SpatialIndex(64);
    // 200px wide, so it crosses several 64px cells.
    index.build([seat("wide", 0, 0, { width: 200, height: 20 })]);
    expect(idsAt(index, -90, 0)).toEqual(["wide"]);
    expect(idsAt(index, 90, 0)).toEqual(["wide"]);
  });

  it("clears previous contents", () => {
    const index = new SpatialIndex();
    index.build([seat("a", 0, 0)]);
    index.build([seat("b", 500, 500)]);
    expect(idsAt(index, 0, 0)).toEqual([]);
    expect(idsAt(index, 500, 500)).toEqual(["b"]);
  });
});

describe("remove", () => {
  it("takes a node out of every cell it occupied", () => {
    const index = new SpatialIndex(64);
    index.build([seat("wide", 0, 0, { width: 200, height: 20 })]);
    index.remove("wide");
    expect(idsAt(index, -90, 0)).toEqual([]);
    expect(idsAt(index, 90, 0)).toEqual([]);
  });

  it("leaves its neighbours alone", () => {
    const index = new SpatialIndex();
    index.build([seat("a", 0, 0), seat("b", 10, 0)]);
    index.remove("a");
    expect(idsAt(index, 5, 0)).toEqual(["b"]);
  });

  it("ignores an id it does not hold", () => {
    const index = new SpatialIndex();
    index.build([seat("a", 0, 0)]);
    expect(() => index.remove("ghost")).not.toThrow();
    expect(idsAt(index, 0, 0)).toEqual(["a"]);
  });

  it("is idempotent", () => {
    const index = new SpatialIndex();
    index.build([seat("a", 0, 0)]);
    index.remove("a");
    index.remove("a");
    expect(idsAt(index, 0, 0)).toEqual([]);
  });
});

describe("update", () => {
  it("moves a node from its old cell to the new one", () => {
    const index = new SpatialIndex();
    const a = seat("a", 0, 0);
    index.build([a]);

    a.x = 400;
    a.y = 400;
    index.update(a);

    expect(idsAt(index, 0, 0)).toEqual([]);
    expect(idsAt(index, 400, 400)).toEqual(["a"]);
  });

  it("does not duplicate a node that barely moves", () => {
    const index = new SpatialIndex();
    const a = seat("a", 0, 0);
    index.build([a]);
    for (let i = 0; i < 10; i++) {
      a.x += 0.5;
      index.update(a);
    }
    expect(idsAt(index, a.x, a.y)).toEqual(["a"]);
  });

  it("drops a node that has just been hidden", () => {
    const index = new SpatialIndex();
    const a = seat("a", 0, 0);
    index.build([a]);
    a.visible = false;
    index.update(a);
    expect(idsAt(index, 0, 0)).toEqual([]);
  });

  it("re-adds a node that has just been shown", () => {
    const index = new SpatialIndex();
    const a = seat("a", 0, 0, { visible: false });
    index.build([a]);
    a.visible = true;
    index.update(a);
    expect(idsAt(index, 0, 0)).toEqual(["a"]);
  });

  it("handles a node that grows across more cells", () => {
    const index = new SpatialIndex(64);
    const a = seat("a", 0, 0);
    index.build([a]);
    a.width = 400;
    index.update(a);
    expect(idsAt(index, -180, 0)).toEqual(["a"]);
    expect(idsAt(index, 180, 0)).toEqual(["a"]);
  });

  it("leaves the index identical to a full rebuild", () => {
    const nodes = [seat("a", 0, 0), seat("b", 100, 100), seat("c", -50, 30)];
    const incremental = new SpatialIndex();
    incremental.build(nodes);

    nodes[1].x = -300;
    nodes[1].y = 220;
    incremental.update(nodes[1]);

    const rebuilt = new SpatialIndex();
    rebuilt.build(nodes);

    for (const [x, y] of [
      [0, 0],
      [100, 100],
      [-300, 220],
      [-50, 30],
    ]) {
      expect(idsAt(incremental, x, y)).toEqual(idsAt(rebuilt, x, y));
    }
  });
});

describe("queryRect", () => {
  it("returns each node once even when it spans several cells", () => {
    const index = new SpatialIndex(64);
    index.build([seat("wide", 0, 0, { width: 300, height: 300 })]);
    const hits = index.queryRect({ x: -200, y: -200, width: 400, height: 400 });
    expect(hits.map((n) => n.id)).toEqual(["wide"]);
  });

  it("reflects an incremental update", () => {
    const index = new SpatialIndex();
    const a = seat("a", 0, 0);
    index.build([a]);
    a.x = 1000;
    index.update(a);

    expect(index.queryRect({ x: -50, y: -50, width: 100, height: 100 })).toEqual([]);
    expect(index.queryRect({ x: 950, y: -50, width: 100, height: 100 }).map((n) => n.id)).toEqual([
      "a",
    ]);
  });
});
