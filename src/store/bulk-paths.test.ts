import { describe, expect, it } from "vitest";
import { gridDoc, rig, stressDoc } from "../test/factory";
import { isSeat, type SeatmapDocument } from "../editor/models";
import { createDocument, createSeat } from "../editor/models/factory";

/** Average milliseconds per call, with a warmup pass so the JIT is not measured. */
function perCall(runs: number, fn: (i: number) => void): number {
  for (let i = 0; i < 5; i++) fn(i);
  const started = performance.now();
  for (let i = 0; i < runs; i++) fn(i);
  return (performance.now() - started) / runs;
}

/**
 * A document of a fixed size holding one large row and one tiny one.
 * Renaming either touches the same document; only the row size differs.
 */
function unevenRows(total: number, bigRow: number): SeatmapDocument {
  const doc = createDocument("Uneven");
  for (let i = 0; i < total; i++) {
    const big = i < bigRow;
    doc.nodes.push(
      createSeat({
        x: (i % 100) * 20,
        y: Math.floor(i / 100) * 20,
        rowId: big ? "row_big" : i < bigRow + 5 ? "row_small" : `row_${i}`,
        columnId: `col_${i % 100}`,
      }),
    );
  }
  return doc;
}

describe("rename cost tracks the row, not the document", () => {
  /**
   * The discriminator, independent of how fast the machine is: with the old
   * `find`-in-a-loop, renaming a 500-seat row cost 100x renaming a 5-seat one
   * in the same document. Through `idMaps()` both are dominated by the two
   * fixed passes over the document, so the ratio collapses to roughly 1.
   */
  it("costs about the same for a 500-seat row as for a 5-seat row", () => {
    const r = rig(unevenRows(10_000, 500));
    expect(r.seats().filter((s) => s.rowId === "row_big")).toHaveLength(500);
    expect(r.seats().filter((s) => s.rowId === "row_small")).toHaveLength(5);

    const small = perCall(20, (i) => r.api().renameRow("row_small", `S${i}`));
    const big = perCall(20, (i) => r.api().renameRow("row_big", `B${i}`));

    expect(big).toBeLessThan(small * 3);
  });

  it("stays inside a frame budget at 10,000 nodes", () => {
    const r = rig(stressDoc(10_000));
    expect(r.seats().filter((s) => s.rowId === "row_5")).toHaveLength(100);

    const ms = perCall(20, (i) => r.api().renameRow("row_5", `R${i}`));

    // Was ~5.6 ms before T2.5, almost all of it `afterChange` rebuilding the
    // spatial index, id maps and doc stats over all 10,000 nodes. A rename
    // touches no geometry and no membership, so it now skips all of that and
    // measures ~0.33 ms. This bound leaves room for a loaded machine.
    expect(ms).toBeLessThan(3);
  });

  it("renames a column on the same terms", () => {
    const r = rig(stressDoc(10_000));
    const ms = perCall(20, (i) => r.api().renameColumn("col_5", `C${i}`));
    expect(ms).toBeLessThan(3);
  });

  it("undoes a large rename without scanning per seat", () => {
    const r = rig(stressDoc(10_000));
    const ms = perCall(20, (i) => {
      r.api().renameRow("row_5", `R${i}`);
      r.api().undo();
    });
    expect(ms).toBeLessThan(6);
  });

  it("reorders a large selection without scanning per node", () => {
    const r = rig(stressDoc(10_000));
    r.api().selectAll();
    const ms = perCall(10, (i) => r.api().reorderSelection(i % 2 ? "front" : "back"));
    expect(ms).toBeLessThan(60);
  });
});

describe("behaviour is unchanged by the map-backed lookups", () => {
  it("renames every seat in the row and recomposes labels", () => {
    const r = rig(gridDoc());
    r.api().renameRow("row_0", "AA");

    const row = r.seats().filter((s) => s.rowId === "row_0");
    expect(row.map((s) => s.row)).toEqual(["AA", "AA", "AA"]);
    expect(row.map((s) => s.label)).toEqual(["AA1", "AA2", "AA3"]);
  });

  it("round-trips a row rename through undo and redo", () => {
    const r = rig(gridDoc());
    const before = r.seats().map((s) => ({ row: s.row, label: s.label }));

    r.api().renameRow("row_1", "ZZ");
    r.api().undo();
    expect(r.seats().map((s) => ({ row: s.row, label: s.label }))).toEqual(before);

    r.api().redo();
    expect(r.seats().filter((s) => s.rowId === "row_1")[0].row).toBe("ZZ");
  });

  it("renames a column and recomposes labels from the row side", () => {
    const r = rig(gridDoc());
    r.api().renameColumn("col_2", "99");

    const col = r.seats().filter((s) => s.columnId === "col_2");
    expect(col.map((s) => s.column)).toEqual(["99", "99", "99"]);
    expect(col.map((s) => s.label)).toEqual(["A99", "B99", "C99"]);
  });

  it("leaves other rows and columns alone", () => {
    const r = rig(gridDoc());
    r.api().renameRow("row_0", "AA");
    expect(r.seats().filter((s) => s.rowId === "row_1")[0].row).toBe("B");
    expect(r.seats().filter((s) => s.columnId === "col_0")[0].column).toBe("1");
  });

  it("keeps reorder undo exact", () => {
    const r = rig(gridDoc());
    const before = r.nodes().map((n) => ({ id: n.id, z: n.zIndex }));

    r.api().selectAll();
    r.api().reorderSelection("front");
    r.api().undo();

    expect(r.nodes().map((n) => ({ id: n.id, z: n.zIndex }))).toEqual(before);
  });

  it("still resolves a single seat by id after a structural change", () => {
    // The maps are rebuilt on structural change; a lookup taken afterwards must
    // see the new document, not a stale map.
    const r = rig(gridDoc());
    r.api().addSeatAt(400, 400);
    const added = r.selection()[0];

    r.api().patchSeat(added, { label: "NEW" });
    const node = r.node(added)!;
    expect(isSeat(node) && node.label).toBe("NEW");
  });

  it("resolves blocks by id after the block list is reordered", () => {
    const r = rig(gridDoc());
    const block = r.blocks()[0];

    r.api().select([block.id], "replace");
    r.api().reorderSelection("back");
    r.api().renameBlock(block.id, "Renamed");

    expect(r.block(block.id)!.name).toBe("Renamed");
  });
});
