/**
 * Headless test rig for the editor.
 *
 * `createEditorBundle` needs no DOM — the store, spatial index, history and
 * camera are all plain objects — so a test can drive the real editor logic in
 * Node. Nothing here mocks the store; these are thin conveniences over it.
 */
import { createEditorBundle, type EditorBundle, type EditorState } from "../store/seatmap.store";
import { createBlockFromBounds, createDocument, createSeat } from "../editor/models/factory";
import type { AnyNode, Block, SeatNode, SeatmapDocument } from "../editor/models";
import { isSeat } from "../editor/models";

export interface Rig {
  bundle: EditorBundle;
  /** Current store state. Call it fresh after every mutation — actions replace it. */
  api(): EditorState;
  doc(): SeatmapDocument;
  nodes(): AnyNode[];
  seats(): SeatNode[];
  blocks(): Block[];
  node(id: string): AnyNode | undefined;
  block(id: string): Block | undefined;
  selection(): string[];
  /** Positions keyed by id, for asserting that a move/undo round-trips. */
  positions(): Record<string, { x: number; y: number }>;
}

export function rig(doc?: SeatmapDocument): Rig {
  const bundle = createEditorBundle(doc);
  const api = (): EditorState => bundle.store.getState();
  return {
    bundle,
    api,
    doc: () => api().doc,
    nodes: () => api().doc.nodes,
    seats: () => api().doc.nodes.filter(isSeat),
    blocks: () => api().doc.blocks,
    node: (id) => api().doc.nodes.find((n) => n.id === id),
    block: (id) => api().doc.blocks.find((b) => b.id === id),
    selection: () => [...api().selection].sort(),
    positions: () => {
      const out: Record<string, { x: number; y: number }> = {};
      for (const n of api().doc.nodes) out[n.id] = { x: n.x, y: n.y };
      for (const b of api().doc.blocks) out[b.id] = { x: b.x, y: b.y };
      return out;
    },
  };
}

/* ------------------------------- fixtures ------------------------------- */

/** An empty document — the state a fresh editor starts in. */
export function emptyDoc(): SeatmapDocument {
  return createDocument("Test Venue");
}

/**
 * A 3x3 grid of seats, 30px apart, centred on the origin, all wrapped in one
 * block. Small enough to assert on by hand, big enough to have rows, columns
 * and block membership.
 */
export function gridDoc(rows = 3, cols = 3, gap = 30): SeatmapDocument {
  const doc = createDocument("Grid Venue");
  const ox = -((cols - 1) * gap) / 2;
  const oy = -((rows - 1) * gap) / 2;
  const rowIds = Array.from({ length: rows }, (_, r) => `row_${r}`);
  const colIds = Array.from({ length: cols }, (_, c) => `col_${c}`);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const seat = createSeat({
        x: ox + c * gap,
        y: oy + r * gap,
        rowId: rowIds[r],
        columnId: colIds[c],
        row: String.fromCharCode(65 + r),
        column: String(c + 1),
        label: `${String.fromCharCode(65 + r)}${c + 1}`,
      });
      doc.nodes.push(seat);
    }
  }
  const w = (cols - 1) * gap + 40;
  const h = (rows - 1) * gap + 40;
  doc.blocks.push(
    createBlockFromBounds(
      "Block 1",
      { x: 0, y: 0, width: w, height: h },
      doc.nodes.map((n) => n.id),
    ),
  );
  return doc;
}

/**
 * A large document for benchmarks and for proving the bulk paths stay off the
 * O(n·m) route. Seats only, no block — membership is not what these measure.
 */
export function stressDoc(count = 10_000): SeatmapDocument {
  const doc = createDocument("Stress Venue");
  const side = Math.ceil(Math.sqrt(count));
  for (let i = 0; i < count; i++) {
    doc.nodes.push(
      createSeat({
        x: (i % side) * 20,
        y: Math.floor(i / side) * 20,
        rowId: `row_${Math.floor(i / side)}`,
        columnId: `col_${i % side}`,
      }),
    );
  }
  return doc;
}
