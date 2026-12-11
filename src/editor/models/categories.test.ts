import { describe, expect, it } from "vitest";
import {
  adoptLegacyCategories,
  createCategory,
  tallyByCategory,
  type Category,
} from "./categories";
import { emptyDoc, gridDoc } from "../../test/factory";
import { isSeat } from "./index";

const withCategories = (categories: Category[]) => {
  const doc = gridDoc();
  doc.categories = categories;
  return doc;
};

describe("createCategory", () => {
  it("gives each category a distinct id", () => {
    expect(createCategory("A").id).not.toBe(createCategory("A").id);
  });

  it("cycles through the swatches rather than repeating one colour", () => {
    const colours = [0, 1, 2, 3].map((i) => createCategory("x", i).color);
    expect(new Set(colours).size).toBe(4);
  });

  it("wraps round when there are more categories than swatches", () => {
    expect(createCategory("x", 0).color).toBe(createCategory("x", 8).color);
  });

  it("carries a price when given one", () => {
    expect(createCategory("Stalls", 0, 45).price).toBe(45);
    expect(createCategory("Stalls", 0).price).toBeUndefined();
  });
});

describe("tallyByCategory", () => {
  it("counts seats per category", () => {
    const premium = createCategory("Premium", 0);
    const doc = withCategories([premium]);
    for (const n of doc.nodes.slice(0, 4)) {
      if (isSeat(n)) n.metadata.categoryId = premium.id;
    }

    const tally = tallyByCategory(doc);
    expect(tally[0]).toMatchObject({ seats: 4 });
    expect(tally[0].category?.name).toBe("Premium");
  });

  it("reports uncategorised seats last", () => {
    const premium = createCategory("Premium", 0);
    const doc = withCategories([premium]);
    const first = doc.nodes[0];
    if (isSeat(first)) first.metadata.categoryId = premium.id;

    const tally = tallyByCategory(doc);
    expect(tally[tally.length - 1]).toMatchObject({ category: null, seats: 8 });
  });

  it("omits the uncategorised row when every seat is assigned", () => {
    const only = createCategory("All", 0);
    const doc = withCategories([only]);
    for (const n of doc.nodes) if (isSeat(n)) n.metadata.categoryId = only.id;

    expect(tallyByCategory(doc).every((t) => t.category !== null)).toBe(true);
  });

  it("keeps a category with no seats, so the legend does not flicker", () => {
    const doc = withCategories([createCategory("Unused", 0)]);
    expect(tallyByCategory(doc)[0]).toMatchObject({ seats: 0 });
  });

  it("multiplies out revenue where a price exists", () => {
    const priced = createCategory("Stalls", 0, 25);
    const doc = withCategories([priced]);
    for (const n of doc.nodes.slice(0, 3)) if (isSeat(n)) n.metadata.categoryId = priced.id;

    expect(tallyByCategory(doc)[0].revenue).toBe(75);
  });

  it("reports no revenue rather than zero when a category is unpriced", () => {
    const doc = withCategories([createCategory("Free", 0)]);
    expect(tallyByCategory(doc)[0].revenue).toBeNull();
  });

  it("copes with a document that has no categories at all", () => {
    const tally = tallyByCategory(gridDoc());
    expect(tally).toEqual([{ category: null, seats: 9, revenue: null }]);
  });

  it("returns nothing for an empty document", () => {
    expect(tallyByCategory(emptyDoc())).toEqual([]);
  });
});

describe("adoptLegacyCategories", () => {
  it("turns free text into a real category", () => {
    const doc = gridDoc();
    for (const n of doc.nodes.slice(0, 3)) if (isSeat(n)) n.metadata.category = "Premium";

    adoptLegacyCategories(doc);

    expect(doc.categories).toHaveLength(1);
    expect(doc.categories?.[0].name).toBe("Premium");
    const seat = doc.nodes[0];
    expect(isSeat(seat) && seat.metadata.categoryId).toBe(doc.categories?.[0].id);
  });

  it("shares one category across every seat that named it", () => {
    const doc = gridDoc();
    for (const n of doc.nodes) if (isSeat(n)) n.metadata.category = "Stalls";
    adoptLegacyCategories(doc);

    const ids = doc.nodes.filter(isSeat).map((s) => s.metadata.categoryId);
    expect(new Set(ids).size).toBe(1);
  });

  it("keeps distinct spellings distinct, rather than guessing they are one tier", () => {
    const doc = gridDoc();
    const seats = doc.nodes.filter(isSeat);
    seats[0].metadata.category = "Premium";
    seats[1].metadata.category = "premium";
    adoptLegacyCategories(doc);

    expect(doc.categories).toHaveLength(2);
  });

  it("leaves seats that already reference a category alone", () => {
    const existing = createCategory("Kept", 0);
    const doc = withCategories([existing]);
    const seat = doc.nodes.filter(isSeat)[0];
    seat.metadata.category = "Ignored";
    seat.metadata.categoryId = existing.id;

    adoptLegacyCategories(doc);
    expect(doc.categories).toHaveLength(1);
    expect(seat.metadata.categoryId).toBe(existing.id);
  });

  it("does nothing to a document with no legacy values", () => {
    const doc = gridDoc();
    adoptLegacyCategories(doc);
    expect(doc.categories).toBeUndefined();
  });

  it("is idempotent", () => {
    const doc = gridDoc();
    for (const n of doc.nodes) if (isSeat(n)) n.metadata.category = "Stalls";
    adoptLegacyCategories(doc);
    adoptLegacyCategories(doc);
    expect(doc.categories).toHaveLength(1);
  });
});
