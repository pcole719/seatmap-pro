import type { SeatNode, SeatmapDocument } from "../models";
import { isSeat } from "../models";
import { sectionOfBlock } from "../models/venue";

/**
 * House style, per block.
 *
 * A venue does not draw every section the same way: a premium tier, a
 * restricted-view stand and a hospitality box all read differently on a real
 * map. Until now the only per-seat colour was the price category, which is a
 * different question — what a seat *costs* is not what it *looks like*.
 */
export interface SeatTheme {
  fill?: string;
  border?: string;
  borderWidth?: number;
  outline?: string;
  textColor?: string;
  fontSize?: number;
}

/**
 * A theme with the cheap question already answered.
 *
 * `plain` is the whole performance story: a themed seat with nothing but a fill
 * still takes the renderer's fast path — one `fillStyle` write and one fill, no
 * `save`/`restore` — which is what holds 60fps at 10k nodes. Only a block that
 * actually asked for a border or an outline pays for one.
 */
export interface ResolvedTheme extends SeatTheme {
  plain: boolean;
}

const isPlain = (t: SeatTheme): boolean =>
  t.border === undefined && t.outline === undefined && t.fontSize === undefined;

/**
 * Merge a chain of themes, nearest last.
 *
 * The order is fixed and written down once:
 * `seat override → block → section → document`. The same chain shape as the
 * block layout, for the same reason — three copies of a precedence rule is
 * three rules.
 */
function merge(...layers: (SeatTheme | undefined)[]): ResolvedTheme {
  const out: SeatTheme = {};
  for (const layer of layers) {
    if (!layer) continue;
    for (const [key, value] of Object.entries(layer)) {
      if (value !== undefined) (out as Record<string, unknown>)[key] = value;
    }
  }
  return { ...out, plain: isPlain(out) };
}

/**
 * Does this document theme anything at all?
 *
 * The cheap exit. A venue that has never set a theme builds no map, does no
 * per-seat lookup and pays nothing for the feature existing.
 */
export function hasThemes(doc: SeatmapDocument): boolean {
  if (doc.seatTheme) return true;
  for (const b of doc.blocks) if (b.seatTheme) return true;
  for (const n of doc.nodes) if (isSeat(n) && n.metadata.theme) return true;
  return false;
}

/**
 * The theme in force for every themed seat, by seat id.
 *
 * **Resolved once per block, not once per seat.** The chain walk and the object
 * merge happen once for each of a venue's few dozen blocks; every seat in a
 * block then shares one frozen result. Doing it per seat would put an object
 * allocation inside the draw loop.
 *
 * Returns null when nothing is themed, so the renderer can skip the lookup
 * entirely rather than probing an empty map ten thousand times a frame.
 */
export function buildSeatThemes(doc: SeatmapDocument): Map<string, ResolvedTheme> | null {
  if (!hasThemes(doc)) return null;

  const sectionTheme = new Map<string, SeatTheme | undefined>();
  for (const b of doc.blocks) {
    sectionTheme.set(b.id, sectionOfBlock(doc, b.id)?.seatTheme);
  }

  const perBlock = new Map<string, ResolvedTheme>();
  for (const b of doc.blocks) {
    perBlock.set(b.id, merge(doc.seatTheme, sectionTheme.get(b.id), b.seatTheme));
  }

  const out = new Map<string, ResolvedTheme>();
  const owner = new Map<string, string>();
  for (const b of doc.blocks) {
    for (const id of b.nodeIds) if (!owner.has(id)) owner.set(id, b.id);
  }

  const documentLevel = merge(doc.seatTheme);
  for (const n of doc.nodes) {
    if (!isSeat(n)) continue;
    const blockId = owner.get(n.id);
    const base = blockId ? perBlock.get(blockId) : documentLevel;
    const override = n.metadata.theme;
    // A seat with no override of its own shares the block's resolved object
    // rather than getting a copy: at 10k seats that is 10k allocations saved.
    out.set(n.id, override ? merge(base, override) : (base ?? documentLevel));
  }
  return out;
}

/**
 * What colour a seat is drawn.
 *
 * **Status wins.** Sold, held and killed are facts about inventory, and a house
 * style must not be able to hide them — a themed map that shows a sold seat as
 * available is worse than an unthemed one.
 */
export function themedFill(
  seat: SeatNode,
  theme: ResolvedTheme | undefined,
  statusFill: string,
  categoryColour: string | null,
): string {
  const sellable = seat.status === "available" && !seat.metadata.held && !seat.metadata.killed;
  if (!sellable) return statusFill;
  return theme?.fill ?? categoryColour ?? statusFill;
}
