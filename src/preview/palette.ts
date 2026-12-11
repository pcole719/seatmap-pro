import { resolvePalette, type Palette } from "../editor/engine/palette";

/**
 * The picker's colours.
 *
 * A buyer's map answers a different question from an editor's, so it needs its
 * own vocabulary: taken, not for sale, yours. It still sits on the editor's
 * `Palette` for the ground, the grid and the label text, because the two views
 * should look like the same venue.
 *
 * Cached for the same reason the editor's is: `getComputedStyle` forces a style
 * recalculation, and this is read once per frame.
 */
export interface PreviewPalette extends Palette {
  /** A seat anyone can buy. */
  free: string;
  /** Someone else has it. */
  taken: string;
  /** Not for sale at all. */
  blocked: string;
  /** In this buyer's basket. */
  picked: string;
  pickedRing: string;
  /** Under the pointer. */
  focus: string;
}

const EXTRA = {
  free: "#5b7089",
  taken: "#7a5a3c",
  blocked: "#23272e",
  picked: "#3fb37f",
  pickedRing: "#eafff5",
  focus: "#e4e9f0",
} as const;

const TOKENS: Record<keyof typeof EXTRA, string> = {
  free: "--pick-free",
  taken: "--pick-taken",
  blocked: "--pick-blocked",
  picked: "--pick-picked",
  pickedRing: "--pick-picked-ring",
  focus: "--pick-focus",
};

let cached: PreviewPalette | null = null;

/** Drop the cache; the next `resolvePreviewPalette()` re-reads the stylesheet. */
export function invalidatePreviewPalette(): void {
  cached = null;
}

export function resolvePreviewPalette(): PreviewPalette {
  if (cached) return cached;
  const base = resolvePalette();
  const next: PreviewPalette = { ...base, ...EXTRA };
  if (typeof document !== "undefined" && typeof getComputedStyle === "function") {
    const style = getComputedStyle(document.documentElement);
    for (const key of Object.keys(TOKENS) as (keyof typeof EXTRA)[]) {
      const value = style.getPropertyValue(TOKENS[key]).trim();
      if (value) next[key] = value;
    }
  }
  cached = next;
  return cached;
}
