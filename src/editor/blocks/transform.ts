import type { RowPath } from "../rows/geometry";
import { pathForCount } from "../rows/geometry";
import type { RowsSpec } from "../rows/spec";

/**
 * Reshaping a bank of seating.
 *
 * Every operation here reduces to the thing M4 already got right: walk a path,
 * place N seats along it by arc length. Curvature, stretch, flip and the shape
 * presets are all just different ways of deciding what that path is, which is
 * why none of them touches the store, the spatial index or a seat directly.
 *
 * They are only meaningful on **row-structured** seating. A block of
 * hand-placed seats has no rows to reshape, and the panel disables these rather
 * than silently producing nonsense.
 */

/**
 * The named shapes a bank can take.
 *
 * `fan` and `trapezoid` both widen toward the back, which is what a real house
 * does as it gets further from the stage; they differ in whether the rows also
 * bow and face the centre.
 */
export type BankShape = "straight" | "arc" | "horseshoe" | "fan" | "trapezoid";

export const BANK_SHAPES: BankShape[] = ["straight", "arc", "horseshoe", "fan", "trapezoid"];

/** How much wider the back row is than the front, for the widening shapes. */
export const WIDEN_PER_ROW = 0.06;

/** How much harder a horseshoe curls than a plain arc. */
export const HORSESHOE_FACTOR = 2.4;

export interface RowShape {
  /** Distance between seat centres along this row. */
  spacing: number;
  /** Bow depth at the row's midpoint. */
  sagitta: number;
}

/**
 * How one row of a bank is shaped, given the recipe and how far back it sits.
 *
 * `straight` and `arc` are what `generateRows` always did — `arc` keeps the M4
 * rule that deeper rows sit on a larger radius, so the bow flattens toward the
 * back rather than curling tighter, which is backwards.
 */
export function rowShape(spec: RowsSpec, rowIndex: number): RowShape {
  const shape = spec.shape ?? (spec.sagitta === 0 ? "straight" : "arc");
  const depth = rowIndex * spec.rowSpacing;
  const widen = 1 + rowIndex * WIDEN_PER_ROW;

  // Deeper rows sit further from the arc's centre, so their bow flattens in
  // proportion. A constant sagitta curls the back row tighter than the front.
  const flattened =
    spec.sagitta === 0 ? 0 : spec.sagitta * (1 + depth / Math.max(1, Math.abs(spec.sagitta) * 4));

  switch (shape) {
    case "straight":
      return { spacing: spec.seatSpacing, sagitta: 0 };
    case "arc":
      return { spacing: spec.seatSpacing, sagitta: flattened };
    case "horseshoe":
      // The ends curl toward the stage rather than flattening away from it, so
      // the bow deepens with depth instead of easing off.
      return {
        spacing: spec.seatSpacing,
        sagitta: (spec.sagitta || spec.seatSpacing) * HORSESHOE_FACTOR * widen,
      };
    case "fan":
      return { spacing: spec.seatSpacing * widen, sagitta: flattened };
    case "trapezoid":
      return { spacing: spec.seatSpacing * widen, sagitta: 0 };
  }
}

/** The path one row of a bank follows. */
export function rowPath(spec: RowsSpec, rowIndex: number, perRow: number): RowPath {
  const { spacing, sagitta } = rowShape(spec, rowIndex);
  const halfWidth = ((perRow - 1) * spacing) / 2;
  return pathForCount(
    { x: spec.x - halfWidth, y: spec.y + rowIndex * spec.rowSpacing },
    0,
    perRow,
    spacing,
    sagitta,
  );
}

/** Whether the shape rotates seats to face the centre of the arc. */
export function facesCentre(spec: RowsSpec): boolean {
  const shape = spec.shape ?? "straight";
  return spec.faceCentre || shape === "horseshoe" || shape === "fan";
}

/**
 * Mirror a value about an axis.
 *
 * Trivial on its own, and named so the flip reads as one idea rather than as
 * arithmetic scattered through the placement loop.
 */
export const mirror = (value: number, about: number): number => 2 * about - value;
