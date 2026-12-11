import { describe, expect, it } from "vitest";
import { gridDoc, rig } from "../../test/factory";
import { isSeat, type SeatmapDocument } from "../models";
import { createCategory } from "./categories";
import { capacityOf } from "./capacity";
import { priceContext, resolvePrice, revenueByTier } from "./pricing";
import { deserialize, serialize } from "../../persistence/json";

const seatsOf = (doc: SeatmapDocument) => doc.nodes.filter(isSeat);

/** A venue with two tiers, one section and one block. */
function venue() {
  const doc = gridDoc(2, 2);
  const premium = createCategory("Premium", 0, 85);
  const standard = createCategory("Standard", 1, 30);
  doc.categories = [premium, standard];
  doc.sections = [{ id: "s1", name: "Stalls", blockIds: [doc.blocks[0].id] }];
  return { doc, premium, standard };
}

const priceOf = (doc: SeatmapDocument, index = 0) =>
  resolvePrice(seatsOf(doc)[index], priceContext(doc));

describe("resolving a price", () => {
  it("finds nothing on an unpriced venue", () => {
    const resolved = priceOf(gridDoc(2, 2));
    expect(resolved.price).toBeNull();
    expect(resolved.source).toBe("none");
  });

  it("takes a section's tier", () => {
    const { doc, standard } = venue();
    doc.sections![0].priceId = standard.id;
    const resolved = priceOf(doc);
    expect(resolved.price).toBe(30);
    expect(resolved.source).toBe("section");
    // The panel has to be able to say *where* it came from, not just show a
    // number with no provenance.
    expect(resolved.from).toBe("Stalls");
  });

  it("prefers the block's tier over the section's", () => {
    const { doc, premium, standard } = venue();
    doc.sections![0].priceId = standard.id;
    doc.blocks[0].priceId = premium.id;
    const resolved = priceOf(doc);
    expect(resolved.price).toBe(85);
    expect(resolved.source).toBe("block");
  });

  it("prefers the seat's own tier over the block's", () => {
    const { doc, premium, standard } = venue();
    doc.blocks[0].priceId = premium.id;
    seatsOf(doc)[0].metadata.categoryId = standard.id;
    const resolved = priceOf(doc);
    expect(resolved.price).toBe(30);
    expect(resolved.source).toBe("category");
  });

  it("prefers a per-seat override over everything", () => {
    const { doc, premium } = venue();
    doc.blocks[0].priceId = premium.id;
    seatsOf(doc)[0].metadata.priceOverride = 500;
    const resolved = priceOf(doc);
    expect(resolved.price).toBe(500);
    expect(resolved.source).toBe("seat");
  });

  it("treats zero as a price and absent as absent", () => {
    // A free-entry venue and an unpriced one are different facts. Collapsing
    // `0` and `undefined` is how a venue ends up giving away a stand.
    const { doc } = venue();
    seatsOf(doc)[0].metadata.priceOverride = 0;
    expect(priceOf(doc).price).toBe(0);
    expect(priceOf(doc).source).toBe("seat");

    delete seatsOf(doc)[0].metadata.priceOverride;
    expect(priceOf(doc).price).toBeNull();
  });

  it("skips a tier that carries no price rather than reporting zero", () => {
    const doc = gridDoc(2, 2);
    const free = createCategory("Unpriced", 0);
    doc.categories = [free];
    doc.blocks[0].priceId = free.id;
    expect(priceOf(doc).price).toBeNull();
  });

  it("gives every seat exactly one price with a named source", () => {
    const { doc, premium } = venue();
    doc.blocks[0].priceId = premium.id;
    const ctx = priceContext(doc);
    for (const seat of seatsOf(doc)) {
      const resolved = resolvePrice(seat, ctx);
      expect(resolved.price).toBe(85);
      expect(resolved.source).toBe("block");
    }
  });
});

describe("revenue at capacity", () => {
  it("sums each tier's seats at its resolved price", () => {
    const { doc, premium } = venue();
    doc.blocks[0].priceId = premium.id;
    const [tier] = revenueByTier(doc);
    expect(tier.seats).toBe(4);
    expect(tier.revenue).toBe(340);
  });

  it("counts unpriced seats under a null tier rather than as free", () => {
    // An unpriced corner of the map has to be visible, not silently zero.
    const { doc } = venue();
    const tiers = revenueByTier(doc);
    expect(tiers).toHaveLength(1);
    expect(tiers[0].category).toBeNull();
    expect(tiers[0].revenue).toBe(0);
    expect(tiers[0].seats).toBe(4);
  });

  it("reaches the capacity report", () => {
    const { doc, premium } = venue();
    doc.blocks[0].priceId = premium.id;
    expect(capacityOf(doc).revenueAtCapacity).toBe(340);
  });
});

describe("pricing through the store", () => {
  it("prices a whole block with one field, not one write per seat", () => {
    const { doc, premium } = venue();
    const r = rig(doc);
    r.api().setBlockPrice(r.blocks()[0].id, premium.id);

    expect(r.block(r.blocks()[0].id)!.priceId).toBe(premium.id);
    // Not a single seat was touched.
    expect(r.seats().every((s) => s.metadata.priceOverride === undefined)).toBe(true);
    expect(capacityOf(r.doc()).revenueAtCapacity).toBe(340);
  });

  it("undoes a block price", () => {
    const { doc, premium } = venue();
    const r = rig(doc);
    r.api().setBlockPrice(r.blocks()[0].id, premium.id);
    r.api().undo();
    expect(r.block(r.blocks()[0].id)!.priceId).toBeUndefined();
  });

  it("sets and clears a per-seat override as one step each", () => {
    const { doc } = venue();
    const r = rig(doc);
    const id = r.seats()[0].id;

    r.api().setSeatPriceOverride([id], 42);
    expect(r.seats()[0].metadata.priceOverride).toBe(42);

    r.api().setSeatPriceOverride([id], null);
    expect(r.seats()[0].metadata.priceOverride).toBeUndefined();

    r.api().undo();
    expect(r.seats()[0].metadata.priceOverride).toBe(42);
  });

  it("prices a section", () => {
    const { doc, standard } = venue();
    const r = rig(doc);
    r.api().setSectionPrice("s1", standard.id);
    expect(priceOf(r.doc()).price).toBe(30);
  });
});

describe("prices survive persistence", () => {
  it("round-trips block and section tiers and seat overrides", () => {
    const { doc, premium, standard } = venue();
    doc.blocks[0].priceId = premium.id;
    doc.sections![0].priceId = standard.id;
    seatsOf(doc)[0].metadata.priceOverride = 0;

    const back = deserialize(serialize(doc));
    expect(back.blocks[0].priceId).toBe(premium.id);
    expect(back.sections![0].priceId).toBe(standard.id);
    // Zero survives as zero, not as absent.
    expect(seatsOf(back)[0].metadata.priceOverride).toBe(0);
  });

  it("clears a tier reference that points at nothing", () => {
    // The same class of bug as a dangling nodeId, and just as invisible.
    const { doc } = venue();
    doc.blocks[0].priceId = "gone";
    expect(deserialize(serialize(doc)).blocks[0].priceId).toBeUndefined();
  });
});
