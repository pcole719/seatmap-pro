import { describe, expect, it } from "vitest";
import { anyCustomZ, orderForDraw } from "./drawOrder";
import { createSeat } from "../models/factory";
import type { AnyNode } from "../models";

const at = (id: string, zIndex: number): AnyNode => ({
  ...createSeat({ x: 0, y: 0 }),
  id,
  zIndex,
});

describe("anyCustomZ", () => {
  it("is false for a document nobody has reordered", () => {
    expect(anyCustomZ([at("a", 0), at("b", 0)])).toBe(false);
    expect(anyCustomZ([])).toBe(false);
  });

  it("is true as soon as one node is raised or lowered", () => {
    expect(anyCustomZ([at("a", 0), at("b", 1)])).toBe(true);
    expect(anyCustomZ([at("a", -1)])).toBe(true);
  });
});

describe("orderForDraw", () => {
  it("returns the input array untouched when nothing is reordered", () => {
    const nodes = [at("a", 0), at("b", 0)];
    // Identity, not a copy — this is the hot path on every frame.
    expect(orderForDraw(nodes, false)).toBe(nodes);
  });

  it("sorts ascending so the highest zIndex paints last", () => {
    const nodes = [at("mid", 1), at("top", 5), at("bottom", -2)];
    expect(orderForDraw(nodes, true).map((n) => n.id)).toEqual(["bottom", "mid", "top"]);
  });

  it("keeps document order among nodes that share a zIndex", () => {
    const nodes = [at("a", 0), at("b", 0), at("c", 0), at("raised", 3)];
    expect(orderForDraw(nodes, true).map((n) => n.id)).toEqual(["a", "b", "c", "raised"]);
  });

  it("does not mutate the array it is given", () => {
    const nodes = [at("a", 2), at("b", 1)];
    orderForDraw(nodes, true);
    expect(nodes.map((n) => n.id)).toEqual(["a", "b"]);
  });
});
