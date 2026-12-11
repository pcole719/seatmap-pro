import { describe, expect, it } from "vitest";
import {
  boundsOf,
  halfExtents,
  hitNode,
  hitTolerance,
  HIT_SLACK_PX,
  nodeAABB,
  rectContainsPoint,
  rectsIntersect,
  worldToLocal,
} from "./geometry";
import { createSeat } from "./factory";
import type { SeatNode } from "./index";

const seat = (over: Partial<SeatNode> = {}): SeatNode => ({
  ...createSeat({ x: 0, y: 0, size: 20 }),
  ...over,
});

describe("halfExtents", () => {
  it("is half the extents — size has one representation", () => {
    expect(halfExtents(seat({ width: 20, height: 40 }))).toEqual({ hw: 10, hh: 20 });
  });
});

describe("nodeAABB", () => {
  it("is the node's box when unrotated", () => {
    expect(nodeAABB(seat({ x: 10, y: 20, width: 20, height: 10 }))).toEqual({
      x: 0,
      y: 15,
      width: 20,
      height: 10,
    });
  });

  it("grows to contain the rotated box", () => {
    // A 20x20 square turned 45° needs 20*sqrt(2) ≈ 28.28 in both directions.
    const b = nodeAABB(seat({ width: 20, height: 20, rotation: Math.PI / 4 }));
    expect(b.width).toBeCloseTo(Math.SQRT2 * 20, 5);
    expect(b.height).toBeCloseTo(Math.SQRT2 * 20, 5);
    expect(b.x).toBeCloseTo(-Math.SQRT2 * 10, 5);
  });

  it("is unchanged by a half-turn", () => {
    const upright = nodeAABB(seat({ width: 30, height: 10 }));
    const flipped = nodeAABB(seat({ width: 30, height: 10, rotation: Math.PI }));
    expect(flipped.width).toBeCloseTo(upright.width, 5);
    expect(flipped.height).toBeCloseTo(upright.height, 5);
  });
});

describe("boundsOf", () => {
  it("returns null for an empty set", () => {
    expect(boundsOf([])).toBeNull();
  });

  it("unions every node's box", () => {
    expect(
      boundsOf([
        seat({ x: 0, y: 0, width: 10, height: 10 }),
        seat({ x: 100, y: 50, width: 10, height: 10 }),
      ]),
    ).toEqual({ x: -5, y: -5, width: 110, height: 60 });
  });
});

describe("rectsIntersect", () => {
  const a = { x: 0, y: 0, width: 10, height: 10 };

  it("detects overlap", () => {
    expect(rectsIntersect(a, { x: 5, y: 5, width: 10, height: 10 })).toBe(true);
  });

  it("rejects a clearly separate rect", () => {
    expect(rectsIntersect(a, { x: 50, y: 0, width: 10, height: 10 })).toBe(false);
  });

  it("counts edge contact as intersecting", () => {
    // Marquee selection relies on this: a seat exactly on the boundary is in.
    expect(rectsIntersect(a, { x: 10, y: 0, width: 10, height: 10 })).toBe(true);
  });
});

describe("rectContainsPoint", () => {
  const r = { x: 0, y: 0, width: 10, height: 10 };

  it("includes the interior and the border", () => {
    expect(rectContainsPoint(r, { x: 5, y: 5 })).toBe(true);
    expect(rectContainsPoint(r, { x: 0, y: 10 })).toBe(true);
  });

  it("excludes points outside", () => {
    expect(rectContainsPoint(r, { x: -0.1, y: 5 })).toBe(false);
  });
});

describe("worldToLocal", () => {
  it("is the identity at the node's centre", () => {
    expect(worldToLocal(seat({ x: 7, y: 9 }), { x: 7, y: 9 })).toEqual({ x: 0, y: 0 });
  });

  it("undoes rotation", () => {
    // A point directly right of a node rotated 90° sits "below" it in local space.
    const local = worldToLocal(seat({ rotation: Math.PI / 2 }), { x: 10, y: 0 });
    expect(local.x).toBeCloseTo(0, 5);
    expect(local.y).toBeCloseTo(-10, 5);
  });

  it("translates without rescaling", () => {
    expect(worldToLocal(seat({ x: 3, y: 4 }), { x: 13, y: 12 })).toEqual({ x: 10, y: 8 });
  });
});

describe("hitNode", () => {
  it("treats a circular seat as an ellipse, not its bounding box", () => {
    const s = seat({ shape: "circle", width: 20, height: 20 });
    expect(hitNode(s, { x: 0, y: 0 })).toBe(true);
    expect(hitNode(s, { x: 9.9, y: 0 })).toBe(true);
    // The bounding box corner is outside the circle.
    expect(hitNode(s, { x: 9, y: 9 })).toBe(false);
  });

  it("uses the full box for square seats", () => {
    const s = seat({ shape: "square", width: 20, height: 20 });
    expect(hitNode(s, { x: 9, y: 9 })).toBe(true);
  });

  it("respects rotation", () => {
    const s = seat({ shape: "square", width: 40, height: 10, rotation: Math.PI / 2 });
    // Long axis is now vertical.
    expect(hitNode(s, { x: 0, y: 18 })).toBe(true);
    expect(hitNode(s, { x: 18, y: 0 })).toBe(false);
  });

  it("respects a wide seat's extents", () => {
    const s = seat({ shape: "square", width: 40, height: 10 });
    expect(hitNode(s, { x: 18, y: 0 })).toBe(true);
    expect(hitNode(s, { x: 22, y: 0 })).toBe(false);
  });
});

describe("hitTolerance", () => {
  it("is zero at 1:1 and above — a full-size seat needs no help", () => {
    expect(hitTolerance(1)).toBe(0);
    expect(hitTolerance(4)).toBe(0);
  });

  it("grows as the view shrinks", () => {
    expect(hitTolerance(0.5)).toBeGreaterThan(0);
    expect(hitTolerance(0.1)).toBeGreaterThan(hitTolerance(0.5));
  });

  it("keeps the slack a constant number of screen pixels", () => {
    // World slack x zoom is the on-screen slack, and it should not vary.
    for (const zoom of [0.5, 0.25, 0.1, 0.05]) {
      expect(hitTolerance(zoom) * zoom).toBeCloseTo(HIT_SLACK_PX * (1 - zoom), 6);
    }
  });

  it("refuses a nonsensical zoom rather than returning Infinity", () => {
    expect(hitTolerance(0)).toBe(0);
    expect(hitTolerance(-1)).toBe(0);
    expect(hitTolerance(Number.NaN)).toBe(0);
  });
});

describe("hitNode with tolerance", () => {
  it("misses a near-miss at full zoom and catches it when zoomed out", () => {
    const s = seat({ shape: "square", width: 20, height: 20 });
    const justOutside = { x: 12, y: 0 };

    expect(hitNode(s, justOutside)).toBe(false);
    expect(hitNode(s, justOutside, hitTolerance(0.1))).toBe(true);
  });

  it("still misses something genuinely far away", () => {
    const s = seat({ shape: "square", width: 20, height: 20 });
    expect(hitNode(s, { x: 500, y: 0 }, hitTolerance(0.05))).toBe(false);
  });

  it("keeps a circular seat circular, just bigger", () => {
    const s = seat({ shape: "circle", width: 20, height: 20 });
    const slack = hitTolerance(0.25);
    // Still an ellipse: the corner of the padded box remains outside.
    expect(hitNode(s, { x: 10 + slack, y: 0 }, slack)).toBe(true);
    expect(hitNode(s, { x: 10 + slack, y: 10 + slack }, slack)).toBe(false);
  });
});
