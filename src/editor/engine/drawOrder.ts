import type { AnyNode } from "../models";

/**
 * Draw order for the node layers.
 *
 * Nodes paint in document order unless something has actually been raised or
 * lowered, in which case `zIndex` decides. The `hasCustomZ` gate is the whole
 * point: sorting every culled node on every frame would trade a correctness bug
 * for a performance one, and on a venue where nobody has touched z-order there
 * is nothing to sort. The store maintains the flag on structural change.
 *
 * Sorting is stable, so nodes sharing a `zIndex` keep their document order.
 */
export function orderForDraw(nodes: AnyNode[], hasCustomZ: boolean): AnyNode[] {
  if (!hasCustomZ) return nodes;
  return [...nodes].sort((a, b) => a.zIndex - b.zIndex);
}

/** True when any node carries a non-default `zIndex` and the sort is worth doing. */
export function anyCustomZ(nodes: readonly AnyNode[]): boolean {
  for (const n of nodes) if (n.zIndex !== 0) return true;
  return false;
}
