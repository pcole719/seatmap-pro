import { describe, expect, it } from "vitest";
import { emptyDoc, gridDoc, rig, stressDoc } from "../test/factory";
import { createLabel } from "../editor/models/factory";

describe("selectionSummary", () => {
  it("starts empty", () => {
    const r = rig(gridDoc());
    expect(r.api().selectionSummary).toEqual({
      total: 0,
      nodes: 0,
      blocks: 0,
      seats: 0,
      singleNode: null,
      singleBlock: null,
    });
  });

  it("counts nodes, blocks and seats apart", () => {
    const doc = gridDoc();
    doc.nodes.push(createLabel({ x: 0, y: -80, text: "A", kind: "row", refId: "row_0" }));
    const r = rig(doc);

    r.api().selectAll();
    r.api().select([r.blocks()[0].id], "add");

    const sum = r.api().selectionSummary;
    expect(sum.nodes).toBe(10);
    expect(sum.seats).toBe(9);
    expect(sum.blocks).toBe(1);
    expect(sum.total).toBe(11);
  });

  it("exposes the single node only when exactly one node is selected", () => {
    const r = rig(gridDoc());
    const seat = r.seats()[0];

    r.api().select([seat.id], "replace");
    expect(r.api().selectionSummary.singleNode?.id).toBe(seat.id);
    expect(r.api().selectionSummary.singleBlock).toBeNull();

    r.api().select([r.seats()[1].id], "add");
    expect(r.api().selectionSummary.singleNode).toBeNull();
  });

  it("withholds the single node when a block is selected too", () => {
    const r = rig(gridDoc());
    r.api().select([r.seats()[0].id, r.blocks()[0].id], "replace");
    expect(r.api().selectionSummary.singleNode).toBeNull();
    expect(r.api().selectionSummary.singleBlock).toBeNull();
  });

  it("exposes the single block on its own", () => {
    const r = rig(gridDoc());
    const block = r.blocks()[0];
    r.api().select([block.id], "replace");
    expect(r.api().selectionSummary.singleBlock?.id).toBe(block.id);
  });

  it("keeps up as things are deleted out from under the selection", () => {
    const r = rig(gridDoc());
    r.api().selectAll();
    expect(r.api().selectionSummary.nodes).toBe(9);

    r.api().deleteSelected();
    expect(r.api().selectionSummary.total).toBe(0);

    r.api().undo();
    expect(r.api().selectionSummary.nodes).toBe(9);
  });

  it("ignores ids that resolve to nothing", () => {
    const r = rig(gridDoc());
    r.api().select(["ghost", r.seats()[0].id], "replace");
    expect(r.api().selectionSummary.total).toBe(1);
  });

  it("survives an import", () => {
    const r = rig(gridDoc());
    const json = r.api().exportJSON();
    const fresh = rig(emptyDoc());
    fresh.api().importJSON(json);
    expect(fresh.api().selectionSummary.total).toBe(0);
    fresh.api().selectAll();
    expect(fresh.api().selectionSummary.seats).toBe(9);
  });
});

describe("stats", () => {
  it("counts the document, not the selection", () => {
    const r = rig(gridDoc());
    expect(r.api().stats).toEqual({ nodes: 9, seats: 9, blocks: 1 });
  });

  it("separates seats from other node types", () => {
    const doc = gridDoc();
    doc.nodes.push(createLabel({ x: 0, y: 0, text: "A", kind: "row", refId: "row_0" }));
    const r = rig(doc);
    expect(r.api().stats).toEqual({ nodes: 10, seats: 9, blocks: 1 });
  });

  it("updates on structural change and on undo", () => {
    const r = rig(gridDoc());
    r.api().selectAll();
    r.api().deleteSelected();
    expect(r.api().stats.nodes).toBe(0);

    r.api().undo();
    expect(r.api().stats).toEqual({ nodes: 9, seats: 9, blocks: 1 });
  });

  it("is right after a generation", () => {
    const r = rig(emptyDoc());
    r.api().generateGrid(3, 4, 20, 0, 0);
    // 12 seats plus one label per row and per column.
    expect(r.api().stats.seats).toBe(12);
    expect(r.api().stats.nodes).toBe(12 + 3 + 4);
  });
});

describe("summary cost", () => {
  it("does not scan the document — selecting one seat in a 10k venue is cheap", () => {
    const r = rig(stressDoc(10_000));
    const target = r.nodes()[5000].id;

    const started = performance.now();
    for (let i = 0; i < 200; i++) r.api().select([target], "replace");
    const perCall = (performance.now() - started) / 200;

    // A document scan would be ~10k operations a call. This is generous enough
    // not to be flaky on a loaded machine, but a regression to O(n) blows it.
    expect(perCall).toBeLessThan(1);
    expect(r.api().selectionSummary.singleNode?.id).toBe(target);
  });
});
