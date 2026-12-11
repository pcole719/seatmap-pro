import { describe, expect, it } from "vitest";
import { arcOf, pathForCount, pathLength, placeSeats, pointAt, type RowPath } from "./geometry";

const line: RowPath = { start: { x: 0, y: 0 }, end: { x: 100, y: 0 }, sagitta: 0 };
const bowed = (sagitta: number): RowPath => ({ ...line, sagitta });

describe("arcOf", () => {
  it("returns null for a straight row", () => {
    expect(arcOf(line)).toBeNull();
  });

  it("returns null for a degenerate row with no length", () => {
    expect(arcOf({ start: { x: 5, y: 5 }, end: { x: 5, y: 5 }, sagitta: 10 })).toBeNull();
  });

  it("puts both endpoints on the circle", () => {
    const arc = arcOf(bowed(20))!;
    for (const p of [line.start, line.end]) {
      expect(Math.hypot(p.x - arc.centre.x, p.y - arc.centre.y)).toBeCloseTo(arc.radius, 6);
    }
  });

  it("passes through the sagitta at the midpoint", () => {
    const mid = pointAt(bowed(20), 0.5);
    // The chord runs along y = 0; a sagitta of 20 bows the middle to y = 20.
    expect(mid.x).toBeCloseTo(50, 6);
    expect(mid.y).toBeCloseTo(20, 6);
  });

  it("bows the other way for a negative sagitta", () => {
    expect(pointAt(bowed(-20), 0.5).y).toBeCloseTo(-20, 6);
  });

  it("handles a half-circle, where the sagitta equals the half-chord", () => {
    const arc = arcOf(bowed(50))!;
    expect(arc.radius).toBeCloseTo(50, 6);
    expect(Math.abs(arc.sweep)).toBeCloseTo(Math.PI, 6);
  });

  it("takes the major arc when the bow is deeper than half the chord", () => {
    const arc = arcOf(bowed(80))!;
    expect(Math.abs(arc.sweep)).toBeGreaterThan(Math.PI);
    expect(pointAt(bowed(80), 0.5).y).toBeCloseTo(80, 6);
  });

  it("works on a row that is not axis-aligned", () => {
    const diagonal: RowPath = { start: { x: -30, y: 40 }, end: { x: 70, y: -10 }, sagitta: 15 };
    const arc = arcOf(diagonal)!;
    for (const p of [diagonal.start, diagonal.end]) {
      expect(Math.hypot(p.x - arc.centre.x, p.y - arc.centre.y)).toBeCloseTo(arc.radius, 6);
    }
  });
});

describe("pathLength", () => {
  it("is the chord for a straight row", () => {
    expect(pathLength(line)).toBeCloseTo(100, 6);
  });

  it("is longer than the chord once bowed", () => {
    expect(pathLength(bowed(20))).toBeGreaterThan(100);
  });

  it("is half a circumference for a half-circle", () => {
    expect(pathLength(bowed(50))).toBeCloseTo(Math.PI * 50, 6);
  });

  it("grows with the bow", () => {
    expect(pathLength(bowed(30))).toBeGreaterThan(pathLength(bowed(10)));
  });
});

describe("pointAt", () => {
  it("hits the endpoints at t = 0 and t = 1", () => {
    for (const path of [line, bowed(25)]) {
      const a = pointAt(path, 0);
      const b = pointAt(path, 1);
      expect(a.x).toBeCloseTo(path.start.x, 6);
      expect(a.y).toBeCloseTo(path.start.y, 6);
      expect(b.x).toBeCloseTo(path.end.x, 6);
      expect(b.y).toBeCloseTo(path.end.y, 6);
    }
  });

  it("faces every seat in an arc toward the same centre", () => {
    const path = bowed(30);
    const arc = arcOf(path)!;
    for (const t of [0.1, 0.4, 0.9]) {
      const p = pointAt(path, t);
      const toCentre = Math.atan2(arc.centre.y - p.y, arc.centre.x - p.x);
      // Facing is radially outward, so it is exactly opposite.
      const delta = Math.abs(((p.rotation - toCentre - Math.PI) % (Math.PI * 2)) + 0);
      expect(Math.min(delta, Math.PI * 2 - delta)).toBeCloseTo(0, 5);
    }
  });

  it("gives every seat the same facing on a straight row", () => {
    const a = pointAt(line, 0.2).rotation;
    expect(pointAt(line, 0.8).rotation).toBeCloseTo(a, 6);
  });
});

describe("placeSeats", () => {
  it("returns nothing for a count of zero", () => {
    expect(placeSeats(line, 0)).toEqual([]);
  });

  it("puts a lone seat at the head of the path", () => {
    // One seat has no gap to divide; the row starts where it was drawn from.
    const [only] = placeSeats(line, 1);
    expect(only.x).toBeCloseTo(0, 6);
  });

  it("puts the first seat at the start and the last at the end", () => {
    // Compared per element: 100 * (2/3) and 200/3 differ in the last bit.
    const xs = placeSeats(line, 4).map((s) => s.x);
    [0, 100 / 3, 200 / 3, 100].forEach((expected, i) => {
      expect(xs[i]).toBeCloseTo(expected, 9);
    });
  });

  it("honours the spacing a path was built for", () => {
    // The contract that ties the two functions together: N seats at spacing S
    // land exactly S apart.
    const path = pathForCount({ x: 0, y: 0 }, 0, 5, 30);
    const xs = placeSeats(path, 5).map((s) => s.x);
    for (let i = 1; i < xs.length; i++) expect(xs[i] - xs[i - 1]).toBeCloseTo(30, 6);
  });

  it("spaces evenly by arc length, not by chord", () => {
    // Splitting the chord evenly would bunch the outer seats; equal arc steps
    // keep the gaps between neighbours identical.
    const seats = placeSeats(bowed(40), 6);
    const gaps: number[] = [];
    for (let i = 1; i < seats.length; i++) {
      gaps.push(Math.hypot(seats[i].x - seats[i - 1].x, seats[i].y - seats[i - 1].y));
    }
    for (const g of gaps) expect(g).toBeCloseTo(gaps[0], 6);
  });

  it("staggers a row by half of one gap", () => {
    const path = pathForCount({ x: 0, y: 0 }, 0, 4, 30);
    const plain = placeSeats(path, 4);
    const offset = placeSeats(path, 4, 0.5);
    expect(offset[0].x - plain[0].x).toBeCloseTo(15, 6);
  });

  it("lets a staggered row overhang rather than bunching at the end", () => {
    // Clamping would squash the last seats together, which is worse than the
    // half-seat overhang a staggered row is supposed to have.
    const seats = placeSeats(line, 4, 0.5);
    const gaps: number[] = [];
    for (let i = 1; i < seats.length; i++) gaps.push(seats[i].x - seats[i - 1].x);
    for (const g of gaps) expect(g).toBeCloseTo(gaps[0], 6);
  });

  it("produces the requested number of seats", () => {
    for (const n of [1, 2, 7, 40]) {
      expect(placeSeats(bowed(12), n)).toHaveLength(n);
    }
  });
});

describe("pathForCount", () => {
  it("spans exactly (count - 1) x spacing", () => {
    const path = pathForCount({ x: 0, y: 0 }, 0, 5, 30);
    expect(path.end.x).toBeCloseTo(120, 6);
  });

  it("respects the direction", () => {
    const path = pathForCount({ x: 0, y: 0 }, Math.PI / 2, 3, 10);
    expect(path.end.x).toBeCloseTo(0, 6);
    expect(path.end.y).toBeCloseTo(20, 6);
  });

  it("collapses to a point for a single seat", () => {
    const path = pathForCount({ x: 4, y: 4 }, 0, 1, 30);
    expect(path.end).toEqual({ x: 4, y: 4 });
    expect(placeSeats(path, 1)[0]).toMatchObject({ x: 4, y: 4 });
  });
});
