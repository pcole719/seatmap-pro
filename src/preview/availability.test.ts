import { describe, expect, it } from "vitest";
import type { SeatNode, SeatmapDocument } from "../editor/models";
import { isSeat } from "../editor/models";
import { emptyDoc, gridDoc } from "../test/factory";
import {
  buildAvailability,
  tallyAvailability,
  PREVIEW_UNAVAILABLE_RATIO,
  type SeatAvailability,
} from "./availability";

const seatsOf = (doc: SeatmapDocument): SeatNode[] => doc.nodes.filter(isSeat);

const count = (map: ReadonlyMap<string, SeatAvailability>, which: SeatAvailability): number =>
  [...map.values()].filter((v) => v === which).length;

describe("preview availability", () => {
  it("marks exactly the requested share of seats, not merely that on average", () => {
    const doc = gridDoc(10, 10); // 100 seats
    const map = buildAvailability(doc);
    const tally = tallyAvailability(map);

    expect(tally.total).toBe(100);
    expect(tally.reserved + tally.unavailable).toBe(100 * PREVIEW_UNAVAILABLE_RATIO);
    expect(tally.available).toBe(85);
  });

  it("rounds the target on a room that does not divide evenly", () => {
    const doc = gridDoc(3, 3); // 9 seats -> round(1.35) = 1
    const tally = tallyAvailability(buildAvailability(doc));
    expect(tally.reserved + tally.unavailable).toBe(1);
  });

  it("is stable: the same document and seed always mark the same seats", () => {
    const doc = gridDoc(8, 8);
    const a = buildAvailability(doc);
    const b = buildAvailability(doc);
    expect([...b.entries()]).toEqual([...a.entries()]);
  });

  it("marks different seats under a different seed", () => {
    const doc = gridDoc(8, 8);
    const a = buildAvailability(doc, { seed: "one" });
    const b = buildAvailability(doc, { seed: "two" });
    expect([...b.entries()]).not.toEqual([...a.entries()]);
    // ...but still the same number of them.
    expect(tallyAvailability(a).available).toBe(tallyAvailability(b).available);
  });

  it("uses both states, so a busy room does not read as one flat grey", () => {
    const map = buildAvailability(gridDoc(10, 10));
    expect(count(map, "reserved")).toBeGreaterThan(0);
    expect(count(map, "unavailable")).toBeGreaterThan(0);
  });

  it("never overrides what the document itself says", () => {
    const doc = gridDoc(6, 6);
    const seats = seatsOf(doc);
    seats[0].status = "sold";
    seats[1].metadata.killed = true;
    seats[2].metadata.held = true;

    const map = buildAvailability(doc);
    expect(map.get(seats[0].id)).toBe("reserved");
    expect(map.get(seats[1].id)).toBe("unavailable");
    expect(map.get(seats[2].id)).toBe("reserved");
  });

  it("counts seats the venue already sold toward the target", () => {
    const doc = gridDoc(10, 10);
    for (const seat of seatsOf(doc).slice(0, 10)) seat.status = "sold";

    const tally = tallyAvailability(buildAvailability(doc));
    // Ten already gone, fifteen wanted: only five more are invented.
    expect(tally.reserved + tally.unavailable).toBe(15);
  });

  it("does not push past the target when the venue is already fuller than it", () => {
    const doc = gridDoc(10, 10);
    for (const seat of seatsOf(doc).slice(0, 40)) seat.status = "sold";

    const tally = tallyAvailability(buildAvailability(doc));
    expect(tally.reserved + tally.unavailable).toBe(40);
  });

  it("leaves the document untouched — a preview must not damage the venue", () => {
    const doc = gridDoc(6, 6);
    const before = JSON.stringify(doc);
    buildAvailability(doc);
    expect(JSON.stringify(doc)).toBe(before);
  });

  it("handles an empty document", () => {
    expect(buildAvailability(emptyDoc()).size).toBe(0);
  });

  it("honours an explicit ratio, including the degenerate ends", () => {
    const doc = gridDoc(5, 5);
    expect(tallyAvailability(buildAvailability(doc, { ratio: 0 })).available).toBe(25);
    expect(tallyAvailability(buildAvailability(doc, { ratio: 1 })).available).toBe(0);
  });
});
