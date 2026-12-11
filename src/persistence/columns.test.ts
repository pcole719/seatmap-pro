import { describe, expect, it } from "vitest";
import { packColumn, readColumn } from "./columns";

const roundTrip = <T extends string | number | boolean | null>(values: T[]): T[] =>
  readColumn(packColumn(values), values.length, values[0]);

describe("packColumn", () => {
  it("collapses an all-equal column to a scalar", () => {
    expect(packColumn([5, 5, 5, 5])).toBe(5);
  });

  it("dictionary-codes a column that repeats heavily", () => {
    const values = ["a", "b", "a", "b", "a", "b", "a", "b", "a"];
    const packed = packColumn(values);
    expect(packed).toMatchObject({ d: ["a", "b"] });
  });

  it("leaves a genuinely varied column as an array", () => {
    const values = ["a", "b", "c", "d"];
    expect(packColumn(values)).toEqual(values);
  });

  it("handles an empty column", () => {
    expect(packColumn([])).toEqual([]);
    expect(readColumn(packColumn([]), 0, 0)).toEqual([]);
  });
});

describe("round trip", () => {
  it("preserves a uniform column", () => {
    expect(roundTrip([7, 7, 7])).toEqual([7, 7, 7]);
  });

  it("preserves a dictionary column in order", () => {
    const values = ["x", "y", "x", "x", "y", "x", "y", "x", "y"];
    expect(roundTrip(values)).toEqual(values);
  });

  it("preserves an array column", () => {
    const values = [1, 2, 3, 4, 5];
    expect(roundTrip(values)).toEqual(values);
  });

  it("preserves booleans and nulls", () => {
    expect(roundTrip([true, false, true, false, true, false])).toEqual([
      true,
      false,
      true,
      false,
      true,
      false,
    ]);
    expect(roundTrip([null, null])).toEqual([null, null]);
  });

  it("preserves fractional numbers exactly", () => {
    const values = [0.1 + 0.2, -1 / 3, 1e-9, Number.MAX_SAFE_INTEGER];
    expect(roundTrip(values)).toEqual(values);
  });

  it("survives a JSON round trip, which is how it is actually stored", () => {
    const values = ["a", "a", "a", "b", "a", "a", "b", "a", "a"];
    const packed = JSON.parse(JSON.stringify(packColumn(values)));
    expect(readColumn(packed, values.length, "")).toEqual(values);
  });
});

describe("readColumn", () => {
  it("fills from the fallback when the column is absent", () => {
    expect(readColumn(undefined, 3, "z")).toEqual(["z", "z", "z"]);
  });
});
