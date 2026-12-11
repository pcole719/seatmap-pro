import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_PALETTE, invalidatePalette, resolvePalette } from "./palette";

afterEach(() => invalidatePalette());

describe("without a document", () => {
  it("falls back to the built-in palette, so the store stays DOM-free", () => {
    expect(resolvePalette()).toEqual(DEFAULT_PALETTE);
  });

  it("caches — a second call returns the same object", () => {
    expect(resolvePalette()).toBe(resolvePalette());
  });

  it("re-resolves after invalidation", () => {
    const first = resolvePalette();
    invalidatePalette();
    const second = resolvePalette();
    expect(second).not.toBe(first);
    expect(second).toEqual(first);
  });

  it("never hands out the DEFAULT_PALETTE object itself", () => {
    // Mutating a returned palette must not corrupt the fallback for everyone.
    const p = resolvePalette();
    expect(p).not.toBe(DEFAULT_PALETTE);
    p.stage = "#ff0000";
    invalidatePalette();
    expect(resolvePalette().stage).toBe(DEFAULT_PALETTE.stage);
  });
});

describe("the default palette", () => {
  it("defines every key the renderer asks for", () => {
    for (const [key, value] of Object.entries(DEFAULT_PALETTE)) {
      expect(value, key).toBeTruthy();
      expect(typeof value).toBe("string");
    }
  });

  it("keeps the colours the editor shipped with", () => {
    // Changing these changes the look of every existing venue; do it on purpose.
    expect(DEFAULT_PALETTE.stage).toBe("#0e1116");
    expect(DEFAULT_PALETTE.accent).toBe("#4c9aff");
    expect(DEFAULT_PALETTE.guide).toBe("#ff5c9e");
  });
});
