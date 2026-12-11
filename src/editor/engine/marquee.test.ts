import { describe, expect, it } from "vitest";
import { marqueeSelection, sameSelection } from "./marquee";

describe("marqueeSelection", () => {
  const prior = new Set(["a", "b"]);

  it("replaces the prior selection by default", () => {
    expect([...marqueeSelection(prior, ["c", "d"], false)].sort()).toEqual(["c", "d"]);
  });

  it("unions with the prior selection when additive", () => {
    expect([...marqueeSelection(prior, ["c"], true)].sort()).toEqual(["a", "b", "c"]);
  });

  it("does not double-count an id already selected", () => {
    expect(marqueeSelection(prior, ["a", "c"], true).size).toBe(3);
  });

  it("clears the selection when a non-additive drag covers nothing", () => {
    expect(marqueeSelection(prior, [], false).size).toBe(0);
  });

  it("keeps the prior selection when an additive drag covers nothing", () => {
    expect([...marqueeSelection(prior, [], true)].sort()).toEqual(["a", "b"]);
  });

  it("never mutates the set it was given", () => {
    marqueeSelection(prior, ["z"], true);
    expect([...prior].sort()).toEqual(["a", "b"]);
  });
});

describe("sameSelection", () => {
  it("is true for equal contents regardless of insertion order", () => {
    expect(sameSelection(new Set(["a", "b"]), new Set(["b", "a"]))).toBe(true);
  });

  it("is false when sizes differ", () => {
    expect(sameSelection(new Set(["a"]), new Set(["a", "b"]))).toBe(false);
  });

  it("is false when contents differ at the same size", () => {
    expect(sameSelection(new Set(["a", "b"]), new Set(["a", "c"]))).toBe(false);
  });

  it("treats two empty sets as equal", () => {
    expect(sameSelection(new Set(), new Set())).toBe(true);
  });
});
