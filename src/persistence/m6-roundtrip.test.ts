import { describe, expect, it } from "vitest";
import { gridDoc } from "../test/factory";
import { isSeat, type SeatmapDocument } from "../editor/models";
import { DOC_VERSION } from "../editor/models/factory";
import { createCategory } from "../editor/models/categories";
import { deserialize, serialize } from "./json";
import { decodeCompact, encodeCompact } from "./compact";
import { toSvg } from "./exporters";

/**
 * The whole milestone's persistence, in one place.
 *
 * Each M6 ticket carried its own round-trip test for the field it added; this
 * is the one that puts them all in one document and pushes it through every
 * layer at once, which is where a field that only *nearly* survives shows up.
 */
function fullyFeatured(): SeatmapDocument {
  const doc = gridDoc(3, 4);
  const premium = createCategory("Premium", 0, 85);
  const standard = createCategory("Standard", 1, 30);
  doc.categories = [premium, standard];

  doc.floors = [
    { id: "f1", name: "Stalls", level: 0 },
    { id: "f2", name: "Balcony", level: 1 },
  ];
  doc.sections = [
    {
      id: "s1",
      name: "Front",
      floorId: "f1",
      blockIds: [doc.blocks[0].id],
      seatTheme: { fill: "#101010" },
      priceId: standard.id,
    },
  ];

  doc.blockLayout = { title: { visible: true, position: "top-center" } };
  doc.seatTheme = { textColor: "#ffffff" };

  const block = doc.blocks[0];
  block.name = "Stalls A";
  block.layout = {
    padding: { top: 6, right: 6, bottom: 6, left: 6 },
    title: { visible: true, position: "bottom-center", fontSize: 18, offset: 3 },
    rowLabels: { visible: true, side: "both", fontSize: 11 },
    columnLabels: { visible: true, side: "top", fontSize: 11 },
    outline: { visible: true, width: 2.5, dashed: true },
  };
  block.seatTheme = { fill: "#224466", border: "#88aacc", borderWidth: 1.5 };
  block.priceId = premium.id;
  block.generation = {
    rows: 3,
    seatsPerRow: 4,
    x: 0,
    y: 0,
    seatSpacing: 26,
    rowSpacing: 30,
    sagitta: 40,
    stagger: true,
    faceCentre: true,
    shape: "fan",
    flipH: true,
    name: "Stalls A",
  };

  const seats = doc.nodes.filter(isSeat);
  seats[0].metadata.priceOverride = 0;
  seats[1].metadata.theme = { fill: "#ff0000" };
  return doc;
}

/** Everything M6 added, asserted on whatever document is handed in. */
function expectEverything(doc: SeatmapDocument): void {
  expect(doc.floors).toHaveLength(2);
  expect(doc.sections![0].floorId).toBe("f1");
  expect(doc.sections![0].priceId).toBeDefined();
  expect(doc.sections![0].seatTheme?.fill).toBe("#101010");

  expect(doc.blockLayout?.title?.position).toBe("top-center");
  expect(doc.seatTheme?.textColor).toBe("#ffffff");

  const block = doc.blocks[0];
  expect(block.name).toBe("Stalls A");
  expect(block.layout?.padding?.left).toBe(6);
  expect(block.layout?.title?.fontSize).toBe(18);
  expect(block.layout?.rowLabels?.side).toBe("both");
  expect(block.layout?.outline?.dashed).toBe(true);
  expect(block.seatTheme?.borderWidth).toBe(1.5);
  expect(block.priceId).toBeDefined();
  expect(block.generation?.shape).toBe("fan");
  expect(block.generation?.flipH).toBe(true);

  const seats = doc.nodes.filter(isSeat);
  // Zero, not absent. The distinction has to hold at every layer.
  expect(seats[0].metadata.priceOverride).toBe(0);
  expect(seats[1].metadata.theme?.fill).toBe("#ff0000");
}

describe("every M6 field survives the interchange contract", () => {
  it("round-trips through export and import", () => {
    expectEverything(deserialize(serialize(fullyFeatured())));
  });

  it("round-trips twice without drifting", () => {
    // `updatedAt` is stamped on every import by design, so it is the one field
    // that legitimately differs between two passes; everything else must not.
    const once = deserialize(serialize(fullyFeatured()));
    const twice = deserialize(serialize(once));
    expect({ ...twice, metadata: { ...twice.metadata, updatedAt: "" } }).toEqual({
      ...once,
      metadata: { ...once.metadata, updatedAt: "" },
    });
  });
});

describe("every M6 field survives the compact codec", () => {
  it("round-trips through encode and decode", () => {
    // The compact form is storage, never a contract — but a field it silently
    // drops is a field lost on the next autosave, which is worse than one that
    // never persisted at all.
    expectEverything(decodeCompact(encodeCompact(fullyFeatured())));
  });

  it("agrees with the verbose form on the whole document", () => {
    const doc = deserialize(serialize(fullyFeatured()));
    const through = decodeCompact(encodeCompact(doc));
    expect(through.blocks).toEqual(doc.blocks);
    expect(through.floors).toEqual(doc.floors);
    expect(through.sections).toEqual(doc.sections);
  });
});

describe("a pre-M6 document still loads", () => {
  it("upgrades a 1.0 file without changing anything about it", () => {
    // The migration is purely additive — every new field means "inherit" or
    // "none" when absent — so a 1.0 document is already a valid 1.1 one.
    const old = JSON.parse(serialize(gridDoc(2, 2))) as Record<string, unknown>;
    old.version = "1.0";
    delete old.floors;
    delete old.sections;

    const back = deserialize(JSON.stringify(old));
    expect(back.version).toBe(DOC_VERSION);
    expect(back.floors).toBeUndefined();
    expect(back.blocks[0].layout).toBeUndefined();
    expect(back.blocks[0].seatTheme).toBeUndefined();
    expect(back.nodes).toHaveLength(4);
  });

  it("renders identically, because absent means inherit everywhere", () => {
    const plain = gridDoc(2, 2);
    const old = JSON.parse(serialize(plain)) as Record<string, unknown>;
    old.version = "1.0";
    expect(toSvg(deserialize(JSON.stringify(old)))).toBe(toSvg(deserialize(serialize(plain))));
  });
});

describe("the SVG shows what the screen showed", () => {
  it("uses the block's seat theme", () => {
    const doc = fullyFeatured();
    expect(toSvg(doc)).toContain("#224466");
  });

  it("places the title where the layout says", () => {
    const doc = fullyFeatured();
    // bottom-center: centred, and hanging below the frame.
    expect(toSvg(doc)).toContain('text-anchor="middle"');
    expect(toSvg(doc)).toContain("Stalls A");
  });

  it("draws no title for a block with an empty name", () => {
    const doc = fullyFeatured();
    doc.blocks[0].name = "";
    expect(toSvg(doc)).not.toContain("Stalls A");
  });

  it("honours a hidden outline", () => {
    const doc = fullyFeatured();
    doc.blocks[0].layout = { outline: { visible: false, width: 1, dashed: false } };
    expect(toSvg(doc)).not.toContain('stroke-dasharray="6 4"');
  });
});
