import type { Block, SeatmapDocument } from "./index";
import { uid } from "./factory";
import type { SeatTheme } from "../engine/blockTheme";

/**
 * The venue above the block: floors, and the sections on them.
 *
 * The editor could draw a venue but not describe one. A block was the largest
 * thing that existed, so "the balcony", "the west stand" and "everything on
 * level 2" had nowhere to live, and a price or a house style could only be set
 * one block at a time.
 *
 * **Structure is grouping metadata, never a new node type.** Floors and
 * sections are id-keyed records on the document that *reference* blocks; blocks
 * continue to own their nodes. The M2 invariant — a node belongs to at most one
 * block — is untouched, and the spatial index, the renderer and every bulk path
 * stay exactly as they are.
 */

export interface VenueFloor {
  id: string;
  name: string;
  /** Ground = 0, balcony = 1, and so on. Drives ordering, not geometry. */
  level: number;
}

export interface VenueSection {
  id: string;
  name: string;
  floorId?: string;
  /** Blocks belonging to this section, in display order. */
  blockIds: string[];
  /** House style for every block in the section (T6.6). */
  seatTheme?: SeatTheme;
  /** The tier every block in the section is priced at (T6.7). */
  priceId?: string;
}

export function createFloor(name: string, level = 0): VenueFloor {
  return { id: uid("floor"), name, level };
}

export function createSection(name: string, floorId?: string): VenueSection {
  return { id: uid("section"), name, blockIds: [], ...(floorId ? { floorId } : {}) };
}

/** Floors bottom to top. A stable sort, so two floors on one level keep their
 *  authoring order rather than swapping about between renders. */
export function sortedFloors(doc: SeatmapDocument): VenueFloor[] {
  return [...(doc.floors ?? [])].sort((a, b) => a.level - b.level);
}

/** The section claiming a block, if any. */
export function sectionOfBlock(doc: SeatmapDocument, blockId: string): VenueSection | null {
  for (const s of doc.sections ?? []) if (s.blockIds.includes(blockId)) return s;
  return null;
}

/** The floor a block sits on, through its section. */
export function floorOfBlock(doc: SeatmapDocument, blockId: string): VenueFloor | null {
  const section = sectionOfBlock(doc, blockId);
  if (!section?.floorId) return null;
  return (doc.floors ?? []).find((f) => f.id === section.floorId) ?? null;
}

/**
 * Blocks not on the active floor.
 *
 * **A floor is a filter, not a fourth zoom level.** The preview's three levels
 * are defined by what fits on screen, and a balcony overlaps the stalls in
 * world space — a level derived from zoom could not tell them apart. One floor
 * is active at a time instead, and everything on another floor is out of the
 * way entirely: out of the draw pass *and* out of hit testing, because a block
 * you cannot see but can still click is worse than either.
 *
 * A null active floor means no filtering — the whole venue at once, which is
 * both the default and what every document without floors gets.
 *
 * Blocks belonging to no floor stay visible on every floor. They are unplaced,
 * not hidden, and dropping them the moment someone adds a first floor would
 * make the feature look like it deleted their venue.
 */
export function hiddenBlockIds(doc: SeatmapDocument, activeFloorId: string | null): Set<string> {
  const hidden = new Set<string>();
  if (!activeFloorId || !doc.floors?.length) return hidden;
  for (const section of doc.sections ?? []) {
    if (!section.floorId || section.floorId === activeFloorId) continue;
    for (const id of section.blockIds) hidden.add(id);
  }
  return hidden;
}

/** Nodes belonging to blocks that the active floor hides. */
export function hiddenNodeIds(doc: SeatmapDocument, activeFloorId: string | null): Set<string> {
  const blocks = hiddenBlockIds(doc, activeFloorId);
  const nodes = new Set<string>();
  if (!blocks.size) return nodes;
  for (const b of doc.blocks) {
    if (!blocks.has(b.id)) continue;
    for (const id of b.nodeIds) nodes.add(id);
  }
  return nodes;
}

/** The blocks the active floor shows, in document order. */
export function visibleBlocks(doc: SeatmapDocument, activeFloorId: string | null): Block[] {
  const hidden = hiddenBlockIds(doc, activeFloorId);
  return hidden.size ? doc.blocks.filter((b) => !hidden.has(b.id)) : doc.blocks;
}
