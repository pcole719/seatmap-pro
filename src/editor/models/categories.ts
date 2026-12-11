import type { SeatmapDocument } from "./index";
import { isSeat } from "./index";
import { uid } from "./factory";

/**
 * Price categories as real objects.
 *
 * `metadata.category` was free text hashed to an HSL colour: no legend, no
 * rename, no reuse, and two seats spelled "Premium" and "premium " were
 * different tiers that happened to look similar. A category people actually
 * sell against needs an identity, a colour they chose, and a price.
 *
 * Seats reference a category by id. The free-text field is kept for one
 * migration hop — see `adoptLegacyCategories`.
 */
export interface Category {
  id: string;
  name: string;
  /** Any CSS colour the renderer can paint. */
  color: string;
  /** Optional: not every venue prices the map itself. */
  price?: number;
}

/** Distinguishable without being garish, and stable across sessions. */
const SWATCHES = [
  "#4c9aff",
  "#3fb37f",
  "#e08a2b",
  "#ff5c9e",
  "#a78bfa",
  "#38bdf8",
  "#f472b6",
  "#facc15",
];

export function createCategory(name: string, index = 0, price?: number): Category {
  return {
    id: uid("cat"),
    name,
    color: SWATCHES[index % SWATCHES.length],
    price,
  };
}

export interface CategoryTally {
  category: Category | null;
  seats: number;
  /** Null when the category carries no price. */
  revenue: number | null;
}

/**
 * Seats per category, including the ones assigned to none.
 *
 * Ordered as the document lists its categories, with "uncategorised" last —
 * a legend reads better when it does not reshuffle as seats are assigned.
 */
export function tallyByCategory(doc: SeatmapDocument): CategoryTally[] {
  const counts = new Map<string, number>();
  let uncategorised = 0;
  for (const n of doc.nodes) {
    if (!isSeat(n)) continue;
    const id = n.metadata.categoryId;
    if (!id) {
      uncategorised += 1;
      continue;
    }
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }

  const out: CategoryTally[] = (doc.categories ?? []).map((category) => {
    const seats = counts.get(category.id) ?? 0;
    return {
      category,
      seats,
      revenue: category.price === undefined ? null : category.price * seats,
    };
  });
  if (uncategorised) out.push({ category: null, seats: uncategorised, revenue: null });
  return out;
}

/**
 * Adopt the old free-text `category` field.
 *
 * Runs on import. Distinct spellings become distinct categories, which is
 * honest: the editor genuinely could not tell them apart before, and quietly
 * merging them would be a guess about the venue's intent.
 */
export function adoptLegacyCategories(doc: SeatmapDocument): void {
  const existing = new Map((doc.categories ?? []).map((c) => [c.name, c]));
  const created: Category[] = [];

  for (const n of doc.nodes) {
    if (!isSeat(n)) continue;
    const legacy = n.metadata.category;
    if (!legacy || n.metadata.categoryId) continue;

    let category = existing.get(legacy);
    if (!category) {
      category = createCategory(legacy, existing.size + created.length);
      existing.set(legacy, category);
      created.push(category);
    }
    n.metadata.categoryId = category.id;
  }

  if (created.length) doc.categories = [...(doc.categories ?? []), ...created];
}
