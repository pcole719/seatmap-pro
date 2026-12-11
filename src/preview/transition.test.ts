import { describe, expect, it } from "vitest";
import {
  SEAT_STEP_MS,
  TRANSITION_MS,
  easeInOutCubic,
  interpolatePose,
  progress,
  samePose,
  type CameraPose,
} from "./transition";

const pose = (x: number, y: number, zoom: number): CameraPose => ({ x, y, zoom });

describe("easing", () => {
  it("starts and ends where it should", () => {
    expect(easeInOutCubic(0)).toBe(0);
    expect(easeInOutCubic(1)).toBe(1);
    expect(easeInOutCubic(0.5)).toBeCloseTo(0.5, 10);
  });

  it("is slow at both ends and fast in the middle", () => {
    expect(easeInOutCubic(0.1)).toBeLessThan(0.1);
    expect(easeInOutCubic(0.9)).toBeGreaterThan(0.9);
  });

  it("never leaves the unit range, whatever it is handed", () => {
    expect(easeInOutCubic(-3)).toBe(0);
    expect(easeInOutCubic(9)).toBe(1);
  });

  it("only ever moves forwards", () => {
    let last = -1;
    for (let i = 0; i <= 20; i++) {
      const v = easeInOutCubic(i / 20);
      expect(v).toBeGreaterThanOrEqual(last);
      last = v;
    }
  });
});

describe("interpolating a camera pose", () => {
  it("returns the endpoints exactly", () => {
    const a = pose(0, 0, 0.1);
    const b = pose(500, -200, 4);
    expect(interpolatePose(a, b, 0)).toEqual(a);
    expect(interpolatePose(a, b, 1).x).toBeCloseTo(b.x, 6);
    expect(interpolatePose(a, b, 1).zoom).toBeCloseTo(b.zoom, 6);
  });

  it("moves position linearly", () => {
    expect(interpolatePose(pose(0, 0, 1), pose(100, 200, 1), 0.5).x).toBeCloseTo(50, 10);
    expect(interpolatePose(pose(0, 0, 1), pose(100, 200, 1), 0.5).y).toBeCloseTo(100, 10);
  });

  it("moves zoom geometrically, because zoom is a ratio and not a distance", () => {
    // Half-way between 1x and 100x is 10x, not 50.5x. The linear reading spends
    // almost the whole flight at the far end and reads as a lurch.
    expect(interpolatePose(pose(0, 0, 1), pose(0, 0, 100), 0.5).zoom).toBeCloseTo(10, 6);
    expect(interpolatePose(pose(0, 0, 0.1), pose(0, 0, 10), 0.5).zoom).toBeCloseTo(1, 6);
  });

  it("holds the zoom ratio per step constant across the flight", () => {
    const a = pose(0, 0, 0.25);
    const b = pose(0, 0, 16);
    const steps = 8;
    const ratios: number[] = [];
    for (let i = 1; i <= steps; i++) {
      const prev = interpolatePose(a, b, (i - 1) / steps).zoom;
      ratios.push(interpolatePose(a, b, i / steps).zoom / prev);
    }
    for (const r of ratios) expect(r).toBeCloseTo(ratios[0], 6);
  });

  it("clamps rather than overshooting", () => {
    expect(interpolatePose(pose(0, 0, 1), pose(10, 0, 2), 5).x).toBe(10);
    expect(interpolatePose(pose(0, 0, 1), pose(10, 0, 2), -5).x).toBe(0);
  });

  it("falls back to a linear zoom rather than producing NaN for a zero zoom", () => {
    const at = interpolatePose(pose(0, 0, 0), pose(0, 0, 4), 0.5);
    expect(Number.isFinite(at.zoom)).toBe(true);
    expect(at.zoom).toBeCloseTo(2, 10);
  });
});

describe("progress", () => {
  it("runs from nothing to everything", () => {
    expect(progress(0, 400)).toBe(0);
    expect(progress(200, 400)).toBe(0.5);
    expect(progress(400, 400)).toBe(1);
  });

  it("is finished immediately when there is no duration", () => {
    expect(progress(0, 0)).toBe(1);
    expect(progress(0, -10)).toBe(1);
  });

  it("cannot run past the end, however late the frame", () => {
    expect(progress(99999, 400)).toBe(1);
  });
});

describe("recognising a move worth animating", () => {
  it("treats a pose it is already at as the same", () => {
    expect(samePose(pose(10, 10, 2), pose(10.2, 9.8, 2.004))).toBe(true);
  });

  it("sees a real move", () => {
    expect(samePose(pose(0, 0, 1), pose(300, 0, 1))).toBe(false);
    expect(samePose(pose(0, 0, 1), pose(0, 0, 2))).toBe(false);
  });
});

describe("durations", () => {
  it("steps between seats far faster than it changes level", () => {
    // Arrow keys repeat; a full-length flight per keypress would leave the
    // camera permanently behind the cursor.
    expect(SEAT_STEP_MS).toBeLessThan(TRANSITION_MS / 2);
  });
});
