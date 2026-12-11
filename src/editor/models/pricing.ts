import type { SeatNode, SeatmapDocument } from "./index";
import { isSeat } from "./index";
import type { Category } from "./categories";
import { sectionOfBlock } from "./venue";

/**
 * What a seat costs.
 *
 * `Category` already carries an optional price and is already the tier object,
 * so this adds **no second pricing concept**. What it adds is the ability to
 * address the existing one at three levels: "this hall is Premium" should be
 * one field, not a bulk write across four thousand seats.
 */

/** Which level in the chain actually answered. */
export type PriceSource = "seat" | "category" | "block" | "section" | "none";

export interface ResolvedPrice {
  /** Null when nothing priced this seat at all. */
  price: number | null;
  source: PriceSource;
  /** The tier that supplied it, when a tier did. */
  category: Category | null;
  /** Where it was inherited from, for a panel to name: "Stalls", "Premium". */
  from: string | null;
}

/**
 * Lookups the chain needs, built once per document.
 *
 * The same discipline as the seat description and the theme resolution: walking
 * `sections` and `block.nodeIds` per seat is O(seats x blocks) and would be run
 * once per row of a price report.
 */
export interface PriceContext {
  categories: Map<string, Category>;
  /** Seat id to the block that claims it. */
  blockOf: Map<string, string>;
  /** Block id to the tier it is priced at. */
  blockPrice: Map<string, string>;
  /** Block id to its section's tier. */
  sectionPrice: Map<string, { id: string; name: string }>;
}

export function priceContext(doc: SeatmapDocument): PriceContext {
  const categories = new Map((doc.categories ?? []).map((c) => [c.id, c]));
  const blockOf = new Map<string, string>();
  const blockPrice = new Map<string, string>();
  const sectionPrice = new Map<string, { id: string; name: string }>();

  for (const b of doc.blocks) {
    for (const id of b.nodeIds) if (!blockOf.has(id)) blockOf.set(id, b.id);
    if (b.priceId) blockPrice.set(b.id, b.priceId);
    const section = sectionOfBlock(doc, b.id);
    if (section?.priceId) sectionPrice.set(b.id, { id: section.priceId, name: section.name });
  }
  return { categories, blockOf, blockPrice, sectionPrice };
}

/**
 * The price in force for one seat, and where it came from.
 *
 * The source matters as much as the number: a panel showing `85.00` with no
 * provenance cannot tell anyone whether that came from the seat, its tier or
 * the hall it sits in, and so cannot be trusted when it is wrong.
 *
 * **A price of zero is a price; absent is absent.** `undefined` and `0` must not
 * collapse, or a free-entry venue is indistinguishable from an unpriced one —
 * the same distinction the basket already makes with `priced: false`.
 */
export function resolvePrice(seat: SeatNode, ctx: PriceContext): ResolvedPrice {
  const override = seat.metadata.priceOverride;
  if (override !== undefined && Number.isFinite(override)) {
    return { price: override, source: "seat", category: null, from: null };
  }

  const own = seat.metadata.categoryId ? ctx.categories.get(seat.metadata.categoryId) : undefined;
  if (own?.price !== undefined) {
    return { price: own.price, source: "category", category: own, from: own.name };
  }

  const blockId = ctx.blockOf.get(seat.id);
  if (blockId) {
    const blockTier = ctx.blockPrice.get(blockId);
    const tier = blockTier ? ctx.categories.get(blockTier) : undefined;
    if (tier?.price !== undefined) {
      return { price: tier.price, source: "block", category: tier, from: tier.name };
    }

    const section = ctx.sectionPrice.get(blockId);
    const sectionTier = section ? ctx.categories.get(section.id) : undefined;
    if (sectionTier?.price !== undefined) {
      return {
        price: sectionTier.price,
        source: "section",
        category: sectionTier,
        from: section?.name ?? sectionTier.name,
      };
    }
  }

  return { price: null, source: "none", category: own ?? null, from: null };
}

export interface PricedTally {
  category: Category | null;
  seats: number;
  /** Revenue if every one of them sold at its resolved price. */
  revenue: number;
}

/**
 * Revenue at capacity, per tier.
 *
 * "At capacity" rather than "expected": this is what the room is worth if it
 * sells out, which is the number a venue actually plans against. Seats with no
 * price contribute nothing and are counted under a null tier, so an unpriced
 * corner of the map is visible rather than silently free.
 */
export function revenueByTier(doc: SeatmapDocument): PricedTally[] {
  const ctx = priceContext(doc);
  const byTier = new Map<string, PricedTally>();
  const unpriced: PricedTally = { category: null, seats: 0, revenue: 0 };

  for (const node of doc.nodes) {
    if (!isSeat(node)) continue;
    const resolved = resolvePrice(node, ctx);
    if (resolved.price === null) {
      unpriced.seats += 1;
      continue;
    }
    const key = resolved.category?.id ?? "__seat__";
    let entry = byTier.get(key);
    if (!entry) {
      entry = { category: resolved.category, seats: 0, revenue: 0 };
      byTier.set(key, entry);
    }
    entry.seats += 1;
    entry.revenue += resolved.price;
  }

  const out = [...byTier.values()];
  if (unpriced.seats) out.push(unpriced);
  return out;
}
