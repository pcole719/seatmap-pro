import { describe, expect, it } from "vitest";
import { computeSnap } from "./snapping";
import type { Rect } from "../models";

const r = (x: number, y: number, width = 20, height = 20): Rect => ({ x, y, width, height });

describe("computeSnap", () => {
  it("does nothing when there is nothing to snap to", () => {
    expect(computeSnap(r(0, 0), [], 6)).toEqual({ dx: 0, dy: 0, guides: [] });
  });

  it("leaves a box alone when every candidate is beyond the threshold", () => {
    const s = computeSnap(r(0, 0), [r(100, 100)], 6);
    expect(s).toEqual({ dx: 0, dy: 0, guides: [] });
  });

  it("pulls a left edge onto a nearby left edge", () => {
    // moving.x = 3, static.x = 0 → shift left by 3.
    const s = computeSnap(r(3, 200), [r(0, 0)], 6);
    expect(s.dx).toBe(-3);
  });

  it("snaps centre to centre", () => {
    // Both 20 wide. Static centre 110, moving centre 108 → +2.
    const s = computeSnap(r(98, 200), [r(100, 0)], 6);
    expect(s.dx).toBe(2);
  });

  it("snaps the two axes independently, against different neighbours", () => {
    const s = computeSnap(r(2, 3), [r(0, 500), r(500, 0)], 6);
    expect(s.dx).toBe(-2);
    expect(s.dy).toBe(-3);
    expect(s.guides).toHaveLength(2);
    expect(s.guides.map((g) => g.orient).sort()).toEqual(["h", "v"]);
  });

  it("prefers the closest candidate line", () => {
    // Moving lines are 4/14/24; the two statics offer 0/10/20 and -15/-5/5.
    // Every pairing is 4 apart except 4→5, which is 1 — that one must win.
    const s = computeSnap(r(4, 200), [r(0, 0), r(-15, 0, 20, 20)], 6);
    expect(s.dx).toBe(1);
  });

  it("emits at most one guide per axis", () => {
    const s = computeSnap(r(0, 0), [r(0, 0), r(0, 40), r(0, 80)], 6);
    expect(s.guides.filter((g) => g.orient === "v")).toHaveLength(1);
    expect(s.guides.filter((g) => g.orient === "h")).toHaveLength(1);
  });

  it("draws a vertical guide spanning both boxes", () => {
    const s = computeSnap(r(1, 0, 20, 20), [r(0, 100, 20, 20)], 6);
    const v = s.guides.find((g) => g.orient === "v");
    expect(v).toBeDefined();
    // The guide must reach from the topmost edge to the bottommost.
    expect(v!.from).toBe(0);
    expect(v!.to).toBe(120);
  });

  it("places the guide on the line that actually coincides", () => {
    // Snapping left-to-left: the guide sits on the shared left edge.
    const s = computeSnap(r(2, 100, 20, 20), [r(0, 0, 20, 20)], 6);
    const v = s.guides.find((g) => g.orient === "v");
    expect(v!.pos).toBe(0);
  });

  it("scales with the threshold — a wider threshold catches more", () => {
    // Moving lines 29/79/129 against static 0/10/20: the nearest pairing is
    // 29→20, exactly 9 apart. Out of reach at 6, in reach at 12.
    const moving = r(29, 200, 100, 20);
    const statics = [r(0, 0, 20, 20)];
    expect(computeSnap(moving, statics, 6).dx).toBe(0);
    expect(computeSnap(moving, statics, 12).dx).toBe(-9);
  });

  it("is deterministic for the same input", () => {
    const statics = [r(0, 0), r(40, 40), r(-30, 10)];
    const a = computeSnap(r(3, 3), statics, 6);
    const b = computeSnap(r(3, 3), statics, 6);
    expect(a).toEqual(b);
  });
});
