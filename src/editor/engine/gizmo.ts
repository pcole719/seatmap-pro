import type { Point, Rect } from "../models";

export type HandleId = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w" | "rotate";

export interface Handle {
  id: HandleId;
  x: number;
  y: number;
}

/** World-space positions of the 8 resize handles + the rotate knob. The rotate
 *  knob sits a constant screen distance above the box, hence the zoom term. */
export function selectionHandles(b: Rect, zoom: number): Handle[] {
  const l = b.x;
  const t = b.y;
  const r = b.x + b.width;
  const bo = b.y + b.height;
  const cx = b.x + b.width / 2;
  const cy = b.y + b.height / 2;
  const off = 28 / zoom;
  return [
    { id: "nw", x: l, y: t },
    { id: "n", x: cx, y: t },
    { id: "ne", x: r, y: t },
    { id: "e", x: r, y: cy },
    { id: "se", x: r, y: bo },
    { id: "s", x: cx, y: bo },
    { id: "sw", x: l, y: bo },
    { id: "w", x: l, y: cy },
    { id: "rotate", x: cx, y: t - off },
  ];
}

/** The fixed point a resize handle scales *away from* (its opposite corner/edge). */
export function anchorFor(id: HandleId, b: Rect): Point {
  const l = b.x;
  const t = b.y;
  const r = b.x + b.width;
  const bo = b.y + b.height;
  const cx = b.x + b.width / 2;
  const cy = b.y + b.height / 2;
  switch (id) {
    case "nw":
      return { x: r, y: bo };
    case "ne":
      return { x: l, y: bo };
    case "se":
      return { x: l, y: t };
    case "sw":
      return { x: r, y: t };
    case "n":
      return { x: cx, y: bo };
    case "s":
      return { x: cx, y: t };
    case "e":
      return { x: l, y: cy };
    case "w":
      return { x: r, y: cy };
    default:
      return { x: cx, y: cy };
  }
}

/** Which axes a handle scales: corners both, edges one. */
export function handleAxes(id: HandleId): { sx: boolean; sy: boolean } {
  if (id === "e" || id === "w") return { sx: true, sy: false };
  if (id === "n" || id === "s") return { sx: false, sy: true };
  return { sx: true, sy: true };
}
