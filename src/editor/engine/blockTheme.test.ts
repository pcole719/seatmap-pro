import { describe, expect, it } from "vitest";
import { gridDoc } from "../../test/factory";
import { isSeat, type SeatmapDocument } from "../models";
import { deserialize, serialize } from "../../persistence/json";
import { buildSeatThemes, hasThemes, themedFill } from "./blockTheme";

const seatsOf = (doc: SeatmapDocument) => doc.nodes.filter(isSeat);

describe("finding out whether anything is themed", () => {
  it("says no for a document that never set one", () => {
    expect(hasThemes(gridDoc(3, 3))).toBe(false);
    // The cheap exit: an unthemed venue never builds the map at all, so the
    // feature costs it nothing.
    expect(buildSeatThemes(gridDoc(3, 3))).toBeNull();
  });

  it("says yes for a theme at any level", () => {
    const onDoc = gridDoc(2, 2);
    onDoc.seatTheme = { fill: "#f00" };
    expect(hasThemes(onDoc)).toBe(true);

    const onBlock = gridDoc(2, 2);
    onBlock.blocks[0].seatTheme = { fill: "#f00" };
    expect(hasThemes(onBlock)).toBe(true);

    const onSeat = gridDoc(2, 2);
    seatsOf(onSeat)[0].metadata.theme = { fill: "#f00" };
    expect(hasThemes(onSeat)).toBe(true);
  });
});

describe("the precedence chain", () => {
  const themed = () => {
    const doc = gridDoc(2, 2);
    doc.seatTheme = { fill: "#111", textColor: "#eee" };
    doc.sections = [{ id: "s1", name: "Stalls", blockIds: [doc.blocks[0].id] }];
    return doc;
  };

  it("falls back to the document's house style", () => {
    const themes = buildSeatThemes(themed())!;
    const seat = seatsOf(themed())[0];
    expect(themes.get(seat.id)?.fill ?? "#111").toBe("#111");
  });

  it("prefers the section over the document", () => {
    const doc = themed();
    doc.sections![0].seatTheme = { fill: "#222" };
    const themes = buildSeatThemes(doc)!;
    expect(themes.get(seatsOf(doc)[0].id)?.fill).toBe("#222");
  });

  it("prefers the block over the section", () => {
    const doc = themed();
    doc.sections![0].seatTheme = { fill: "#222" };
    doc.blocks[0].seatTheme = { fill: "#333" };
    expect(buildSeatThemes(doc)!.get(seatsOf(doc)[0].id)?.fill).toBe("#333");
  });

  it("prefers the seat's own override over everything", () => {
    const doc = themed();
    doc.blocks[0].seatTheme = { fill: "#333" };
    const seat = seatsOf(doc)[0];
    seat.metadata.theme = { fill: "#444" };
    expect(buildSeatThemes(doc)!.get(seat.id)?.fill).toBe("#444");
  });

  it("inherits the fields a nearer layer did not set", () => {
    const doc = themed();
    doc.blocks[0].seatTheme = { fill: "#333" };
    const resolved = buildSeatThemes(doc)!.get(seatsOf(doc)[0].id)!;
    expect(resolved.fill).toBe("#333");
    expect(resolved.textColor).toBe("#eee");
  });

  it("shares one resolved object across a block's seats", () => {
    // At 10k seats, giving each its own copy is 10k allocations for nothing.
    const doc = themed();
    doc.blocks[0].seatTheme = { fill: "#333" };
    const themes = buildSeatThemes(doc)!;
    const seats = seatsOf(doc);
    expect(themes.get(seats[0].id)).toBe(themes.get(seats[1].id));
  });
});

describe("keeping the renderer's fast path", () => {
  it("calls a colour-only theme plain", () => {
    // This is the whole performance story: a themed seat with nothing but a
    // fill still takes the one-fill fast path that holds 60fps at 10k.
    const doc = gridDoc(2, 2);
    doc.blocks[0].seatTheme = { fill: "#333" };
    expect(buildSeatThemes(doc)!.get(seatsOf(doc)[0].id)?.plain).toBe(true);
  });

  it("calls a bordered or outlined theme decorated", () => {
    for (const theme of [{ border: "#fff" }, { outline: "#fff" }, { fontSize: 9 }]) {
      const doc = gridDoc(2, 2);
      doc.blocks[0].seatTheme = theme;
      expect(buildSeatThemes(doc)!.get(seatsOf(doc)[0].id)?.plain).toBe(false);
    }
  });
});

describe("what colour a seat ends up", () => {
  const doc = gridDoc(2, 2);
  const seat = seatsOf(doc)[0];

  it("uses the theme's fill for a sellable seat", () => {
    expect(themedFill(seat, { fill: "#333", plain: true }, "#status", "#cat")).toBe("#333");
  });

  it("falls back to the category, then to the status colour", () => {
    expect(themedFill(seat, { plain: true }, "#status", "#cat")).toBe("#cat");
    expect(themedFill(seat, undefined, "#status", null)).toBe("#status");
  });

  it("lets status win, so a house style cannot hide what is not for sale", () => {
    const sold = { ...seat, status: "sold" as const };
    expect(themedFill(sold, { fill: "#333", plain: true }, "#status", "#cat")).toBe("#status");

    const held = { ...seat, metadata: { ...seat.metadata, held: true } };
    expect(themedFill(held, { fill: "#333", plain: true }, "#status", "#cat")).toBe("#status");

    const killed = { ...seat, metadata: { ...seat.metadata, killed: true } };
    expect(themedFill(killed, { fill: "#333", plain: true }, "#status", "#cat")).toBe("#status");
  });
});

describe("themes survive persistence", () => {
  it("round-trips a block's style", () => {
    const doc = gridDoc(2, 2);
    doc.blocks[0].seatTheme = { fill: "#abcdef", border: "#123456", borderWidth: 2 };
    const back = deserialize(serialize(doc));
    expect(back.blocks[0].seatTheme).toEqual({
      fill: "#abcdef",
      border: "#123456",
      borderWidth: 2,
    });
  });

  it("leaves a block that set nothing inheriting", () => {
    expect(deserialize(serialize(gridDoc(2, 2))).blocks[0].seatTheme).toBeUndefined();
  });

  it("drops a style whose every field is nonsense", () => {
    const doc = gridDoc(2, 2);
    const raw = JSON.parse(serialize(doc)) as { blocks: { seatTheme?: unknown }[] };
    raw.blocks[0].seatTheme = { fill: 42, borderWidth: "wide" };
    expect(deserialize(JSON.stringify(raw)).blocks[0].seatTheme).toBeUndefined();
  });
});
