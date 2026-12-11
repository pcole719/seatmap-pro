import { describe, expect, it } from "vitest";
import {
  alphaLabel,
  alphaValue,
  blockNumbers,
  DEFAULT_NUMBERING,
  ROW_LETTERS,
  seatNumbers,
  type NumberingRule,
} from "./numbering";

const rule = (over: Partial<NumberingRule> = {}): NumberingRule => ({
  ...DEFAULT_NUMBERING,
  ...over,
});

describe("alphaLabel", () => {
  it("counts through the alphabet", () => {
    expect(alphaLabel(1)).toBe("A");
    expect(alphaLabel(26)).toBe("Z");
  });

  it("rolls over to two letters", () => {
    expect(alphaLabel(27)).toBe("AA");
    expect(alphaLabel(28)).toBe("AB");
    expect(alphaLabel(52)).toBe("AZ");
    expect(alphaLabel(53)).toBe("BA");
  });

  it("leaves no gap where a letter is skipped", () => {
    // Without I and O the run is unbroken: ...G H J K...
    const skip = ["I", "O"];
    expect(alphaLabel(8, skip)).toBe("H");
    expect(alphaLabel(9, skip)).toBe("J");
    expect(alphaLabel(13, skip)).toBe("N");
    expect(alphaLabel(14, skip)).toBe("P");
  });

  it("rolls over in the reduced alphabet", () => {
    const skip = ["I", "O"];
    // 24 usable letters, so the 25th label is the first two-letter one.
    expect(alphaLabel(24, skip)).toBe("Z");
    expect(alphaLabel(25, skip)).toBe("AA");
  });

  it("returns nothing for a non-positive index", () => {
    expect(alphaLabel(0)).toBe("");
    expect(alphaLabel(-3)).toBe("");
  });
});

describe("alphaValue", () => {
  it("inverts alphaLabel", () => {
    for (const skip of [[], ["I", "O"]]) {
      for (const n of [1, 5, 24, 25, 40, 100]) {
        expect(alphaValue(alphaLabel(n, skip), skip)).toBe(n);
      }
    }
  });

  it("rejects a letter that is not in the alphabet", () => {
    expect(alphaValue("I", ["I", "O"])).toBe(0);
    expect(alphaValue("3")).toBe(0);
  });
});

describe("seatNumbers", () => {
  it("numbers a row from one", () => {
    expect(seatNumbers(rule(), 4)).toEqual(["1", "2", "3", "4"]);
  });

  it("returns nothing for an empty row", () => {
    expect(seatNumbers(rule(), 0)).toEqual([]);
  });

  it("starts wherever it is told", () => {
    expect(seatNumbers(rule({ start: 101 }), 3)).toEqual(["101", "102", "103"]);
  });

  it("honours a step", () => {
    expect(seatNumbers(rule({ step: 5 }), 3)).toEqual(["1", "6", "11"]);
  });

  it("numbers odds only", () => {
    expect(seatNumbers(rule({ parity: "odd" }), 4)).toEqual(["1", "3", "5", "7"]);
  });

  it("numbers evens only", () => {
    expect(seatNumbers(rule({ parity: "even" }), 4)).toEqual(["2", "4", "6", "8"]);
  });

  it("nudges a start that disagrees with the parity", () => {
    // Asking for evens from 1 means 2 — silently emitting odds would put the
    // seats on the wrong side of the aisle.
    expect(seatNumbers(rule({ parity: "even", start: 1 }), 2)).toEqual(["2", "4"]);
    expect(seatNumbers(rule({ parity: "odd", start: 4 }), 2)).toEqual(["5", "7"]);
  });

  it("runs right to left", () => {
    expect(seatNumbers(rule({ direction: "rtl" }), 4)).toEqual(["4", "3", "2", "1"]);
  });

  it("combines direction with parity", () => {
    expect(seatNumbers(rule({ direction: "rtl", parity: "odd" }), 3)).toEqual(["5", "3", "1"]);
  });

  it("adds a prefix and suffix", () => {
    expect(seatNumbers(rule({ prefix: "S", suffix: "L" }), 2)).toEqual(["S1L", "S2L"]);
  });

  it("numbers alphabetically", () => {
    expect(seatNumbers(rule({ mode: "alpha" }), 3)).toEqual(["A", "B", "C"]);
  });

  it("skips letters in alpha mode", () => {
    expect(seatNumbers(ROW_LETTERS, 10)).toEqual([
      "A",
      "B",
      "C",
      "D",
      "E",
      "F",
      "G",
      "H",
      "J",
      "K",
    ]);
  });

  it("treats a zero or negative step as one, rather than repeating forever", () => {
    expect(seatNumbers(rule({ step: 0 }), 3)).toEqual(["1", "2", "3"]);
    expect(seatNumbers(rule({ step: -2 }), 3)).toEqual(["1", "3", "5"]);
  });
});

describe("blockNumbers", () => {
  it("restarts each row by default", () => {
    expect(blockNumbers(rule(), [3, 3])).toEqual([
      ["1", "2", "3"],
      ["1", "2", "3"],
    ]);
  });

  it("continues across rows when asked", () => {
    expect(blockNumbers(rule(), [3, 2], true)).toEqual([
      ["1", "2", "3"],
      ["4", "5"],
    ]);
  });

  it("continues with a step", () => {
    expect(blockNumbers(rule({ step: 10 }), [2, 2], true)).toEqual([
      ["1", "11"],
      ["21", "31"],
    ]);
  });

  it("continues while keeping the parity", () => {
    expect(blockNumbers(rule({ parity: "odd" }), [2, 2], true)).toEqual([
      ["1", "3"],
      ["5", "7"],
    ]);
  });

  it("handles rows of differing length", () => {
    expect(blockNumbers(rule(), [1, 4, 2], true).map((r) => r.length)).toEqual([1, 4, 2]);
  });

  it("handles a block with no rows", () => {
    expect(blockNumbers(rule(), [])).toEqual([]);
  });
});
