import { describe, expect, it } from "vitest";
import { anchorFor, handleAxes, selectionHandles, type HandleId } from "./gizmo";
import type { Rect } from "../models";

const box: Rect = { x: 0, y: 0, width: 100, height: 60 };

describe("selectionHandles", () => {
  it("returns the eight resize handles plus the rotate knob", () => {
    const ids = selectionHandles(box, 1).map((h) => h.id);
    expect(ids).toEqual(["nw", "n", "ne", "e", "se", "s", "sw", "w", "rotate"]);
  });

  it("places the corners on the box corners", () => {
    const h = selectionHandles(box, 1);
    expect(h.find((x) => x.id === "nw")).toMatchObject({ x: 0, y: 0 });
    expect(h.find((x) => x.id === "se")).toMatchObject({ x: 100, y: 60 });
  });

  it("places edge handles at the midpoints", () => {
    const h = selectionHandles(box, 1);
    expect(h.find((x) => x.id === "n")).toMatchObject({ x: 50, y: 0 });
    expect(h.find((x) => x.id === "w")).toMatchObject({ x: 0, y: 30 });
  });

  it("keeps the rotate knob a constant distance in screen pixels", () => {
    // 28px above the box, so in world units it must scale inversely with zoom.
    const at1 = selectionHandles(box, 1).find((h) => h.id === "rotate")!;
    const at2 = selectionHandles(box, 2).find((h) => h.id === "rotate")!;
    expect(at1.y).toBe(-28);
    expect(at2.y).toBe(-14);
    expect(at1.x).toBe(50);
  });
});

describe("anchorFor", () => {
  it("anchors a corner handle to the opposite corner", () => {
    expect(anchorFor("nw", box)).toEqual({ x: 100, y: 60 });
    expect(anchorFor("se", box)).toEqual({ x: 0, y: 0 });
    expect(anchorFor("ne", box)).toEqual({ x: 0, y: 60 });
    expect(anchorFor("sw", box)).toEqual({ x: 100, y: 0 });
  });

  it("anchors an edge handle to the opposite edge's midpoint", () => {
    expect(anchorFor("n", box)).toEqual({ x: 50, y: 60 });
    expect(anchorFor("e", box)).toEqual({ x: 0, y: 30 });
  });

  it("anchors rotation to the centre", () => {
    expect(anchorFor("rotate", box)).toEqual({ x: 50, y: 30 });
  });

  it("never returns the handle's own position, or dragging would divide by zero", () => {
    const handles = selectionHandles(box, 1);
    for (const h of handles) {
      if (h.id === "rotate") continue;
      const a = anchorFor(h.id, box);
      const axes = handleAxes(h.id);
      if (axes.sx) expect(a.x).not.toBe(h.x);
      if (axes.sy) expect(a.y).not.toBe(h.y);
    }
  });
});

describe("handleAxes", () => {
  it("scales both axes from a corner", () => {
    for (const id of ["nw", "ne", "se", "sw"] as HandleId[]) {
      expect(handleAxes(id)).toEqual({ sx: true, sy: true });
    }
  });

  it("scales one axis from an edge", () => {
    expect(handleAxes("e")).toEqual({ sx: true, sy: false });
    expect(handleAxes("w")).toEqual({ sx: true, sy: false });
    expect(handleAxes("n")).toEqual({ sx: false, sy: true });
    expect(handleAxes("s")).toEqual({ sx: false, sy: true });
  });
});
