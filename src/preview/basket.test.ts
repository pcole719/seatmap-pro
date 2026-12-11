import { describe, expect, it } from "vitest";
import type { SeatNode, SeatmapDocument } from "../editor/models";
import { isSeat } from "../editor/models";
import { createCategory } from "../editor/models/categories";
import { gridDoc } from "../test/factory";
import type { SeatAvailability } from "./availability";
import {
  MAX_BASKET,
  basketText,
  buildLookup,
  describeSeat,
  formatPrice,
  summarise,
  togglePick,
} from "./basket";

const seatsOf = (doc: SeatmapDocument): SeatNode[] => doc.nodes.filter(isSeat);

/** Everything available unless the test says otherwise. */
function allAvailable(doc: SeatmapDocument): Map<string, SeatAvailability> {
  return new Map(seatsOf(doc).map((s) => [s.id, "available" as SeatAvailability]));
}

describe("seat description", () => {
  it("names the block, the row and the seat", () => {
    const doc = gridDoc(3, 3);
    const seat = seatsOf(doc)[4];
    const info = describeSeat(seat, "available", buildLookup(doc));

    expect(info.block).toBe("Block 1");
    expect(info.row).toBe("B");
    expect(info.column).toBe("2");
    expect(info.label).toBe("B2");
  });

  it("carries the category's price", () => {
    const doc = gridDoc(2, 2);
    const category = createCategory("Premium", 0, 85);
    doc.categories = [category];
    const seat = seatsOf(doc)[0];
    seat.metadata.categoryId = category.id;

    const info = describeSeat(seat, "available", buildLookup(doc));
    expect(info.category?.name).toBe("Premium");
    expect(info.price).toBe(85);
  });

  it("reports no price rather than zero when the venue was never priced", () => {
    const doc = gridDoc(2, 2);
    const info = describeSeat(seatsOf(doc)[0], "available", buildLookup(doc));
    expect(info.price).toBeNull();
  });

  it("survives a seat in no block", () => {
    const doc = gridDoc(2, 2);
    doc.blocks = [];
    expect(describeSeat(seatsOf(doc)[0], "available", buildLookup(doc)).block).toBeNull();
  });
});

describe("picking seats", () => {
  it("adds an available seat", () => {
    const result = togglePick([], "a", "available");
    expect(result).toEqual({ ok: true, picked: ["a"], added: true });
  });

  it("refuses a seat someone else has", () => {
    expect(togglePick([], "a", "reserved")).toEqual({ ok: false, reason: "unavailable" });
    expect(togglePick([], "a", "unavailable")).toEqual({ ok: false, reason: "unavailable" });
  });

  it("removes a seat already picked", () => {
    const result = togglePick(["a", "b"], "a", "available");
    expect(result).toEqual({ ok: true, picked: ["b"], added: false });
  });

  it("lets go of a seat that has since become unavailable", () => {
    // The only way out of a basket that went stale, so removal never checks
    // availability the way adding does.
    const result = togglePick(["a"], "a", "reserved");
    expect(result).toEqual({ ok: true, picked: [], added: false });
  });

  it("caps the basket", () => {
    const full = Array.from({ length: MAX_BASKET }, (_, i) => `s${i}`);
    expect(togglePick(full, "extra", "available")).toEqual({ ok: false, reason: "full" });
    // A seat already in the full basket can still come out.
    expect(togglePick(full, "s0", "available").ok).toBe(true);
  });

  it("does not mutate the array it was given", () => {
    const picked = ["a"];
    togglePick(picked, "b", "available");
    togglePick(picked, "a", "available");
    expect(picked).toEqual(["a"]);
  });
});

describe("basket summary", () => {
  it("keeps the order the seats were picked in", () => {
    const doc = gridDoc(3, 3);
    const seats = seatsOf(doc);
    const picked = [seats[8].id, seats[0].id, seats[4].id];

    const summary = summarise(doc, picked, allAvailable(doc), buildLookup(doc));
    expect(summary.lines.map((l) => l.label)).toEqual(["C3", "A1", "B2"]);
  });

  it("totals the priced lines and says the map is priced", () => {
    const doc = gridDoc(2, 2);
    const category = createCategory("Stalls", 0, 40);
    doc.categories = [category];
    const seats = seatsOf(doc);
    seats[0].metadata.categoryId = category.id;
    seats[1].metadata.categoryId = category.id;

    const summary = summarise(doc, [seats[0].id, seats[1].id], allAvailable(doc), buildLookup(doc));
    expect(summary.total).toBe(80);
    expect(summary.priced).toBe(true);
  });

  it("reports not-priced rather than a confident zero", () => {
    const doc = gridDoc(2, 2);
    const summary = summarise(doc, [seatsOf(doc)[0].id], allAvailable(doc), buildLookup(doc));
    expect(summary.priced).toBe(false);
    expect(summary.total).toBe(0);
  });

  it("drops a seat that has been deleted underneath the basket", () => {
    const doc = gridDoc(2, 2);
    const summary = summarise(
      doc,
      ["nope", seatsOf(doc)[0].id],
      allAvailable(doc),
      buildLookup(doc),
    );
    expect(summary.lines).toHaveLength(1);
  });

  it("flags a full basket", () => {
    const doc = gridDoc(4, 4);
    const picked = seatsOf(doc)
      .slice(0, MAX_BASKET)
      .map((s) => s.id);
    expect(summarise(doc, picked, allAvailable(doc), buildLookup(doc)).full).toBe(true);
  });
});

describe("basket text", () => {
  it("is tab separated, one line per seat", () => {
    const doc = gridDoc(2, 2);
    const seats = seatsOf(doc);
    const summary = summarise(doc, [seats[0].id, seats[3].id], allAvailable(doc), buildLookup(doc));
    const lines = basketText(summary).split("\n");

    expect(lines).toHaveLength(2);
    expect(lines[0].split("\t")).toEqual(["Block 1", "Row A", "Seat 1", "", ""]);
  });
});

describe("price formatting", () => {
  it("always shows two decimals, so a column of prices lines up", () => {
    expect(formatPrice(40)).toBe("40.00");
    expect(formatPrice(12.5)).toBe("12.50");
  });
});
