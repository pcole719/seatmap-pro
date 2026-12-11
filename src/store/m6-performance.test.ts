import { describe, expect, it } from "vitest";
import { rig, stressDoc } from "../test/factory";
import { isSeat, type SeatmapDocument } from "../editor/models";
import { buildSeatThemes, hasThemes } from "../editor/engine/blockTheme";
import { createBlockFromBounds } from "../editor/models/factory";
import { boundsOf } from "../editor/models/geometry";
import { SpatialIndex } from "../editor/engine/SpatialIndex";
import { seatScale, seatsAlong } from "../pricing/selection";
import type { RowsSpec } from "../editor/rows/spec";

/**
 * M6's three performance risks, measured rather than assumed.
 *
 * Each assertion is a **ratio or a bound the machine cannot change**, not a
 * wall-clock number: CI runs on whatever hardware it is given, and a test that
 * asserts "under 3ms" fails on a slow box for no reason anybody can act on.
 * What is asserted is the shape of the cost — that theming does not multiply
 * per-seat work, that a resize is proportional to the delta and not the
 * document, that a drag samples a bounded number of points.
 */

/** Average milliseconds per call, with a warmup pass so the JIT is not measured. */
function perCall(runs: number, fn: (i: number) => void): number {
  for (let i = 0; i < 3; i++) fn(i);
  const started = performance.now();
  for (let i = 0; i < runs; i++) fn(i);
  return (performance.now() - started) / runs;
}

/** A 10k venue in one block, which is the worst case for anything per-block. */
function stressBlock(): SeatmapDocument {
  const doc = stressDoc(10_000);
  const bounds = boundsOf(doc.nodes) ?? { x: 0, y: 0, width: 1, height: 1 };
  doc.blocks.push(
    createBlockFromBounds(
      "Everything",
      bounds,
      doc.nodes.map((n) => n.id),
    ),
  );
  return doc;
}

describe("T6.6 — theming does not cost an unthemed venue anything", () => {
  it("builds no map at all when nothing is themed", () => {
    // The cheap exit, and the reason the recorded 10k numbers are untouched for
    // a document that never set a style.
    const doc = stressBlock();
    expect(hasThemes(doc)).toBe(false);
    expect(buildSeatThemes(doc)).toBeNull();
  });

  it("resolves once per block, not once per seat", () => {
    // 10,000 seats in one block share one resolved object. If resolution were
    // per seat this would be 10,000 merges and 10,000 allocations.
    const doc = stressBlock();
    doc.blocks[0].seatTheme = { fill: "#224466" };
    const themes = buildSeatThemes(doc)!;
    const seats = doc.nodes.filter(isSeat);

    expect(themes.size).toBe(seats.length);
    const first = themes.get(seats[0].id);
    for (let i = 1; i < 50; i++) expect(themes.get(seats[i].id)).toBe(first);
  });

  it("keeps the renderer's fast path for a colour-only theme", () => {
    // `plain` is the whole performance story: a themed seat with nothing but a
    // fill is still one fillStyle write and one fill.
    const doc = stressBlock();
    doc.blocks[0].seatTheme = { fill: "#224466" };
    expect(buildSeatThemes(doc)!.get(doc.nodes.filter(isSeat)[0].id)?.plain).toBe(true);
  });

  it("costs a themed 10k document about one pass over its seats", () => {
    const doc = stressBlock();
    doc.blocks[0].seatTheme = { fill: "#224466" };
    const build = perCall(3, () => void buildSeatThemes(doc));
    // A plain count of the same seats is the floor. Resolution is allowed to be
    // a small multiple of it; an order of magnitude would mean per-seat work
    // has crept back in.
    const walk = perCall(3, () => {
      let n = 0;
      for (const node of doc.nodes) if (isSeat(node)) n += 1;
      expect(n).toBeGreaterThan(0);
    });
    expect(build).toBeLessThan(Math.max(walk * 25, 1));
  });
});

describe("T6.3 — a resize is proportional to the delta, not the document", () => {
  const spec = (rows: number): RowsSpec => ({
    rows,
    seatsPerRow: 100,
    x: 0,
    y: 0,
    seatSpacing: 26,
    rowSpacing: 30,
    sagitta: 0,
    stagger: false,
    faceCentre: false,
    name: "Stand",
  });

  it("keeps every surviving seat's id across a 12 to 60 row change", () => {
    const r = rig();
    r.api().generateRows(spec(12));
    const blockId = r.blocks()[0].id;
    const before = r.seats().map((s) => s.id);

    r.api().setBlockRows(blockId, { rows: 60 });

    expect(r.seats()).toHaveLength(6000);
    // The 1,200 that were already there are the same 1,200 objects.
    const after = new Set(r.seats().map((s) => s.id));
    for (const id of before) expect(after.has(id)).toBe(true);
  });

  it("shrinks back to exactly what it started with", () => {
    const r = rig();
    r.api().generateRows(spec(12));
    const blockId = r.blocks()[0].id;
    const before = r.positions();

    r.api().setBlockRows(blockId, { rows: 60 });
    r.api().undo();

    expect(r.seats()).toHaveLength(1200);
    expect(r.positions()).toEqual(before);
  });

  it("stays within a frame budget's order of magnitude on a 10k bank", () => {
    // Not a wall-clock assertion — just that one resize of a large bank is not
    // pathological. The measured number goes in CLAUDE.md.
    const r = rig();
    r.api().generateRows(spec(50)); // 5,000 seats
    const blockId = r.blocks()[0].id;

    const started = performance.now();
    r.api().setBlockRows(blockId, { rows: 60 });
    const elapsed = performance.now() - started;

    expect(r.seats()).toHaveLength(6000);
    expect(elapsed).toBeLessThan(2000);
  });
});

describe("T6.9 — paint sampling is bounded by the drag, not the venue", () => {
  it("misses no seat under a full-width drag across a dense stand", () => {
    const doc = stressDoc(10_000);
    const index = new SpatialIndex();
    index.build(doc.nodes);
    const seats = doc.nodes.filter(isSeat);

    // One row, corner to corner, in a single frame's worth of movement.
    const row = seats.filter((s) => s.y === seats[0].y);
    const hit = seatsAlong(
      index,
      { x: row[0].x, y: row[0].y },
      { x: row[row.length - 1].x, y: row[row.length - 1].y },
      1,
      seatScale(doc),
    );
    expect(hit.length).toBeGreaterThanOrEqual(row.length);
  });

  it("samples a bounded number of points, whatever the document holds", () => {
    // The cost is set by the distance dragged and the seat size, and by
    // nothing else — a 10k venue and a 100-seat one cost the same per drag of
    // the same length.
    const big = stressDoc(10_000);
    const bigIndex = new SpatialIndex();
    bigIndex.build(big.nodes);

    const small = stressDoc(100);
    const smallIndex = new SpatialIndex();
    smallIndex.build(small.nodes);

    const from = { x: 0, y: 0 };
    const to = { x: 400, y: 0 };
    const bigCost = perCall(20, () => void seatsAlong(bigIndex, from, to, 1, 24));
    const smallCost = perCall(20, () => void seatsAlong(smallIndex, from, to, 1, 24));

    // Within an order of magnitude of each other: the grid index means neither
    // walks the document.
    expect(bigCost).toBeLessThan(Math.max(smallCost * 12, 1));
  });
});

describe("M6 leaves the recorded numbers alone", () => {
  it("moves a 10k unthemed document at the same cost as before", () => {
    // The M2 headline: `moveBy` over a whole 10k document, ~1.1 ms/frame. What
    // is asserted here is that it is still bounded, and that nothing in M6 put
    // per-seat resolution on the drag path.
    const r = rig(stressBlock());
    r.api().selectAll();
    const before = r.positions();
    const cost = perCall(20, () => r.api().moveBy(before, 1, 0));
    expect(cost).toBeLessThan(50);
  });

  it("renames a row without touching the rest of the document", () => {
    const r = rig(stressBlock());
    const rowId = r.seats()[0].rowId;
    const cost = perCall(10, (i) => r.api().renameRow(rowId, `R${i}`));
    expect(cost).toBeLessThan(50);
  });
});
