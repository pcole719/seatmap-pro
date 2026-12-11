import { describe, expect, it } from "vitest";
import type { SeatmapDocument } from "../editor/models";
import { isSeat } from "../editor/models";
import { createBlockFromBounds } from "../editor/models/factory";
import { emptyDoc, gridDoc } from "../test/factory";
import { buildAvailability } from "./availability";
import {
  BLOCK_PADDING,
  HALL_FIT_MARGIN,
  MAX_FIT_ZOOM,
  SEAT_PX_SEATS,
  blockAtPoint,
  blockNear,
  blockSummaries,
  clampToBounds,
  fitProjection,
  fitZoom,
  fitZoomWithin,
  levelForZoom,
  typicalSeatSize,
  zoomForLevel,
  type LevelContext,
} from "./levels";

const SEAT = 24;

/** A venue 2000 units across with 400-unit sections, on a 1200x800 screen. */
const hall: LevelContext = {
  seatSize: SEAT,
  venue: { x: -1000, y: -600, width: 2000, height: 1200 },
  block: { x: -200, y: -150, width: 400, height: 300 },
  viewportW: 1200,
  viewportH: 800,
};

describe("seat scale", () => {
  it("measures a typical seat from the document", () => {
    expect(typicalSeatSize(gridDoc(3, 3))).toBeGreaterThan(0);
  });

  it("takes the median, so one outsized seat does not move the thresholds", () => {
    const doc = gridDoc(3, 3);
    const seats = doc.nodes.filter(isSeat);
    const normal = typicalSeatSize(doc);
    seats[0].width = 400;
    seats[0].height = 400;
    expect(typicalSeatSize(doc)).toBe(normal);
  });

  it("falls back rather than dividing by zero on a seatless document", () => {
    expect(typicalSeatSize(emptyDoc())).toBeGreaterThan(0);
  });
});

describe("levels are defined by what fits on screen", () => {
  it("is the venue view at the zoom that fits the venue", () => {
    const fit = fitZoom(hall.venue, hall.viewportW, hall.viewportH)!;
    expect(levelForZoom(fit, hall)).toBe(1);
    expect(levelForZoom(fit / 4, hall)).toBe(1);
  });

  it("is the hall view at the zoom that fits a section", () => {
    const fit = fitZoomWithin(hall.block, hall.viewportW, hall.viewportH)!;
    expect(levelForZoom(fit, hall)).toBe(2);
  });

  it("is the seat view once closer than the section fits", () => {
    const fit = fitZoomWithin(hall.block, hall.viewportW, hall.viewportH)!;
    expect(levelForZoom(fit * 1.5, hall)).toBe(3);
  });

  it("fits a section with a margin of 5% of the viewport a side", () => {
    // A fraction of the viewport, not a pixel count: the same section framed
    // alike on a phone and on a desktop.
    const z = fitZoomWithin({ x: 0, y: 0, width: 400, height: 300 }, 1200, 800)!;
    expect(z).toBeCloseTo((800 * (1 - HALL_FIT_MARGIN * 2)) / 300, 10);
    // ...and the section then occupies 90% of the tighter axis.
    expect(300 * z).toBeCloseTo(800 * 0.9, 10);
  });

  it("asks for exactly the zoom that fits the section it was given", () => {
    // This is what makes selecting a hall land on the hall level rather than
    // near it: the pose and the boundary are the same number.
    expect(zoomForLevel(2, hall)).toBe(fitZoomWithin(hall.block, 1200, 800));
    expect(levelForZoom(zoomForLevel(2, hall), hall)).toBe(2);
  });

  it("lands on the level it was asked for, at any venue scale", () => {
    // A stadium's sections are huge in world units and a studio's are small;
    // the levels must not depend on which one you opened.
    for (const scale of [0.05, 1, 40]) {
      const ctx: LevelContext = {
        seatSize: SEAT * scale,
        venue: { x: 0, y: 0, width: 2000 * scale, height: 1200 * scale },
        block: { x: 0, y: 0, width: 400 * scale, height: 300 * scale },
        viewportW: 1200,
        viewportH: 800,
      };
      expect(levelForZoom(zoomForLevel(1, ctx), ctx)).toBe(1);
      expect(levelForZoom(zoomForLevel(2, ctx), ctx)).toBe(2);
      expect(levelForZoom(zoomForLevel(3, ctx), ctx)).toBe(3);
    }
  });

  it("gives the wider view the tie when a section fits at the same zoom as the venue", () => {
    // One section that is the whole venue: there is nothing for the hall level
    // to distinguish, and "you are looking at the whole house" is the truer
    // statement.
    const single: LevelContext = {
      ...hall,
      venue: { x: 0, y: 0, width: 400, height: 300 },
      block: { x: 0, y: 0, width: 400, height: 300 },
    };
    expect(levelForZoom(fitZoom(single.venue, 1200, 800)!, single)).toBe(1);
  });

  it("caps the fitting zoom the way the camera does, so the upper levels stay reachable", () => {
    // Without the cap a venue smaller than the screen would report a fitting
    // zoom the camera never adopts, and every level above the first would be
    // unreachable.
    const tiny = { x: 0, y: 0, width: 50, height: 50 };
    expect(fitZoom(tiny, 1200, 800)).toBe(MAX_FIT_ZOOM);
  });

  it("lets a small section fit closer than a whole venue ever would", () => {
    // A section's fit is capped at the camera's ceiling, not at the venue cap:
    // a tiny box legitimately fills the screen at a much closer zoom.
    const z = fitZoomWithin({ x: 0, y: 0, width: 20, height: 20 }, 1200, 800)!;
    expect(z).toBeGreaterThan(MAX_FIT_ZOOM);
  });

  it("falls back to seat size when the venue has no sections to fit", () => {
    const loose: LevelContext = { ...hall, block: null };
    expect(levelForZoom(SEAT_PX_SEATS / SEAT, loose)).toBe(3);
    expect(levelForZoom((SEAT_PX_SEATS - 1) / SEAT, loose)).toBe(2);
    expect(levelForZoom(zoomForLevel(2, loose), loose)).toBe(2);
    expect(levelForZoom(zoomForLevel(3, loose), loose)).toBe(3);
  });

  it("has no venue to fit in an empty document", () => {
    const empty: LevelContext = {
      seatSize: SEAT,
      venue: null,
      block: null,
      viewportW: 1200,
      viewportH: 800,
    };
    expect(fitZoom(null, 1200, 800)).toBeNull();
    expect(fitZoomWithin(null, 1200, 800)).toBeNull();
    expect(levelForZoom(0.01, empty)).toBe(2);
    expect(Number.isFinite(zoomForLevel(2, empty))).toBe(true);
  });

  it("survives a document with no seats to measure", () => {
    const size = typicalSeatSize(emptyDoc());
    expect(Number.isFinite(zoomForLevel(3, { ...hall, seatSize: size }))).toBe(true);
  });
});

describe("block summaries", () => {
  const twoBlocks = (): SeatmapDocument => {
    const doc = gridDoc(4, 4); // one block, 16 seats
    const half = doc.nodes.slice(0, 8).map((n) => n.id);
    doc.blocks[0].nodeIds = doc.nodes.slice(8).map((n) => n.id);
    doc.blocks[0].name = "Rear";
    doc.blocks.push(
      createBlockFromBounds("Front", { x: 0, y: -100, width: 200, height: 80 }, half),
    );
    return doc;
  };

  it("counts each block's seats in one pass", () => {
    const doc = twoBlocks();
    const availability = buildAvailability(doc, { ratio: 0 });
    const summaries = blockSummaries(doc, availability, new Set());

    expect(summaries.map((s) => s.block.name).sort()).toEqual(["Front", "Rear"]);
    expect(summaries.reduce((n, s) => n + s.seats, 0)).toBe(16);
  });

  it("reports what is left rather than what exists", () => {
    const doc = twoBlocks();
    const seats = doc.nodes.filter(isSeat);
    seats[0].status = "sold";
    const availability = buildAvailability(doc, { ratio: 0 });

    const front = blockSummaries(doc, availability, new Set()).find(
      (s) => s.block.name === "Front",
    );
    expect(front?.seats).toBe(8);
    expect(front?.available).toBe(7);
  });

  it("counts the buyer's own seats separately", () => {
    const doc = twoBlocks();
    const seats = doc.nodes.filter(isSeat);
    const availability = buildAvailability(doc, { ratio: 0 });
    const summaries = blockSummaries(doc, availability, new Set([seats[0].id, seats[1].id]));

    expect(summaries.find((s) => s.block.name === "Front")?.picked).toBe(2);
    expect(summaries.find((s) => s.block.name === "Rear")?.picked).toBe(0);
  });

  it("ignores a hidden block", () => {
    const doc = twoBlocks();
    doc.blocks[0].visible = false;
    expect(blockSummaries(doc, new Map(), new Set())).toHaveLength(1);
  });

  it("counts a seat claimed twice only once, under the first claim", () => {
    const doc = twoBlocks();
    // A malformed import; the capacity report resolves it the same way.
    doc.blocks[1].nodeIds = [...doc.blocks[1].nodeIds, ...doc.blocks[0].nodeIds];
    const summaries = blockSummaries(doc, new Map(), new Set());
    expect(summaries.reduce((n, s) => n + s.seats, 0)).toBe(16);
  });
});

describe("finding a block", () => {
  it("finds the block under a point", () => {
    const doc = gridDoc(3, 3);
    expect(blockAtPoint(doc.blocks, { x: 0, y: 0 })?.id).toBe(doc.blocks[0].id);
  });

  it("returns nothing when the point is outside every block", () => {
    expect(blockAtPoint(gridDoc(3, 3).blocks, { x: 9000, y: 9000 })).toBeNull();
  });

  it("falls back to the nearest block, so entering the seat level always lands somewhere", () => {
    const doc = gridDoc(3, 3);
    expect(blockNear(doc.blocks, { x: 9000, y: 9000 })?.id).toBe(doc.blocks[0].id);
  });

  it("has nothing to fall back to in an empty venue", () => {
    expect(blockNear(emptyDoc().blocks, { x: 0, y: 0 })).toBeNull();
  });
});

describe("holding the camera inside one block", () => {
  const bounds = { x: 0, y: 0, width: 1000, height: 1000 };

  it("leaves a camera that is already inside alone", () => {
    expect(clampToBounds(bounds, { x: 500, y: 500 }, 100, 100)).toEqual({ x: 500, y: 500 });
  });

  it("stops the view leaving the block", () => {
    const at = clampToBounds(bounds, { x: -5000, y: 5000 }, 100, 100);
    expect(at.x).toBe(-BLOCK_PADDING + 100);
    expect(at.y).toBe(1000 + BLOCK_PADDING - 100);
  });

  it("keeps a block that fits on screen, rather than snapping it to the centre", () => {
    // Viewport wider than the block. The rule is unchanged — block and viewport
    // overlap completely — but now it is the block that must stay inside the
    // viewport. Snapping to the centre would yank the view away from someone
    // who had only nudged it.
    const half = 5000;
    const at = clampToBounds(bounds, { x: 9999, y: 500 }, half, 100);
    expect(at.x).toBe(-BLOCK_PADDING + half);
    // Anything already showing the whole block is left alone.
    expect(clampToBounds(bounds, { x: 600, y: 500 }, half, 100).x).toBe(600);
  });
});

describe("mini-map projection", () => {
  it("centres the venue in the box", () => {
    const p = fitProjection({ x: -100, y: -50, width: 200, height: 100 }, 200, 100, 0);
    expect(p).not.toBeNull();
    // The venue's centre is the origin, so it lands at the box's centre.
    expect(p!.offsetX).toBe(100);
    expect(p!.offsetY).toBe(50);
  });

  it("scales to the tighter axis, so nothing is cropped", () => {
    const p = fitProjection({ x: 0, y: 0, width: 1000, height: 100 }, 200, 100, 0);
    expect(p!.scale).toBe(0.2);
  });

  it("has no projection for an empty or degenerate venue", () => {
    expect(fitProjection(null, 200, 100)).toBeNull();
    expect(fitProjection({ x: 0, y: 0, width: 0, height: 0 }, 200, 100)).toBeNull();
  });
});
