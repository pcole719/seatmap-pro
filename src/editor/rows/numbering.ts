/**
 * Seat and row numbering.
 *
 * The editor shipped with one scheme — `A1, A2, A3…` — which matches almost no
 * real venue. Theatres number odd and even from opposite aisles, many skip `I`
 * and `O` because they read as 1 and 0, some run right to left, and plenty
 * carry a prefix or suffix. None of that is exotic; it is what the seat is
 * actually called on the ticket, so getting it wrong makes the map wrong.
 *
 * Pure and total: give it a rule and a count, get back that many labels.
 */

export type NumberingMode = "numeric" | "alpha";
export type NumberingParity = "all" | "odd" | "even";
export type NumberingDirection = "ltr" | "rtl";

export interface NumberingRule {
  mode: NumberingMode;
  /** First value. For `alpha`, 1 means "A". */
  start: number;
  /** Distance between consecutive values, before parity is applied. */
  step: number;
  /** Number only the odd or only the even values — opposite sides of an aisle. */
  parity: NumberingParity;
  /** Which end of the row gets the first label. */
  direction: NumberingDirection;
  /** Letters never used, uppercase. `I` and `O` read as 1 and 0. */
  skip: string[];
  prefix: string;
  suffix: string;
}

export const DEFAULT_NUMBERING: NumberingRule = {
  mode: "numeric",
  start: 1,
  step: 1,
  parity: "all",
  direction: "ltr",
  skip: [],
  prefix: "",
  suffix: "",
};

/** The convention most venues use for row letters. */
export const ROW_LETTERS: NumberingRule = {
  ...DEFAULT_NUMBERING,
  mode: "alpha",
  skip: ["I", "O"],
};

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/**
 * The n-th label in an alphabet with some letters withheld (1 → first).
 *
 * Counts in the reduced alphabet rather than skipping positions, so a venue
 * that omits `I` and `O` gets an unbroken run: …G, H, J, K… and then AA, AB.
 */
export function alphaLabel(n: number, skip: readonly string[] = []): string {
  const omitted = new Set(skip.map((s) => s.toUpperCase()));
  const letters = [...ALPHABET].filter((c) => !omitted.has(c));
  if (!letters.length || n < 1) return "";

  const base = letters.length;
  let remaining = n;
  let out = "";
  while (remaining > 0) {
    const index = (remaining - 1) % base;
    out = letters[index] + out;
    remaining = Math.floor((remaining - 1) / base);
  }
  return out;
}

/** Inverse of `alphaLabel` — 0 when the text is not a label in this alphabet. */
export function alphaValue(label: string, skip: readonly string[] = []): number {
  const omitted = new Set(skip.map((s) => s.toUpperCase()));
  const letters = [...ALPHABET].filter((c) => !omitted.has(c));
  const at = new Map(letters.map((c, i) => [c, i + 1]));
  let value = 0;
  for (const ch of label.toUpperCase()) {
    const digit = at.get(ch);
    if (!digit) return 0;
    value = value * letters.length + digit;
  }
  return value;
}

/** The sequence of raw values a rule produces, before prefix and suffix. */
function values(rule: NumberingRule, count: number): number[] {
  const step = Math.max(1, Math.abs(rule.step));
  let current = rule.start;

  // Parity applies to the value itself, so an "odd" row really is 1, 3, 5 —
  // and a start that disagrees with the parity is nudged onto it rather than
  // silently producing the wrong side of the aisle.
  if (rule.parity === "odd" && current % 2 === 0) current += 1;
  if (rule.parity === "even" && current % 2 !== 0) current += 1;
  const stride = rule.parity === "all" ? step : step * 2;

  const out: number[] = [];
  for (let i = 0; i < count; i++) out.push(current + i * stride);
  return out;
}

/** `count` labels for one row, in path order (leftmost seat first). */
export function seatNumbers(rule: NumberingRule, count: number): string[] {
  if (count <= 0) return [];
  const raw = values(rule, count);
  const labels = raw.map((v) => (rule.mode === "alpha" ? alphaLabel(v, rule.skip) : String(v)));
  // Direction is applied last: the same sequence, handed out from the other end.
  const ordered = rule.direction === "rtl" ? labels.reverse() : labels;
  return ordered.map((l) => rule.prefix + l + rule.suffix);
}

/**
 * Labels for a set of rows, continuing across them or restarting each time.
 *
 * `continuous` is how a block with no aisles is often numbered — seat 1 of row
 * B carries on from the last seat of row A rather than starting again.
 */
export function blockNumbers(
  rule: NumberingRule,
  rowCounts: readonly number[],
  continuous = false,
): string[][] {
  const out: string[][] = [];
  let offset = 0;
  for (const count of rowCounts) {
    const rowRule = continuous
      ? {
          ...rule,
          start:
            rule.start +
            offset * (rule.parity === "all" ? Math.max(1, rule.step) : Math.max(1, rule.step) * 2),
        }
      : rule;
    out.push(seatNumbers(rowRule, count));
    if (continuous) offset += count;
  }
  return out;
}
