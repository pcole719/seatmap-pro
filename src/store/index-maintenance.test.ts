import { describe, expect, it } from "vitest";
import { gridDoc, rig, stressDoc, type Rig } from "../test/factory";

/**
 * Does the spatial index list this node near that point?
 *
 * Deliberately asks the index rather than `hitTest`: hit-testing falls back to
 * blocks when no node matches, and after an align several seats can share a
 * position, so neither answers "is this node indexed here" cleanly.
 */
const indexed = (r: Rig, id: string, x: number, y: number): boolean =>
  r.bundle.index.queryPoint({ x, y }).some((n) => n.id === id);

/**
 * The whole risk of scoped reindexing is a stale index: a node the engine can
 * no longer find because the store skipped work it actually needed. Every test
 * below asks the index, not the document.
 */
describe("the index tracks scoped geometry changes", () => {
  it("finds a dragged seat at its new position, not its old one", () => {
    const r = rig(gridDoc());
    const seat = r.seats()[0];
    const from = { x: seat.x, y: seat.y };

    r.api().select([seat.id], "replace");
    const ctx = r.api().getMoveContext();
    r.api().moveBy(ctx.before, 500, 500);
    r.api().commitMove(ctx.before);

    expect(indexed(r, seat.id, from.x, from.y)).toBe(false);
    expect(indexed(r, seat.id, from.x + 500, from.y + 500)).toBe(true);
  });

  it("puts it back where it was after undo", () => {
    const r = rig(gridDoc());
    const seat = r.seats()[0];
    const from = { x: seat.x, y: seat.y };

    r.api().select([seat.id], "replace");
    const ctx = r.api().getMoveContext();
    r.api().moveBy(ctx.before, 500, 500);
    r.api().commitMove(ctx.before);
    r.api().undo();

    expect(indexed(r, seat.id, from.x, from.y)).toBe(true);
    expect(indexed(r, seat.id, from.x + 500, from.y + 500)).toBe(false);
  });

  it("tracks a transform that both moves and grows a seat", () => {
    const r = rig(gridDoc());
    const seat = r.seats()[0];
    r.api().select([seat.id], "replace");

    const ctx = r.api().getTransformContext();
    r.api().applyTransform(ctx, { x: 1000, y: 1000 }, 3, 3, 0);
    r.api().commitTransform(ctx.before);

    const moved = r.node(seat.id)!;
    expect(indexed(r, seat.id, moved.x, moved.y)).toBe(true);
  });

  it("tracks a block move, which carries its members", () => {
    const r = rig(gridDoc());
    const member = r.seats()[4];
    r.api().select([r.blocks()[0].id], "replace");

    const ctx = r.api().getMoveContext();
    r.api().moveBy(ctx.before, 800, 0);
    r.api().commitMove(ctx.before);

    expect(indexed(r, member.id, member.x - 800, member.y)).toBe(false);
    expect(indexed(r, member.id, member.x, member.y)).toBe(true);
  });

  it("tracks a layout that rearranges every seat in a block", () => {
    const r = rig(gridDoc());
    r.api().select([r.blocks()[0].id], "replace");
    r.api().applyLayout("circle");

    for (const s of r.seats()) expect(indexed(r, s.id, s.x, s.y)).toBe(true);
  });

  it("tracks an align, and its undo", () => {
    const r = rig(gridDoc());
    r.api().selectAll();
    r.api().alignSeats("left");
    for (const s of r.seats()) expect(indexed(r, s.id, s.x, s.y)).toBe(true);

    r.api().undo();
    for (const s of r.seats()) expect(indexed(r, s.id, s.x, s.y)).toBe(true);
  });

  it("tracks a distribute", () => {
    const r = rig(gridDoc());
    r.api().selectAll();
    r.api().distributeSeats("h");
    for (const s of r.seats()) expect(indexed(r, s.id, s.x, s.y)).toBe(true);
  });

  it("agrees with a full rebuild after a scoped move", () => {
    const r = rig(gridDoc());
    r.api().select([r.seats()[0].id, r.seats()[8].id], "replace");
    const ctx = r.api().getMoveContext();
    r.api().moveBy(ctx.before, 137, -244);
    r.api().commitMove(ctx.before);

    const scoped = r.seats().map((s) => indexed(r, s.id, s.x, s.y));
    r.bundle.index.build(r.nodes()); // force the full path
    const rebuilt = r.seats().map((s) => indexed(r, s.id, s.x, s.y));
    expect(scoped).toEqual(rebuilt);
    expect(scoped.every(Boolean)).toBe(true);
  });
});

describe("property-only edits leave the index alone and intact", () => {
  it("keeps hit-testing working after a row rename", () => {
    const r = rig(gridDoc());
    r.api().renameRow("row_0", "AA");
    for (const s of r.seats()) expect(indexed(r, s.id, s.x, s.y)).toBe(true);
  });

  it("keeps hit-testing working after a bulk status change", () => {
    const r = rig(gridDoc());
    r.api().selectAll();
    r.api().setSeatStatusForSelection("sold");
    for (const s of r.seats()) expect(indexed(r, s.id, s.x, s.y)).toBe(true);
  });

  it("keeps hit-testing working after a shape change and its undo", () => {
    const r = rig(gridDoc());
    r.api().selectAll();
    r.api().setSeatShapeForSelection("square");
    r.api().undo();
    for (const s of r.seats()) expect(indexed(r, s.id, s.x, s.y)).toBe(true);
  });

  it("does not recount document stats for a rename", () => {
    const r = rig(gridDoc());
    const before = r.api().stats;
    r.api().renameBlock(r.blocks()[0].id, "Renamed");
    // Same values, and the same object — the recount was skipped entirely.
    expect(r.api().stats).toBe(before);
  });
});

describe("membership changes still rebuild everything", () => {
  it("indexes a newly added seat", () => {
    const r = rig(gridDoc());
    r.api().addSeatAt(600, 600);
    expect(indexed(r, r.selection()[0], 600, 600)).toBe(true);
  });

  it("drops a deleted seat from the index", () => {
    const r = rig(gridDoc());
    const seat = r.seats()[0];
    r.api().select([seat.id], "replace");
    r.api().deleteSelected();
    expect(indexed(r, seat.id, seat.x, seat.y)).toBe(false);
  });

  it("re-indexes on undo of a delete", () => {
    const r = rig(gridDoc());
    const seat = r.seats()[0];
    r.api().select([seat.id], "replace");
    r.api().deleteSelected();
    r.api().undo();
    expect(indexed(r, seat.id, seat.x, seat.y)).toBe(true);
  });

  it("recounts stats when the document actually changes", () => {
    const r = rig(gridDoc());
    r.api().addSeatAt(600, 600);
    expect(r.api().stats.seats).toBe(10);
  });

  it("re-indexes after an import", () => {
    const r = rig(gridDoc());
    const json = r.api().exportJSON();
    const fresh = rig(gridDoc(2, 2));
    fresh.api().importJSON(json);
    for (const s of fresh.seats()) expect(indexed(fresh, s.id, s.x, s.y)).toBe(true);
  });
});

describe("cost", () => {
  it("moves a handful of seats in a 10k venue without touching the rest", () => {
    const r = rig(stressDoc(10_000));
    r.api().select(
      r
        .nodes()
        .slice(0, 20)
        .map((n) => n.id),
      "replace",
    );
    const ctx = r.api().getMoveContext();

    const run = (i: number): void => {
      r.api().moveBy(ctx.before, i % 2 ? 1 : -1, 0);
      r.api().commitMove(ctx.before);
    };
    for (let i = 0; i < 5; i++) run(i);

    const started = performance.now();
    for (let i = 0; i < 50; i++) run(i);
    const ms = (performance.now() - started) / 50;

    // A full index rebuild over 10,000 nodes is milliseconds; twenty scoped
    // updates are microseconds. Anything near a rebuild fails this.
    expect(ms).toBeLessThan(1);
  });

  it("falls back to a rebuild when the move covers most of the document", () => {
    // Not a speed assertion — just that the crossover path is still correct.
    const r = rig(stressDoc(2_000));
    r.api().selectAll();
    const ctx = r.api().getMoveContext();
    r.api().moveBy(ctx.before, 5, 5);
    r.api().commitMove(ctx.before);

    for (const s of r.seats().slice(0, 50)) expect(indexed(r, s.id, s.x, s.y)).toBe(true);
  });
});
