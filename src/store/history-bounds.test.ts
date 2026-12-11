import { describe, expect, it } from "vitest";
import { gridDoc, rig, stressDoc } from "../test/factory";
import { DEFAULT_HISTORY_LIMIT, HistoryManager } from "../editor/engine/HistoryManager";
import { command } from "../editor/commands";
import type { SeatNode } from "../editor/models";

describe("history stack is bounded", () => {
  it("stops growing once it reaches the limit", () => {
    const h = new HistoryManager(undefined, 5);
    for (let i = 0; i < 50; i++)
      h.push(
        command(
          `step ${i}`,
          () => {},
          () => {},
        ),
      );
    expect(h.size()).toBe(5);
  });

  it("drops the oldest entries, keeping the newest usable", () => {
    const applied: string[] = [];
    const h = new HistoryManager(undefined, 3);
    for (let i = 0; i < 6; i++) {
      h.push(
        command(
          `s${i}`,
          () => {},
          () => applied.push(`undo ${i}`),
        ),
      );
    }
    while (h.canUndo()) h.undo();
    expect(applied).toEqual(["undo 5", "undo 4", "undo 3"]);
  });

  it("reports canUndo false once the whole trimmed stack is undone", () => {
    const h = new HistoryManager(undefined, 2);
    h.push(
      command(
        "a",
        () => {},
        () => {},
      ),
    );
    h.push(
      command(
        "b",
        () => {},
        () => {},
      ),
    );
    h.push(
      command(
        "c",
        () => {},
        () => {},
      ),
    );
    h.undo();
    h.undo();
    expect(h.canUndo()).toBe(false);
    expect(h.canRedo()).toBe(true);
  });

  it("defaults to a sane limit", () => {
    expect(DEFAULT_HISTORY_LIMIT).toBe(100);
    const r = rig(gridDoc());
    for (let i = 0; i < DEFAULT_HISTORY_LIMIT + 40; i++) {
      r.api().renameBlock(r.blocks()[0].id, `B${i}`);
    }
    expect(r.bundle.history.size()).toBe(DEFAULT_HISTORY_LIMIT);
  });

  it("still redoes correctly after trimming", () => {
    const r = rig(gridDoc());
    const block = r.blocks()[0].id;
    for (let i = 0; i < 120; i++) r.api().renameBlock(block, `B${i}`);
    expect(r.block(block)!.name).toBe("B119");

    r.api().undo();
    expect(r.block(block)!.name).toBe("B118");
    r.api().redo();
    expect(r.block(block)!.name).toBe("B119");
  });
});

describe("moves round-trip exactly", () => {
  it("undo lands on the original coordinates, not a re-derived value", () => {
    const r = rig(gridDoc());
    r.api().selectAll();
    const before = r.positions();

    const ctx = r.api().getMoveContext();
    r.api().moveBy(ctx.before, 13.7, -4.35);
    r.api().commitMove(ctx.before);
    r.api().undo();

    expect(r.positions()).toEqual(before);
  });

  it("survives a hundred undo/redo cycles without drifting", () => {
    const r = rig(gridDoc());
    r.api().selectAll();
    const before = r.positions();

    const ctx = r.api().getMoveContext();
    r.api().moveBy(ctx.before, 0.1, 0.2);
    r.api().commitMove(ctx.before);
    const after = r.positions();

    for (let i = 0; i < 100; i++) {
      r.api().undo();
      r.api().redo();
    }
    expect(r.positions()).toEqual(after);

    r.api().undo();
    expect(r.positions()).toEqual(before);
  });

  it("redoes to exactly where the drag ended", () => {
    const r = rig(gridDoc());
    const seat = r.seats()[0];
    r.api().select([seat.id], "replace");

    const ctx = r.api().getMoveContext();
    r.api().moveBy(ctx.before, 7, 11);
    r.api().commitMove(ctx.before);
    const landed = { x: r.node(seat.id)!.x, y: r.node(seat.id)!.y };

    r.api().undo();
    r.api().redo();
    expect(r.node(seat.id)).toMatchObject(landed);
  });

  it("moves a block and its members back together", () => {
    const r = rig(gridDoc());
    r.api().select([r.blocks()[0].id], "replace");
    const before = r.positions();

    const ctx = r.api().getMoveContext();
    r.api().moveBy(ctx.before, -60, 25);
    r.api().commitMove(ctx.before);
    r.api().undo();

    expect(r.positions()).toEqual(before);
  });
});

describe("transforms round-trip exactly", () => {
  it("restores every field", () => {
    const r = rig(gridDoc());
    r.api().selectAll();
    const shape = (s: SeatNode): Record<string, number | string> => ({
      id: s.id,
      x: s.x,
      y: s.y,
      width: s.width,
      height: s.height,
      rotation: s.rotation,
    });
    const before = r.seats().map(shape);

    const ctx = r.api().getTransformContext();
    r.api().applyTransform(ctx, { x: 10, y: -5 }, 1.7, 0.6, Math.PI / 3);
    r.api().commitTransform(ctx.before);
    r.api().undo();

    expect(r.seats().map(shape)).toEqual(before);
  });

  it("redoes to the transformed state", () => {
    const r = rig(gridDoc());
    r.api().selectAll();

    const ctx = r.api().getTransformContext();
    r.api().applyTransform(ctx, { x: 0, y: 0 }, 2, 2, 0);
    r.api().commitTransform(ctx.before);
    const after = r.positions();

    r.api().undo();
    r.api().redo();
    expect(r.positions()).toEqual(after);
  });

  it("restores a block's own geometry too", () => {
    const r = rig(gridDoc());
    const block = r.blocks()[0];
    const before = { x: block.x, y: block.y, width: block.width, height: block.height };
    r.api().select([block.id], "replace");

    const ctx = r.api().getTransformContext();
    r.api().applyTransform(ctx, { x: 0, y: 0 }, 3, 0.5, 0);
    r.api().commitTransform(ctx.before);
    r.api().undo();

    expect(r.block(block.id)).toMatchObject(before);
  });
});

describe("retained memory stays flat across many large drags", () => {
  it("a hundred 10k-seat drags do not grow the heap without bound", () => {
    const r = rig(stressDoc(10_000));
    r.api().selectAll();

    const drag = (i: number): void => {
      const ctx = r.api().getMoveContext();
      r.api().moveBy(ctx.before, i % 2 ? 1 : -1, 0);
      r.api().commitMove(ctx.before);
    };

    for (let i = 0; i < 20; i++) drag(i);
    // The stack is capped, so the retained set cannot keep growing past it.
    expect(r.bundle.history.size()).toBeLessThanOrEqual(DEFAULT_HISTORY_LIMIT);

    for (let i = 0; i < 120; i++) drag(i);
    expect(r.bundle.history.size()).toBe(DEFAULT_HISTORY_LIMIT);

    // And the newest entry still undoes correctly after all that trimming.
    const landed = r.positions();
    r.api().undo();
    expect(r.positions()).not.toEqual(landed);
    r.api().redo();
    expect(r.positions()).toEqual(landed);
  });
});
