import type { Block, SeatmapDocument } from "./index";
import type { VenueSection } from "./venue";

/**
 * Block membership rules.
 *
 * A node belongs to at most one block. Nothing in the model *type* enforces
 * that — `Block.nodeIds` is just a list — so these helpers are where the rule
 * actually lives, and every path that changes membership goes through them.
 *
 * Two blocks claiming the same node was reachable before: `createBlockFromSelection`
 * on an overlapping selection produced it, and the delete-integrity repair had
 * to cope with it (finding S5).
 */

/**
 * Strip `ids` out of every block except `keep`, so claiming them elsewhere
 * cannot leave two owners. Returns the blocks it actually changed.
 */
export function detachFrom(
  blocks: readonly Block[],
  ids: Iterable<string>,
  keep?: string,
): Block[] {
  const taken = new Set(ids);
  const changed: Block[] = [];
  for (const b of blocks) {
    if (b.id === keep) continue;
    const kept = b.nodeIds.filter((id) => !taken.has(id));
    if (kept.length !== b.nodeIds.length) {
      b.nodeIds = kept;
      changed.push(b);
    }
  }
  return changed;
}

/** Every node claimed by more than one block. Empty when the invariant holds. */
export function doubleClaimed(doc: SeatmapDocument): string[] {
  const seen = new Set<string>();
  const clashes = new Set<string>();
  for (const b of doc.blocks) {
    for (const id of b.nodeIds) {
      if (seen.has(id)) clashes.add(id);
      seen.add(id);
    }
  }
  return [...clashes];
}

/**
 * The same rule, one level up: a block belongs to at most one section.
 *
 * Deliberately here rather than in `venue.ts`. Two membership rules in two
 * files drift — one grows a repair the other never learns about — so the block
 * rule and the section rule live side by side and are read together.
 *
 * A section's floor needs no equivalent: `floorId` is a single field, so
 * single-parent holds by construction rather than by enforcement.
 */
export function detachBlocksFrom(
  sections: readonly VenueSection[],
  ids: Iterable<string>,
  keep?: string,
): VenueSection[] {
  const taken = new Set(ids);
  const changed: VenueSection[] = [];
  for (const s of sections) {
    if (s.id === keep) continue;
    const kept = s.blockIds.filter((id) => !taken.has(id));
    if (kept.length !== s.blockIds.length) {
      s.blockIds = kept;
      changed.push(s);
    }
  }
  return changed;
}

/** Every block claimed by more than one section. Empty when the rule holds. */
export function doubleClaimedBlocks(doc: SeatmapDocument): string[] {
  const seen = new Set<string>();
  const clashes = new Set<string>();
  for (const s of doc.sections ?? []) {
    for (const id of s.blockIds) {
      if (seen.has(id)) clashes.add(id);
      seen.add(id);
    }
  }
  return [...clashes];
}
