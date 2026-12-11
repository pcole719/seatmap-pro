import { describe, expect, it, vi } from "vitest";
import { Camera, MAX_ZOOM, MIN_ZOOM } from "./Camera";

const cam = (): Camera => {
  const c = new Camera({ x: 0, y: 0, zoom: 1 });
  c.setViewport(800, 600);
  return c;
};

describe("subscribe", () => {
  it("fires on zoom", () => {
    const c = cam();
    const seen = vi.fn();
    c.subscribe(seen);
    c.zoomBy(2);
    expect(seen).toHaveBeenCalled();
  });

  it("fires on pan, both the screen delta and the absolute move", () => {
    const c = cam();
    const seen = vi.fn();
    c.subscribe(seen);
    c.panScreen(10, 10);
    c.moveTo(50, 50);
    expect(seen).toHaveBeenCalledTimes(2);
    expect(c.state).toMatchObject({ x: 50, y: 50 });
  });

  it("fires on fit, including the empty-document reset", () => {
    const c = cam();
    const seen = vi.fn();
    c.subscribe(seen);
    c.fit(null);
    c.fit({ x: 0, y: 0, width: 100, height: 100 });
    expect(seen).toHaveBeenCalledTimes(2);
  });

  it("stops after unsubscribing", () => {
    const c = cam();
    const seen = vi.fn();
    const off = c.subscribe(seen);
    off();
    c.zoomBy(2);
    expect(seen).not.toHaveBeenCalled();
  });

  it("notifies every listener", () => {
    const c = cam();
    const a = vi.fn();
    const b = vi.fn();
    c.subscribe(a);
    c.subscribe(b);
    c.notify();
    expect(a).toHaveBeenCalledOnce();
    expect(b).toHaveBeenCalledOnce();
  });

  it("survives a listener that unsubscribes itself mid-notify", () => {
    const c = cam();
    const calls: string[] = [];
    const off = c.subscribe(() => {
      calls.push("a");
      off();
    });
    c.subscribe(() => calls.push("b"));
    c.notify();
    c.notify();
    expect(calls).toEqual(["a", "b", "b"]);
  });
});

describe("zoom stays inside its range", () => {
  it("clamps at both ends", () => {
    const c = cam();
    c.zoomBy(1e6);
    expect(c.state.zoom).toBe(MAX_ZOOM);
    c.zoomBy(1e-9);
    expect(c.state.zoom).toBe(MIN_ZOOM);
  });

  it("keeps the point under the cursor fixed while zooming", () => {
    const c = cam();
    const before = c.screenToWorld(200, 150);
    c.zoomAt(200, 150, 2.5);
    const after = c.screenToWorld(200, 150);
    expect(after.x).toBeCloseTo(before.x, 6);
    expect(after.y).toBeCloseTo(before.y, 6);
  });
});
