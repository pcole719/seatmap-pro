import type { AnyNode, Block, SeatmapDocument } from "../editor/models";
import { isSeat } from "../editor/models";
import type { DocStats, SelectionSummary } from "./types";

/**
 * Derived state, computed once per change instead of by every panel on every
 * render. `PropertiesPanel`, `LayersPanel` and `ContextMenu` all used to run
 * `doc.nodes.filter(...)` in their render bodies.
 */

/** O(selection), not O(document) — the maps resolve an id without scanning. */
export function summarise(
  selection: ReadonlySet<string>,
  maps: { nodes: Map<string, AnyNode>; blocks: Map<string, Block> },
): SelectionSummary {
  let nodes = 0;
  let blocks = 0;
  let seats = 0;
  let lastNode: AnyNode | null = null;
  let lastBlock: Block | null = null;
  for (const id of selection) {
    const n = maps.nodes.get(id);
    if (n) {
      nodes += 1;
      if (isSeat(n)) seats += 1;
      lastNode = n;
      continue;
    }
    const b = maps.blocks.get(id);
    if (b) {
      blocks += 1;
      lastBlock = b;
    }
  }
  return {
    total: nodes + blocks,
    nodes,
    blocks,
    seats,
    singleNode: nodes === 1 && blocks === 0 ? lastNode : null,
    singleBlock: blocks === 1 && nodes === 0 ? lastBlock : null,
  };
}

export function countStats(d: SeatmapDocument): DocStats {
  let seats = 0;
  for (const n of d.nodes) if (isSeat(n)) seats += 1;
  return { nodes: d.nodes.length, seats, blocks: d.blocks.length };
}
