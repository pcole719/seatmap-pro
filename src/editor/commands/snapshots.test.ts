import { describe, expect, it } from "vitest";
import { packPositions, packTransforms, readTransform, XF_STRIDE } from "./snapshots";
import type { Xf } from "../../store/seatmap.store";

const xf = (over: Partial<Xf> = {}): Xf => ({
  x: 1,
  y: 2,
  width: 3,
  height: 4,
  rotation: 5,
  ...over,
});

describe("packPositions", () => {
  it("keeps ids and coordinates in step", () => {
    const p = packPositions([
      { id: "a", x: 10, y: 20 },
      { id: "b", x: -3.5, y: 0 },
    ]);
    expect(p.ids).toEqual(["a", "b"]);
    expect([...p.x]).toEqual([10, -3.5]);
    expect([...p.y]).toEqual([20, 0]);
  });

  it("handles an empty set", () => {
    const p = packPositions([]);
    expect(p.ids).toEqual([]);
    expect(p.x.length).toBe(0);
  });

  it("stores doubles without loss", () => {
    // Float32 would round these; the payload has to be Float64.
    const value = 0.1 + 0.2;
    const p = packPositions([{ id: "a", x: value, y: 1e-9 }]);
    expect(p.x[0]).toBe(value);
    expect(p.y[0]).toBe(1e-9);
  });

  it("copies rather than aliasing the source objects", () => {
    const source = [{ id: "a", x: 1, y: 2 }];
    const p = packPositions(source);
    source[0].x = 999;
    expect(p.x[0]).toBe(1);
  });
});

describe("packTransforms", () => {
  it("round-trips every field", () => {
    const t = packTransforms([{ id: "a", xf: xf() }]);
    expect(readTransform(t, 0)).toEqual(xf());
  });

  it("lays entries out at a fixed stride", () => {
    const t = packTransforms([
      { id: "a", xf: xf({ x: 100 }) },
      { id: "b", xf: xf({ x: 200 }) },
    ]);
    expect(t.data.length).toBe(2 * XF_STRIDE);
    expect(readTransform(t, 0).x).toBe(100);
    expect(readTransform(t, 1).x).toBe(200);
  });

  it("keeps negative and fractional values exactly", () => {
    const odd = xf({ x: -0.30000000000000004, rotation: -Math.PI / 7, height: 1 / 3 });
    const t = packTransforms([{ id: "a", xf: odd }]);
    expect(readTransform(t, 0)).toEqual(odd);
  });

  it("handles an empty set", () => {
    const t = packTransforms([]);
    expect(t.ids).toEqual([]);
    expect(t.data.length).toBe(0);
  });

  it("is far smaller than one object per entry", () => {
    // 1,000 entries in a single typed array rather than 1,000 objects.
    const entries = Array.from({ length: 1000 }, (_, i) => ({ id: `n${i}`, xf: xf({ x: i }) }));
    const t = packTransforms(entries);
    expect(t.data.byteLength).toBe(1000 * XF_STRIDE * 8);
    expect(readTransform(t, 999).x).toBe(999);
  });
});
