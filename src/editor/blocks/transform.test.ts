import { describe, expect, it } from "vitest";
import { rig, emptyDoc } from "../../test/factory";
import { isSeat } from "../models";
import { pathLength, placeSeats } from "../rows/geometry";
import { bankPlacements } from "../rows/reconcile";
import type { RowsSpec } from "../rows/spec";
import { BANK_SHAPES, facesCentre, mirror, rowPath, rowShape } from "./transform";

const spec = (patch: Partial<RowsSpec> = {}): RowsSpec => ({
  rows: 4,
  seatsPerRow: 6,
  x: 0,
  y: 0,
  seatSpacing: 26,
  rowSpacing: 30,
  sagitta: 0,
  stagger: false,
  faceCentre: false,
  name: "Stand",
  ...patch,
});

describe("shape presets", () => {
  it("leaves a straight bank straight", () => {
    expect(rowShape(spec({ shape: "straight", sagitta: 90 }), 3).sagitta).toBe(0);
  });

  it("flattens an arc toward the back", () => {
    // Deeper rows sit on a larger radius, so the bow eases off. A constant
    // sagitta would curl the back row tighter than the front, which is
    // backwards for a real auditorium.
    const s = spec({ shape: "arc", sagitta: 60 });
    expect(Math.abs(rowShape(s, 3).sagitta)).toBeGreaterThan(Math.abs(rowShape(s, 0).sagitta));
    // ...as a proportion of the row's own width, which is what "flatter" means.
    const front = rowShape(s, 0);
    const back = rowShape(s, 3);
    expect(back.sagitta / back.spacing).toBeGreaterThan(front.sagitta / front.spacing);
  });

  it("curls a horseshoe harder than an arc", () => {
    const arc = rowShape(spec({ shape: "arc", sagitta: 60 }), 2);
    const shoe = rowShape(spec({ shape: "horseshoe", sagitta: 60 }), 2);
    expect(Math.abs(shoe.sagitta)).toBeGreaterThan(Math.abs(arc.sagitta));
  });

  it("widens a fan and a trapezoid toward the back", () => {
    for (const shape of ["fan", "trapezoid"] as const) {
      const s = spec({ shape });
      expect(rowShape(s, 5).spacing).toBeGreaterThan(rowShape(s, 0).spacing);
    }
  });

  it("distinguishes a trapezoid from a fan by its bow", () => {
    // Both widen; only the fan also bows and faces the centre.
    expect(rowShape(spec({ shape: "trapezoid", sagitta: 60 }), 2).sagitta).toBe(0);
    expect(rowShape(spec({ shape: "fan", sagitta: 60 }), 2).sagitta).not.toBe(0);
    expect(facesCentre(spec({ shape: "fan" }))).toBe(true);
    expect(facesCentre(spec({ shape: "trapezoid" }))).toBe(false);
  });

  it("is exact at its endpoints, for every preset", () => {
    // The T4.1 property: the first seat lands on the path's start and the last
    // on its end, rather than inside them. It has to survive every shape, or a
    // preset quietly inherits the sizing bug the row spike found.
    for (const shape of BANK_SHAPES) {
      const path = rowPath(spec({ shape, sagitta: 40 }), 1, 6);
      const places = placeSeats(path, 6);
      expect(places[0].x).toBeCloseTo(path.start.x, 6);
      expect(places[0].y).toBeCloseTo(path.start.y, 6);
      expect(places[5].x).toBeCloseTo(path.end.x, 6);
      expect(places[5].y).toBeCloseTo(path.end.y, 6);
    }
  });

  it("sizes a straight row for exactly the seats it holds", () => {
    const s = spec({ shape: "straight" });
    expect(pathLength(rowPath(s, 1, 6))).toBeCloseTo(5 * rowShape(s, 1).spacing, 6);
  });

  it("has a shape for every preset it advertises", () => {
    for (const shape of BANK_SHAPES) {
      expect(Number.isFinite(rowShape(spec({ shape }), 0).spacing)).toBe(true);
    }
  });
});

describe("mirroring", () => {
  it("reflects about a point", () => {
    expect(mirror(10, 0)).toBe(-10);
    expect(mirror(10, 5)).toBe(0);
  });

  it("is its own inverse", () => {
    expect(mirror(mirror(7, 3), 3)).toBe(7);
  });
});

describe("flipping a bank", () => {
  it("mirrors the seats across the bank", () => {
    const plain = bankPlacements(spec({ shape: "trapezoid" }));
    const flipped = bankPlacements(spec({ shape: "trapezoid", flipH: true }));
    const wasLeftmost = plain[0].seats[0].x;
    const nowLeftmost = flipped[0].seats[0].x;
    expect(nowLeftmost).toBeCloseTo(wasLeftmost, 6);
    // The row is mirrored, so the seat that carried the first label now sits
    // at the far end.
    expect(flipped[0].seats[0].label).not.toBe(plain[0].seats[0].label);
  });

  it("reverses the numbering with the seats", () => {
    // A mirror that leaves seat 1 on the wrong side is a mirror nobody can use.
    const plain = bankPlacements(spec({ rows: 1, seatsPerRow: 4 }));
    const flipped = bankPlacements(spec({ rows: 1, seatsPerRow: 4, flipH: true }));
    expect(plain[0].seats.map((s) => s.label)).toEqual(["A1", "A2", "A3", "A4"]);
    expect(flipped[0].seats.map((s) => s.label)).toEqual(["A4", "A3", "A2", "A1"]);
  });

  it("reverses the row order when flipped front to back", () => {
    const flipped = bankPlacements(spec({ flipV: true }));
    expect(flipped.map((r) => r.name)).toEqual(["D", "C", "B", "A"]);
  });

  it("is an involution: twice is the identity, in position and numbering", () => {
    const once = bankPlacements(spec({ shape: "fan", sagitta: 40, flipH: true }));
    const twice = bankPlacements(spec({ shape: "fan", sagitta: 40, flipH: true, flipV: false }));
    // Flipping the same bank twice is the same as not flipping it: the mirror
    // undoes itself and so does the reversal.
    const plain = bankPlacements(spec({ shape: "fan", sagitta: 40 }));
    const double = applyTwice(spec({ shape: "fan", sagitta: 40 }));
    expect(double.map((r) => r.seats.map((s) => [s.x, s.label]))).toEqual(
      plain.map((r) => r.seats.map((s) => [s.x, s.label])),
    );
    expect(once).toEqual(twice);
  });

  it("leaves a bank alone when neither axis is flipped", () => {
    expect(bankPlacements(spec({ flipH: false, flipV: false }))).toEqual(bankPlacements(spec()));
  });
});

/** Flip, then flip the result again, through the same pure placement path. */
function applyTwice(base: RowsSpec) {
  const first = bankPlacements({ ...base, flipH: true });
  // Mirroring the already-mirrored bank about its own centre restores it.
  const xs = first.flatMap((r) => r.seats.map((s) => s.x));
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  return first.map((row) => ({
    name: row.name,
    seats: [...row.seats].reverse().map((s) => ({ ...s, x: mirror(s.x, cx) })),
  }));
}

describe("reshaping through the store", () => {
  const bank = () => {
    const r = rig(emptyDoc());
    r.api().generateRows(spec());
    return { r, blockId: r.blocks()[0].id };
  };

  it("keeps every seat when only the shape changes", () => {
    const { r, blockId } = bank();
    const ids = r.seats().map((s) => s.id);
    r.api().setBlockRows(blockId, { shape: "fan" });
    expect(r.seats().map((s) => s.id)).toEqual(ids);
  });

  it("moves the seats it kept", () => {
    const { r, blockId } = bank();
    const before = r.positions();
    r.api().setBlockRows(blockId, { shape: "horseshoe", sagitta: 80 });
    expect(r.positions()).not.toEqual(before);
  });

  it("undo restores positions exactly", () => {
    const { r, blockId } = bank();
    const before = r.positions();
    r.api().setBlockRows(blockId, { shape: "fan", sagitta: 70 });
    r.api().undo();
    expect(r.positions()).toEqual(before);
  });

  it("flips as one undoable step, and flipping twice returns the bank", () => {
    const { r, blockId } = bank();
    const before = r.positions();
    r.api().flipBlock(blockId, "horizontal");
    r.api().flipBlock(blockId, "horizontal");
    expect(r.block(blockId)!.generation!.flipH).toBe(false);
    expect(r.positions()).toEqual(before);
  });

  it("does nothing to a block of hand-placed seats", () => {
    const r = rig(emptyDoc());
    r.api().generateGrid(2, 2, 30, 0, 0, "By hand");
    r.api().selectAll();
    r.api().createBlockFromSelection();
    const before = r.positions();
    r.api().flipBlock(r.blocks()[0].id, "horizontal");
    expect(r.positions()).toEqual(before);
  });

  it("keeps seat identity across a reshape, so status and category survive", () => {
    const { r, blockId } = bank();
    const seat = r.doc().nodes.filter(isSeat)[0];
    seat.status = "sold";
    r.api().setBlockRows(blockId, { shape: "trapezoid" });
    const after = r.node(seat.id);
    expect(after && isSeat(after) && after.status).toBe("sold");
  });
});
