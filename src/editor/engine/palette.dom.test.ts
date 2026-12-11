// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_PALETTE, invalidatePalette, resolvePalette } from "./palette";

afterEach(() => {
  document.documentElement.style.cssText = "";
  invalidatePalette();
});

describe("with a document", () => {
  it("reads a token off the root element", () => {
    document.documentElement.style.setProperty("--canvas-stage", "#ffffff");
    expect(resolvePalette().stage).toBe("#ffffff");
  });

  it("falls back per key, not all-or-nothing", () => {
    document.documentElement.style.setProperty("--canvas-accent", "tomato");
    const p = resolvePalette();
    expect(p.accent).toBe("tomato");
    expect(p.guide).toBe(DEFAULT_PALETTE.guide);
  });

  it("does not re-read until invalidated — getComputedStyle is not free", () => {
    const first = resolvePalette().stage;
    document.documentElement.style.setProperty("--canvas-stage", "#123456");
    expect(resolvePalette().stage).toBe(first);

    invalidatePalette();
    expect(resolvePalette().stage).toBe("#123456");
  });

  it("ignores an empty token rather than painting with nothing", () => {
    document.documentElement.style.setProperty("--seat-sold", "   ");
    expect(resolvePalette().sold).toBe(DEFAULT_PALETTE.sold);
  });
});
