import { describe, expect, it } from "vitest";
import { capacityCsv, capacityOf } from "./capacity";
import { createCategory } from "./categories";
import { emptyDoc, gridDoc } from "../../test/factory";
import { createBlockFromBounds, createSeat } from "./factory";
import { isSeat } from "./index";
import type { SeatmapDocument } from "./index";

const seats = (doc: SeatmapDocument) => doc.nodes.filter(isSeat);

describe("capacityOf", () => {
  it("counts an empty document as nothing", () => {
    expect(capacityOf(emptyDoc())).toMatchObject({ total: 0, sellable: 0 });
  });

  it("counts every seat", () => {
    expect(capacityOf(gridDoc()).total).toBe(9);
  });

  it("breaks seats down by status", () => {
    const doc = gridDoc();
    seats(doc)[0].status = "sold";
    seats(doc)[1].status = "locked";
    seats(doc)[2].status = "disabled";

    expect(capacityOf(doc).status).toEqual({
      available: 6,
      locked: 1,
      sold: 1,
      disabled: 1,
    });
  });

  it("treats held and killed seats as not sellable, though they exist", () => {
    const doc = gridDoc();
    seats(doc)[0].metadata.held = true;
    seats(doc)[1].metadata.killed = true;

    const report = capacityOf(doc);
    expect(report.total).toBe(9);
    expect(report.sellable).toBe(7);
    expect(report.held).toBe(1);
    expect(report.killed).toBe(1);
  });

  it("excludes a non-available seat from sellable", () => {
    const doc = gridDoc();
    seats(doc)[0].status = "sold";
    expect(capacityOf(doc).sellable).toBe(8);
  });

  it("counts accessible and obstructed seats", () => {
    const doc = gridDoc();
    seats(doc)[0].metadata.accessible = true;
    seats(doc)[1].metadata.obstructed = true;
    seats(doc)[2].metadata.obstructed = true;

    expect(capacityOf(doc)).toMatchObject({ accessible: 1, obstructed: 2 });
  });

  it("groups by block", () => {
    const report = capacityOf(gridDoc());
    expect(report.byBlock).toHaveLength(1);
    expect(report.byBlock[0]).toMatchObject({ seats: 9 });
    expect(report.byBlock[0].block?.name).toBe("Block 1");
  });

  it("reports seats belonging to no block separately", () => {
    const doc = gridDoc();
    doc.nodes.push(createSeat({ x: 900, y: 900 }));

    const report = capacityOf(doc);
    const loose = report.byBlock.find((b) => b.block === null);
    expect(loose).toMatchObject({ seats: 1 });
  });

  it("omits the loose row when every seat has a block", () => {
    expect(capacityOf(gridDoc()).byBlock.every((b) => b.block !== null)).toBe(true);
  });

  it("keeps an empty block in the report", () => {
    const doc = gridDoc();
    doc.blocks.push(createBlockFromBounds("Empty", { x: 0, y: 0, width: 10, height: 10 }, []));
    expect(capacityOf(doc).byBlock.find((b) => b.block?.name === "Empty")?.seats).toBe(0);
  });

  it("attributes a seat claimed by two blocks to the first only", () => {
    const doc = gridDoc();
    const shared = doc.nodes[0].id;
    doc.blocks.push(createBlockFromBounds("Second", { x: 0, y: 0, width: 5, height: 5 }, [shared]));

    const report = capacityOf(doc);
    expect(report.byBlock.reduce((sum, b) => sum + b.seats, 0)).toBe(9);
  });

  it("includes the category tally", () => {
    const doc = gridDoc();
    const premium = createCategory("Premium", 0, 30);
    doc.categories = [premium];
    seats(doc)[0].metadata.categoryId = premium.id;

    const report = capacityOf(doc);
    expect(report.byCategory[0]).toMatchObject({ seats: 1, revenue: 30 });
  });
});

describe("capacityCsv", () => {
  it("has a header and a total row", () => {
    const lines = capacityCsv(gridDoc()).split("\n");
    expect(lines[0]).toContain("Grouping");
    expect(lines[lines.length - 1]).toContain("Total");
  });

  it("lists each block", () => {
    expect(capacityCsv(gridDoc())).toContain('"Block 1"');
  });

  it("quotes a name containing a comma, so it stays one column", () => {
    const doc = gridDoc();
    doc.blocks[0].name = "Stalls, left";
    const row = capacityCsv(doc)
      .split("\n")
      .find((l) => l.includes("Stalls"))!;
    expect(row).toContain('"Stalls, left"');
    expect(row.split('","')).toHaveLength(7);
  });

  it("escapes an embedded quote", () => {
    const doc = gridDoc();
    doc.blocks[0].name = 'The "Gods"';
    expect(capacityCsv(doc)).toContain('"The ""Gods"""');
  });
});
