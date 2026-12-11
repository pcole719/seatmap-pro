/**
 * The canvas palette.
 *
 * The renderer used to hard-code every colour, which is why the chrome and the
 * stage could disagree (finding B4) and why the UI accent — a vermilion — never
 * matched the blue the canvas drew selections in.
 *
 * Colours now come from CSS custom properties on the document element, with
 * these values as the fallback for anything the stylesheet does not define.
 * Resolution is *cached*: `getComputedStyle` forces style recalculation, and
 * doing that inside a render loop would be a far worse bug than the one this
 * fixes. Call `invalidatePalette()` when the theme changes.
 */
export interface Palette {
  /** The canvas ground. */
  stage: string;
  /** The faint world grid. */
  grid: string;
  /** Selection, gizmo handles, marquee, default block border. */
  accent: string;
  accentFill: string;
  /** Snap alignment guides. */
  guide: string;
  /** Text drawn on top of a seat, and inside gizmo handles. */
  onStage: string;
  /** Block name and label text. */
  blockLabel: string;
  labelText: string;
  /** Seat fills by status. */
  available: string;
  locked: string;
  sold: string;
  disabled: string;
  /** Hover, accessibility outline, locked outline, missing-SVG placeholder. */
  hover: string;
  accessible: string;
  lockedOutline: string;
  placeholder: string;
}

/** The palette the editor shipped with; also the fallback for missing tokens. */
export const DEFAULT_PALETTE: Palette = {
  stage: "#0e1116",
  grid: "rgba(255,255,255,0.035)",
  accent: "#4c9aff",
  accentFill: "rgba(76,154,255,0.12)",
  guide: "#ff5c9e",
  onStage: "#0e1116",
  blockLabel: "rgba(200,210,222,0.9)",
  labelText: "rgba(190,200,214,0.85)",
  available: "#5b7089",
  locked: "#8a93a0",
  sold: "#3a3f47",
  disabled: "#23272e",
  hover: "#6f86a2",
  accessible: "#3fb37f",
  lockedOutline: "#e08a2b",
  placeholder: "#33383f",
};

/** CSS custom property backing each entry. */
const TOKENS: Record<keyof Palette, string> = {
  stage: "--canvas-stage",
  grid: "--canvas-grid",
  accent: "--canvas-accent",
  accentFill: "--canvas-accent-fill",
  guide: "--canvas-guide",
  onStage: "--canvas-on-stage",
  blockLabel: "--canvas-block-label",
  labelText: "--canvas-label-text",
  available: "--seat-available",
  locked: "--seat-locked",
  sold: "--seat-sold",
  disabled: "--seat-disabled",
  hover: "--seat-hover",
  accessible: "--seat-accessible",
  lockedOutline: "--seat-locked-outline",
  placeholder: "--seat-placeholder",
};

let cached: Palette | null = null;

/** Drop the cache; the next `resolvePalette()` reads the stylesheet again. */
export function invalidatePalette(): void {
  cached = null;
}

/**
 * The palette in force, resolved once and reused.
 *
 * Falls back to `DEFAULT_PALETTE` entirely when there is no document — the
 * store and its tests run in Node, and must not depend on a DOM.
 */
export function resolvePalette(): Palette {
  if (cached) return cached;
  if (typeof document === "undefined" || typeof getComputedStyle !== "function") {
    // A copy, not the constant itself: handing out `DEFAULT_PALETTE` would let
    // any caller that mutated it poison the fallback for everyone else.
    cached = { ...DEFAULT_PALETTE };
    return cached;
  }
  const style = getComputedStyle(document.documentElement);
  const next = { ...DEFAULT_PALETTE };
  for (const key of Object.keys(TOKENS) as (keyof Palette)[]) {
    const value = style.getPropertyValue(TOKENS[key]).trim();
    if (value) next[key] = value;
  }
  cached = next;
  return cached;
}
