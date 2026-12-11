import { describe, expect, it } from "vitest";
import type { Rect } from "../models";
import type { SeatNode } from "../models";
import { createBlockFromBounds, createSeat } from "../models/factory";
import { DEFAULT_NUMBERING } from "../rows/numbering";
import { columnLabels, rowLabels } from "./labels";
import { deserialize, serialize } from "../../persistence/json";
import { gridDoc } from "../../test/factory";
import {
  DEFAULT_BLOCK_LAYOUT,
  TITLE_POSITIONS,
  frameBox,
  hasTitle,
  hitTitle,
  resolveBlockLayout,
  titleAnchor,
  titleBox,
  type BlockLayoutOverride,
} from "./layout";

const box: Rect = { x: -100, y: -50, width: 200, height: 100 };

describe("resolving a block's layout", () => {
  it("falls back to the built-in default", () => {
    expect(resolveBlockLayout({})).toEqual(DEFAULT_BLOCK_LAYOUT);
  });

  it("prefers the document's default over the built-in one", () => {
    const doc: BlockLayoutOverride = { title: { visible: false, position: "bottom-center" } };
    const resolved = resolveBlockLayout({}, doc);
    expect(resolved.title.position).toBe("bottom-center");
    expect(resolved.title.visible).toBe(false);
    // Resolution always returns a *complete* layout: the renderer must never
    // have to ask whether a field was set.
    expect(resolved.title.fontSize).toBe(DEFAULT_BLOCK_LAYOUT.title.fontSize);
    expect(resolved.outline).toEqual(DEFAULT_BLOCK_LAYOUT.outline);
  });

  it("prefers the block's own value over the document's", () => {
    const doc: BlockLayoutOverride = { title: { visible: false, position: "bottom-center" } };
    const own: BlockLayoutOverride = { title: { visible: true, position: "top-right" } };
    expect(resolveBlockLayout({ layout: own }, doc).title.position).toBe("top-right");
  });

  it("merges rather than replaces, so a partial override keeps the rest", () => {
    const doc: BlockLayoutOverride = { title: { visible: true, position: "middle-center" } };
    const partial: BlockLayoutOverride = { title: { visible: false } };
    const resolved = resolveBlockLayout({ layout: partial }, doc);
    expect(resolved.title.visible).toBe(false);
    expect(resolved.title.position).toBe("middle-center");
  });
});

describe("whether there is a title at all", () => {
  it("has none when the name is empty", () => {
    // The point of the ticket: an empty name is "no title", not an empty
    // string drawn into space that was still reserved for it.
    expect(hasTitle("", DEFAULT_BLOCK_LAYOUT)).toBe(false);
    expect(hasTitle("   ", DEFAULT_BLOCK_LAYOUT)).toBe(false);
  });

  it("has none when the layout hides it", () => {
    expect(
      hasTitle("Stalls", {
        ...DEFAULT_BLOCK_LAYOUT,
        title: { ...DEFAULT_BLOCK_LAYOUT.title, visible: false },
      }),
    ).toBe(false);
  });

  it("has one when it is named and shown", () => {
    expect(hasTitle("Stalls", DEFAULT_BLOCK_LAYOUT)).toBe(true);
  });
});

describe("where the title sits", () => {
  it("puts top-left exactly where the renderer used to hard-code it", () => {
    const a = titleAnchor(box, "top-left", 5);
    expect(a.x).toBe(box.x + 5);
    expect(a.y).toBe(box.y - 5);
    expect(a.align).toBe("left");
    expect(a.baseline).toBe("bottom");
  });

  it("puts top and bottom outside the block and middle inside it", () => {
    expect(titleAnchor(box, "top-center", 5).y).toBeLessThan(box.y);
    expect(titleAnchor(box, "bottom-center", 5).y).toBeGreaterThan(box.y + box.height);
    const middle = titleAnchor(box, "middle-center", 5);
    expect(middle.y).toBe(box.y + box.height / 2);
    expect(middle.baseline).toBe("middle");
  });

  it("aligns the text away from the edge it is anchored to", () => {
    expect(titleAnchor(box, "middle-right", 5).align).toBe("right");
    expect(titleAnchor(box, "middle-right", 5).x).toBe(box.x + box.width - 5);
  });

  it("keeps every anchor inside the block's horizontal span", () => {
    for (const position of TITLE_POSITIONS) {
      const a = titleAnchor(box, position, 5);
      expect(a.x).toBeGreaterThanOrEqual(box.x);
      expect(a.x).toBeLessThanOrEqual(box.x + box.width);
    }
  });
});

describe("hit testing the title", () => {
  const block = createBlockFromBounds("Stalls", { x: 0, y: 0, width: 200, height: 100 }, []);

  it("hits the title's own box", () => {
    const target = titleBox(box, "Stalls", "top-left");
    const centre = { x: target.x + target.width / 2, y: target.y + target.height / 2 };
    expect(hitTitle(block, DEFAULT_BLOCK_LAYOUT, centre)).toBe(true);
  });

  it("misses the middle of a block whose title is up in the corner", () => {
    expect(hitTitle(block, DEFAULT_BLOCK_LAYOUT, { x: 0, y: 0 })).toBe(false);
  });

  it("accepts anywhere on a block that has no title", () => {
    // Otherwise a nameless block could never be given a name from the canvas.
    const blank = { ...block, name: "" };
    expect(hitTitle(blank, DEFAULT_BLOCK_LAYOUT, { x: 0, y: 0 })).toBe(true);
    expect(hitTitle(blank, DEFAULT_BLOCK_LAYOUT, { x: 9999, y: 0 })).toBe(false);
  });

  it("gives a wider target than the text is tall, so a near miss still opens it", () => {
    const target = titleBox(box, "A", "top-left", 13);
    expect(target.width).toBeGreaterThanOrEqual(13);
  });
});

describe("the layout survives a round trip", () => {
  it("carries a block's own layout through export and import", () => {
    const doc = gridDoc(2, 2);
    doc.blocks[0].layout = {
      title: { visible: false, position: "bottom-right", fontSize: 20, offset: 4 },
      padding: { top: 8, right: 8, bottom: 8, left: 8 },
    };
    const back = deserialize(serialize(doc));
    expect(back.blocks[0].layout?.title?.position).toBe("bottom-right");
    expect(back.blocks[0].layout?.title?.fontSize).toBe(20);
    expect(back.blocks[0].layout?.padding?.left).toBe(8);
  });

  it("leaves a block that never overrode anything inheriting", () => {
    // Filling the defaults in on import would freeze the block against later
    // changes to the document default.
    const doc = gridDoc(2, 2);
    expect(deserialize(serialize(doc)).blocks[0].layout).toBeUndefined();
  });

  it("keeps an empty name empty rather than defaulting it", () => {
    const doc = gridDoc(2, 2);
    doc.blocks[0].name = "";
    expect(deserialize(serialize(doc)).blocks[0].name).toBe("");
  });

  it("repairs a nonsense title position rather than trusting it", () => {
    const doc = gridDoc(2, 2);
    const raw = JSON.parse(serialize(doc)) as {
      blocks: { layout?: unknown }[];
    };
    raw.blocks[0].layout = { title: { visible: true, position: "sideways" } };
    const back = deserialize(JSON.stringify(raw));
    expect(back.blocks[0].layout?.title?.position).toBe(DEFAULT_BLOCK_LAYOUT.title.position);
  });
});

describe("the frame is the seating box grown by padding", () => {
  const block = createBlockFromBounds("Stalls", { x: 0, y: 0, width: 200, height: 100 }, []);

  it("is the block itself when there is no padding", () => {
    expect(frameBox(block, DEFAULT_BLOCK_LAYOUT)).toEqual({
      x: -100,
      y: -50,
      width: 200,
      height: 100,
    });
  });

  it("grows per side", () => {
    const layout = resolveBlockLayout({
      layout: { padding: { top: 5, right: 10, bottom: 15, left: 20 } },
    });
    expect(frameBox(block, layout)).toEqual({ x: -120, y: -55, width: 230, height: 120 });
  });

  it("moves the title with it, and never a seat", () => {
    // Padding is layout, not geometry: it changes where the frame and labels
    // sit relative to the seats, and stays out of the spatial index entirely.
    const padded = resolveBlockLayout({
      layout: { padding: { left: 30, top: 0, right: 0, bottom: 0 } },
    });
    const plain = titleAnchor(frameBox(block, DEFAULT_BLOCK_LAYOUT), "top-left", 5);
    const moved = titleAnchor(frameBox(block, padded), "top-left", 5);
    expect(moved.x).toBe(plain.x - 30);
  });
});

describe("block edge labels", () => {
  const seatsIn = (rows: number, cols: number): SeatNode[] => {
    const out: SeatNode[] = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        out.push(
          createSeat({
            x: c * 30,
            y: r * 30,
            rowId: `row_${r}`,
            columnId: `col_${c}`,
            row: String(r),
            column: String(c),
          }),
        );
      }
    }
    return out;
  };
  const block = createBlockFromBounds("B", { x: 45, y: 30, width: 120, height: 90 }, []);

  it("draws none until asked for", () => {
    expect(rowLabels(block, seatsIn(3, 4), DEFAULT_BLOCK_LAYOUT)).toEqual([]);
    expect(columnLabels(block, seatsIn(3, 4), DEFAULT_BLOCK_LAYOUT)).toEqual([]);
  });

  it("gives one label per row, ordered down the map", () => {
    const layout = resolveBlockLayout({
      layout: { rowLabels: { visible: true, side: "left" } },
    });
    const labels = rowLabels(block, seatsIn(3, 4), layout);
    expect(labels).toHaveLength(3);
    expect(labels[0].y).toBeLessThan(labels[2].y);
  });

  it("puts one on each side when asked for both", () => {
    const layout = resolveBlockLayout({
      layout: { rowLabels: { visible: true, side: "both" } },
    });
    expect(rowLabels(block, seatsIn(3, 4), layout)).toHaveLength(6);
  });

  it("formats through the numbering engine rather than reading the seats", () => {
    // The layout's format is the venue's house rule for how rows are named;
    // reading the seats' own strings would ignore whatever was configured.
    const layout = resolveBlockLayout({
      layout: {
        rowLabels: { visible: true, side: "left", format: { ...DEFAULT_NUMBERING, mode: "alpha" } },
      },
    });
    expect(rowLabels(block, seatsIn(3, 4), layout).map((l) => l.text)).toEqual(["A", "B", "C"]);
  });

  it("sits outside the padded frame, not the seating box", () => {
    const layout = resolveBlockLayout({
      layout: {
        rowLabels: { visible: true, side: "left" },
        padding: { left: 40, top: 0, right: 0, bottom: 0 },
      },
    });
    const [first] = rowLabels(block, seatsIn(2, 2), layout);
    expect(first.x).toBeLessThan(block.x - block.width / 2 - 40);
  });

  it("has nothing to label in an empty block", () => {
    const layout = resolveBlockLayout({ layout: { rowLabels: { visible: true } } });
    expect(rowLabels(block, [], layout)).toEqual([]);
  });
});
