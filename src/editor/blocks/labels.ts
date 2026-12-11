import type { Block, Rect, SeatNode } from "../models";
import { seatNumbers } from "../rows/numbering";
import { frameBox, type BlockLayout } from "./layout";

/**
 * Row and column labels drawn *by the block*, from the seats it holds.
 *
 * Distinct from the `LabelNode` route, which produces real nodes that select,
 * move and export like anything else. These are presentation: they follow the
 * block's frame, they re-derive when the bank is resized, and there is nothing
 * to keep in step by hand. A venue wants one or the other, and the block layout
 * is where the choice lives.
 */

export interface EdgeLabel {
  text: string;
  x: number;
  y: number;
  align: CanvasTextAlign;
  baseline: CanvasTextBaseline;
}

/** Distance from the frame to a label, in world units before zoom. */
export const LABEL_GAP = 10;

interface Lane {
  key: string;
  /** Centre of the lane along the axis being labelled. */
  centre: number;
}

/**
 * The distinct rows (or columns) of a block's seats, in map order.
 *
 * Grouped by `rowId`/`columnId` rather than by coordinate, so a row stays one
 * row after somebody drags a seat out of line, then ordered by position, so the
 * labels read down the map rather than in the order the rows were created.
 */
function lanes(seats: readonly SeatNode[], axis: "row" | "column"): Lane[] {
  const groups = new Map<string, { total: number; count: number }>();
  for (const seat of seats) {
    const key = axis === "row" ? seat.rowId : seat.columnId;
    const value = axis === "row" ? seat.y : seat.x;
    const entry = groups.get(key);
    if (entry) {
      entry.total += value;
      entry.count += 1;
    } else groups.set(key, { total: value, count: 1 });
  }
  return [...groups.entries()]
    .map(([key, g]) => ({ key, centre: g.total / g.count }))
    .sort((a, b) => a.centre - b.centre);
}

/**
 * Where a block's row labels go.
 *
 * The text comes from the numbering engine rather than from the seats' own
 * `row` strings: the layout's format is the venue's house rule for how rows are
 * named, and reading it off the seats would ignore whatever was configured.
 */
export function rowLabels(
  block: Block,
  seats: readonly SeatNode[],
  layout: BlockLayout,
): EdgeLabel[] {
  const style = layout.rowLabels;
  if (!style.visible) return [];
  const rows = lanes(seats, "row");
  if (!rows.length) return [];

  const box: Rect = frameBox(block, layout);
  const names = seatNumbers(style.format, rows.length);
  const out: EdgeLabel[] = [];
  rows.forEach((lane, i) => {
    if (style.side === "left" || style.side === "both") {
      out.push({
        text: names[i],
        x: box.x - LABEL_GAP,
        y: lane.centre,
        align: "right",
        baseline: "middle",
      });
    }
    if (style.side === "right" || style.side === "both") {
      out.push({
        text: names[i],
        x: box.x + box.width + LABEL_GAP,
        y: lane.centre,
        align: "left",
        baseline: "middle",
      });
    }
  });
  return out;
}

export function columnLabels(
  block: Block,
  seats: readonly SeatNode[],
  layout: BlockLayout,
): EdgeLabel[] {
  const style = layout.columnLabels;
  if (!style.visible) return [];
  const columns = lanes(seats, "column");
  if (!columns.length) return [];

  const box: Rect = frameBox(block, layout);
  const names = seatNumbers(style.format, columns.length);
  const out: EdgeLabel[] = [];
  columns.forEach((lane, i) => {
    if (style.side === "top" || style.side === "both") {
      out.push({
        text: names[i],
        x: lane.centre,
        y: box.y - LABEL_GAP,
        align: "center",
        baseline: "bottom",
      });
    }
    if (style.side === "bottom" || style.side === "both") {
      out.push({
        text: names[i],
        x: lane.centre,
        y: box.y + box.height + LABEL_GAP,
        align: "center",
        baseline: "top",
      });
    }
  });
  return out;
}
