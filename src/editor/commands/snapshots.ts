import type { Xf } from "../../store/seatmap.store";

/**
 * Compact undo payloads.
 *
 * A move or transform over a 10k selection used to be recorded as two plain
 * objects keyed by id — `{ id: { x, y } }` — which is roughly 20,000 small
 * objects plus the map slots holding them, retained for the life of the entry.
 * Packing the numbers into typed arrays cuts that to 8 bytes per value with one
 * allocation, and the ids are references the document already holds.
 *
 * Exactness matters more than size here: undo must land on the value that was
 * there before, not on a value re-derived by arithmetic. Both formats below
 * store absolute numbers for that reason, and a move stores its delta *on top
 * of* the before values rather than instead of them, so redo is
 * `before + delta` rather than an accumulating `current + delta`.
 */

export interface CompactPositions {
  ids: string[];
  x: Float64Array;
  y: Float64Array;
}

export function packPositions(
  entries: readonly { id: string; x: number; y: number }[],
): CompactPositions {
  const ids = new Array<string>(entries.length);
  const x = new Float64Array(entries.length);
  const y = new Float64Array(entries.length);
  for (let i = 0; i < entries.length; i++) {
    ids[i] = entries[i].id;
    x[i] = entries[i].x;
    y[i] = entries[i].y;
  }
  return { ids, x, y };
}

/** Five numbers per entry: x, y, width, height, rotation. */
export const XF_STRIDE = 5;

export interface CompactTransforms {
  ids: string[];
  data: Float64Array;
}

export function packTransforms(entries: readonly { id: string; xf: Xf }[]): CompactTransforms {
  const ids = new Array<string>(entries.length);
  const data = new Float64Array(entries.length * XF_STRIDE);
  for (let i = 0; i < entries.length; i++) {
    const { id, xf } = entries[i];
    ids[i] = id;
    const o = i * XF_STRIDE;
    data[o] = xf.x;
    data[o + 1] = xf.y;
    data[o + 2] = xf.width;
    data[o + 3] = xf.height;
    data[o + 4] = xf.rotation;
  }
  return { ids, data };
}

export function readTransform(snapshot: CompactTransforms, i: number): Xf {
  const o = i * XF_STRIDE;
  const d = snapshot.data;
  return {
    x: d[o],
    y: d[o + 1],
    width: d[o + 2],
    height: d[o + 3],
    rotation: d[o + 4],
  };
}
