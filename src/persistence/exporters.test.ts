import { describe, expect, it } from "vitest";
import { toCsv, toSvg } from "./exporters";
import { emptyDoc, gridDoc } from "../test/factory";
import { createCategory } from "../editor/models/categories";
import { createFurniture, createZone, createLabel } from "../editor/models/factory";
import { isSeat } from "../editor/models";

describe("toSvg", () => {
  it("produces a standalone SVG document", () => {
    const svg = toSvg(gridDoc());
    expect(svg.startsWith("<svg")).toBe(true);
    expect(svg).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(svg.trimEnd().endsWith("</svg>")).toBe(true);
  });

  it("carries the venue name as the title", () => {
    const doc = gridDoc();
    doc.name = "Royal Albert Hall";
    expect(toSvg(doc)).toContain("<title>Royal Albert Hall</title>");
  });

  it("escapes a name that would otherwise break the markup", () => {
    const doc = emptyDoc();
    doc.name = 'Fish & <Chips> "Arena"';
    const svg = toSvg(doc);
    expect(svg).toContain("Fish &amp; &lt;Chips&gt; &quot;Arena&quot;");
    expect(svg).not.toContain("<Chips>");
  });

  it("draws one shape per seat", () => {
    const svg = toSvg(gridDoc());
    expect(svg.match(/<ellipse/g) ?? []).toHaveLength(9);
  });

  it("colours a seat by its category", () => {
    const doc = gridDoc();
    const premium = createCategory("Premium", 0);
    doc.categories = [premium];
    const seat = doc.nodes.find(isSeat)!;
    seat.metadata.categoryId = premium.id;
    expect(toSvg(doc)).toContain(premium.color);
  });

  it("omits hidden nodes", () => {
    const doc = gridDoc();
    for (const n of doc.nodes) n.visible = false;
    expect(toSvg(doc).match(/<ellipse/g) ?? []).toHaveLength(0);
  });

  it("includes zones and furniture", () => {
    const doc = emptyDoc();
    doc.nodes.push(createZone({ x: 0, y: 0, name: "Lawn", capacity: 300 }));
    doc.nodes.push(createFurniture("stage", 0, -200));
    const svg = toSvg(doc);
    expect(svg).toContain("Lawn");
    expect(svg).toContain("300");
    expect(svg).toContain("Stage");
  });

  it("includes labels", () => {
    const doc = emptyDoc();
    doc.nodes.push(createLabel({ x: 0, y: 0, text: "Row A", kind: "row", refId: "r" }));
    expect(toSvg(doc)).toContain("Row A");
  });

  it("omits seat numbers unless asked", () => {
    // A plain grid has no label or text nodes, so the only <text> without
    // `labels` is the block's own title (T6.10) — seat numbers are illegible at
    // small seat sizes anyway.
    const doc = gridDoc();
    expect(toSvg(doc).match(/<text/g) ?? []).toHaveLength(1);
    expect(toSvg(doc, { labels: true }).match(/<text/g) ?? []).toHaveLength(10);
  });

  it("names its blocks, so the exported map is the map on screen", () => {
    const doc = gridDoc();
    doc.blocks[0].name = "Upper Circle";
    expect(toSvg(doc)).toContain("Upper Circle");
  });

  it("can drop the background for print", () => {
    expect(toSvg(gridDoc(), { background: false })).not.toContain("#0e1116");
  });

  it("survives an empty document", () => {
    expect(toSvg(emptyDoc())).toContain("<svg");
  });
});

describe("toCsv", () => {
  it("has a header and one row per seat", () => {
    const lines = toCsv(gridDoc()).split("\n");
    expect(lines[0]).toContain("id");
    expect(lines).toHaveLength(10);
  });

  it("names the owning block", () => {
    expect(toCsv(gridDoc())).toContain('"Block 1"');
  });

  it("carries row, seat and label", () => {
    const row = toCsv(gridDoc()).split("\n")[1];
    expect(row).toContain('"A"');
    expect(row).toContain('"A1"');
  });

  it("carries the category and its price", () => {
    const doc = gridDoc();
    const premium = createCategory("Premium", 0, 55);
    doc.categories = [premium];
    doc.nodes.filter(isSeat)[0].metadata.categoryId = premium.id;
    expect(toCsv(doc).split("\n")[1]).toContain('"Premium","55"');
  });

  it("marks the seat flags", () => {
    const doc = gridDoc();
    const seat = doc.nodes.filter(isSeat)[0];
    seat.metadata.accessible = true;
    seat.metadata.held = true;
    // Columns shifted by one when `priceSource` landed after `price` (T6.7),
    // so this reads them by name rather than by a number that drifts.
    const header = toCsv(doc).split("\n")[0].split(",");
    const row = toCsv(doc).split("\n")[1].split(",");
    expect(row[header.indexOf('"accessible"')]).toBe('"yes"');
    expect(row[header.indexOf('"held"')]).toBe('"yes"');
  });

  it("escapes an embedded quote in a block name", () => {
    const doc = gridDoc();
    doc.blocks[0].name = 'The "Gods"';
    expect(toCsv(doc)).toContain('"The ""Gods"""');
  });

  it("omits non-seat nodes", () => {
    const doc = gridDoc();
    doc.nodes.push(createZone({ x: 400, y: 400 }));
    expect(toCsv(doc).split("\n")).toHaveLength(10);
  });

  it("returns just a header for an empty document", () => {
    expect(toCsv(emptyDoc()).split("\n")).toHaveLength(1);
  });
});
