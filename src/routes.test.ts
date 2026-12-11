import { describe, expect, it } from "vitest";
import { PREVIEW_HASH, PRICING_HASH, routeFromHash } from "./routes";

describe("routing", () => {
  it("reads the preview route", () => {
    expect(routeFromHash(PREVIEW_HASH)).toBe("preview");
    expect(routeFromHash("#/preview")).toBe("preview");
  });

  it("tolerates the spellings people actually type", () => {
    expect(routeFromHash("#/preview/")).toBe("preview");
    expect(routeFromHash("preview")).toBe("preview");
    expect(routeFromHash("#preview")).toBe("preview");
  });

  it("falls back to the editor for anything else", () => {
    expect(routeFromHash("")).toBe("editor");
    expect(routeFromHash("#")).toBe("editor");
    expect(routeFromHash("#/editor")).toBe("editor");
    expect(routeFromHash("#/previews")).toBe("editor");
    expect(routeFromHash("#/preview/extra")).toBe("editor");
  });
});

describe("the pricing route", () => {
  it("reads its own hash", () => {
    expect(routeFromHash(PRICING_HASH)).toBe("pricing");
    expect(routeFromHash("#/pricing/")).toBe("pricing");
    expect(routeFromHash("pricing")).toBe("pricing");
  });

  it("does not collide with the preview", () => {
    expect(routeFromHash("#/preview")).toBe("preview");
    expect(routeFromHash("#/pricings")).toBe("editor");
  });
});
