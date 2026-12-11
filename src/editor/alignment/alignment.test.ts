import { describe, expect, it } from "vitest";
import { computeBlockAlignment, layoutSeats, NODE_STRATEGIES } from "./index";
import { createBlockFromBounds, createSeat } from "../models/factory";
import type { Block, SeatNode } from "../models";

const block = (over: Partial<Block> = {}): Block => ({
  ...createBlockFromBounds("B", { x: 0, y: 0, width: 200, height: 200 }, []),
  ...over,
});

const seats = (n: number): SeatNode[] =>
  Array.from({ length: n }, (_, i) => createSeat({ x: i, y: i }));

describe("layoutSeats", () => {
  it("exposes exactly the three declared strategies", () => {
    expect(Object.keys(NODE_STRATEGIES).sort()).toEqual(["circle", "grid", "roundedRectangle"]);
  });

  it("returns an empty list untouched", () => {
    expect(layoutSeats("grid", [], block())).toEqual([]);
  });

  it("never adds or drops seats, and preserves ids and order", () => {
    const input = seats(7);
    for (const name of ["grid", "circle", "roundedRectangle"] as const) {
      const out = layoutSeats(name, input, block());
      expect(out).toHaveLength(input.length);
      expect(out.map((s) => s.id)).toEqual(input.map((s) => s.id));
    }
  });

  it("does not mutate the input seats", () => {
    const input = seats(4);
    const before = input.map((s) => ({ x: s.x, y: s.y }));
    layoutSeats("circle", input, block());
    expect(input.map((s) => ({ x: s.x, y: s.y }))).toEqual(before);
  });

  describe("grid", () => {
    it("keeps every seat inside the block's padded interior", () => {
      const b = block({ width: 200, height: 200 });
      const out = layoutSeats("grid", seats(9), b);
      for (const s of out) {
        expect(s.x).toBeGreaterThanOrEqual(-74);
        expect(s.x).toBeLessThanOrEqual(74);
        expect(s.y).toBeGreaterThanOrEqual(-74);
        expect(s.y).toBeLessThanOrEqual(74);
      }
    });

    it("lays 9 seats out as 3 rows of 3", () => {
      const out = layoutSeats("grid", seats(9), block());
      expect(new Set(out.map((s) => s.x)).size).toBe(3);
      expect(new Set(out.map((s) => s.y)).size).toBe(3);
    });

    it("centres a single seat on the block", () => {
      const b = block({ x: 40, y: 60 });
      const [only] = layoutSeats("grid", seats(1), b);
      expect(only.x).toBe(40);
      expect(only.y).toBe(60);
    });
  });

  describe("circle", () => {
    it("puts every seat on the inscribed ellipse", () => {
      const b = block({ x: 10, y: 20, width: 200, height: 100 });
      const rx = (200 - 52) / 2;
      const ry = (100 - 52) / 2;
      for (const s of layoutSeats("circle", seats(8), b)) {
        const dx = (s.x - b.x) / rx;
        const dy = (s.y - b.y) / ry;
        expect(Math.hypot(dx, dy)).toBeCloseTo(1, 6);
      }
    });

    it("starts at the top of the ring", () => {
      const b = block({ x: 0, y: 0, width: 200, height: 200 });
      const [first] = layoutSeats("circle", seats(4), b);
      expect(first.x).toBeCloseTo(0, 6);
      expect(first.y).toBeLessThan(0);
    });
  });

  describe("roundedRectangle", () => {
    it("keeps every seat on the padded perimeter", () => {
      const b = block({ x: 0, y: 0, width: 200, height: 200 });
      const left = -74;
      const right = 74;
      for (const s of layoutSeats("roundedRectangle", seats(12), b)) {
        const onVertical = Math.abs(s.x - left) < 1e-6 || Math.abs(s.x - right) < 1e-6;
        const onHorizontal = Math.abs(s.y - left) < 1e-6 || Math.abs(s.y - right) < 1e-6;
        expect(onVertical || onHorizontal).toBe(true);
      }
    });

    it("starts at the padded top-left corner", () => {
      const [first] = layoutSeats("roundedRectangle", seats(8), block());
      expect(first.x).toBeCloseTo(-74, 6);
      expect(first.y).toBeCloseTo(-74, 6);
    });
  });
});

describe("computeBlockAlignment", () => {
  const a = block({ id: "a", x: 0, y: 0, width: 100, height: 100 });
  const b = block({ id: "b", x: 300, y: 200, width: 50, height: 50 });
  const c = block({ id: "c", x: 600, y: 400, width: 80, height: 80 });

  it("refuses to align fewer than two blocks", () => {
    expect(computeBlockAlignment([a], "left").size).toBe(0);
    expect(computeBlockAlignment([], "left").size).toBe(0);
  });

  it("aligns left edges, not centres", () => {
    const out = computeBlockAlignment([a, b], "left");
    // a's left edge is -50, so b's centre must land at -50 + 25.
    expect(out.get("a")).toEqual({ x: 0, y: 0 });
    expect(out.get("b")).toEqual({ x: -25, y: 200 });
  });

  it("aligns right edges", () => {
    const out = computeBlockAlignment([a, b], "right");
    // b's right edge is 325 — the rightmost.
    expect(out.get("a")).toEqual({ x: 275, y: 0 });
    expect(out.get("b")).toEqual({ x: 300, y: 200 });
  });

  it("leaves the cross axis alone", () => {
    for (const [id, p] of computeBlockAlignment([a, b, c], "left")) {
      const src = [a, b, c].find((x) => x.id === id)!;
      expect(p.y).toBe(src.y);
    }
  });

  it("centres horizontally on the midpoint of the combined span", () => {
    const out = computeBlockAlignment([a, b], "centerH");
    // Span runs -50 → 325, midpoint 137.5.
    expect(out.get("a")!.x).toBe(137.5);
    expect(out.get("b")!.x).toBe(137.5);
  });

  it("distributes with equal gaps and pins the outer edges", () => {
    const out = computeBlockAlignment([a, b, c], "distributeH");
    const widths = { a: 100, b: 50, c: 80 };
    const left = (id: keyof typeof widths): number => out.get(id)!.x - widths[id] / 2;
    const right = (id: keyof typeof widths): number => out.get(id)!.x + widths[id] / 2;

    // Outer edges stay put.
    expect(left("a")).toBeCloseTo(-50, 6);
    expect(right("c")).toBeCloseTo(640, 6);
    // The two gaps are equal.
    expect(left("b") - right("a")).toBeCloseTo(left("c") - right("b"), 6);
  });

  it("distributes vertically the same way", () => {
    const out = computeBlockAlignment([a, b, c], "distributeV");
    expect(out.get("a")!.y - 50).toBeCloseTo(-50, 6);
    expect(out.get("c")!.y + 40).toBeCloseTo(440, 6);
  });

  it("does not mutate the blocks it is given", () => {
    const before = [a, b].map((x) => ({ x: x.x, y: x.y }));
    computeBlockAlignment([a, b], "right");
    expect([a, b].map((x) => ({ x: x.x, y: x.y }))).toEqual(before);
  });
});
