/**
 * Column encoding for the compact document format.
 *
 * A venue is thousands of near-identical records, so storing them row-wise
 * repeats the same key names and the same handful of values over and over. Held
 * column-wise, three shapes cover almost everything:
 *
 * - every value the same       → one scalar
 * - a few distinct strings     → a dictionary plus indices
 * - genuinely varied           → a plain array
 *
 * Encoding is lossless. Nothing here rounds a number or drops a field: the
 * whole point is that a document survives the round trip unchanged.
 */

/** A dictionary-coded column: distinct values, plus an index per row. */
export interface Dictionary<T> {
  d: T[];
  i: number[];
}

export type Column<T> = T | T[] | Dictionary<T>;

function isDictionary<T>(c: Column<T>): c is Dictionary<T> {
  return typeof c === "object" && c !== null && !Array.isArray(c) && "d" in c && "i" in c;
}

/**
 * Choose the smallest of the three shapes for these values.
 *
 * The dictionary threshold is deliberately conservative: an index costs a few
 * bytes too, so it only pays when values repeat several times over.
 */
export function packColumn<T extends string | number | boolean | null>(
  values: readonly T[],
): Column<T> {
  if (!values.length) return [] as T[];

  let uniform = true;
  for (let i = 1; i < values.length; i++) {
    if (values[i] !== values[0]) {
      uniform = false;
      break;
    }
  }
  if (uniform) return values[0];

  const distinct = new Set(values);
  // Repetition has to be heavy before the index array earns its keep.
  if (distinct.size * 3 <= values.length) {
    const d = [...distinct];
    const at = new Map(d.map((v, i) => [v, i]));
    return { d, i: values.map((v) => at.get(v) as number) };
  }
  return values as T[];
}

/** Expand a column back to `count` values. */
export function readColumn<T>(column: Column<T> | undefined, count: number, fallback: T): T[] {
  if (column === undefined) return new Array<T>(count).fill(fallback);
  if (Array.isArray(column)) return column as T[];
  if (isDictionary(column)) return column.i.map((i) => column.d[i]);
  return new Array<T>(count).fill(column as T);
}
