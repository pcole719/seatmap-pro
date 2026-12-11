import type { SeatmapDocument, SeatNode } from "../editor/models";
import { isFurniture, isLabel, isSeat, isText, isZone } from "../editor/models";
import { documentBounds } from "../editor/models/geometry";
import { DEFAULT_PALETTE } from "../editor/engine/palette";
import { priceContext, resolvePrice } from "../editor/models/pricing";
import { buildSeatThemes, themedFill } from "../editor/engine/blockTheme";
import {
  TITLE_GAP,
  frameBox,
  hasTitle,
  resolveBlockLayout,
  titleAnchor,
} from "../editor/blocks/layout";

/**
 * Getting a venue out of the editor.
 *
 * SVG rather than a canvas snapshot because a seatmap is vector work: it goes
 * into print, into a deck, into a ticketing page, and each of those wants it at
 * a size nobody has chosen yet. PNG is derived from the SVG in the browser, so
 * there is one drawing routine rather than two that drift.
 *
 * CSV is the seat manifest — the hand-off to whatever actually sells tickets.
 */

const PAD = 40;

const esc = (s: string): string =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function statusColour(status: SeatNode["status"]): string {
  if (status === "sold") return DEFAULT_PALETTE.sold;
  if (status === "locked") return DEFAULT_PALETTE.locked;
  if (status === "disabled") return DEFAULT_PALETTE.disabled;
  return DEFAULT_PALETTE.available;
}

/**
 * A seat's colour, resolved exactly as the canvas resolves it.
 *
 * Through `themedFill` rather than a second rule of its own: the SVG is what
 * goes to print, and an exported map that colours a section differently from
 * the screen is worse than one with no colour at all.
 */
function seatFill(
  seat: SeatNode,
  colours: Map<string, string>,
  themes: ReturnType<typeof buildSeatThemes>,
): string {
  const category = seat.metadata.categoryId ? colours.get(seat.metadata.categoryId) : null;
  return themedFill(seat, themes?.get(seat.id), statusColour(seat.status), category ?? null);
}

export interface SvgOptions {
  /** Paint the stage colour behind everything. Off for print. */
  background?: boolean;
  /** Draw seat numbers. Illegible below roughly 10px a seat, so opt-in. */
  labels?: boolean;
}

/** The whole document as one standalone SVG string. */
export function toSvg(doc: SeatmapDocument, options: SvgOptions = {}): string {
  const bounds = documentBounds(doc.nodes, doc.blocks) ?? {
    x: 0,
    y: 0,
    width: 100,
    height: 100,
  };
  const x = bounds.x - PAD;
  const y = bounds.y - PAD;
  const w = bounds.width + PAD * 2;
  const h = bounds.height + PAD * 2;
  const colours = new Map((doc.categories ?? []).map((c) => [c.id, c.color]));
  const themes = buildSeatThemes(doc);
  const parts: string[] = [];

  if (options.background !== false) {
    parts.push(
      `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${DEFAULT_PALETTE.stage}"/>`,
    );
  }

  for (const b of doc.blocks) {
    if (!b.visible) continue;
    // The frame, not the raw box: padding moves the outline and the title on
    // screen, and the export has to agree with what was on screen.
    const layout = resolveBlockLayout(b, doc.blockLayout);
    const frame = frameBox(b, layout);
    if (layout.outline.visible) {
      parts.push(
        `<rect x="${frame.x}" y="${frame.y}" width="${frame.width}" height="${frame.height}" rx="10" fill="${b.style.fill}" stroke="${b.style.border}" stroke-width="${layout.outline.width}"${layout.outline.dashed ? ' stroke-dasharray="6 4"' : ""}/>`,
      );
    } else {
      parts.push(
        `<rect x="${frame.x}" y="${frame.y}" width="${frame.width}" height="${frame.height}" rx="10" fill="${b.style.fill}"/>`,
      );
    }
    if (hasTitle(b.name, layout)) {
      const anchor = titleAnchor(frame, layout.title.position, TITLE_GAP + layout.title.offset);
      const anchorAttr =
        anchor.align === "left" ? "start" : anchor.align === "right" ? "end" : "middle";
      const baseline =
        anchor.baseline === "middle" ? "central" : anchor.baseline === "top" ? "hanging" : "auto";
      parts.push(
        `<text x="${anchor.x}" y="${anchor.y}" fill="${DEFAULT_PALETTE.blockLabel}" font-size="${layout.title.fontSize}" text-anchor="${anchorAttr}" dominant-baseline="${baseline}" font-family="sans-serif">${esc(b.name)}</text>`,
      );
    }
  }

  for (const n of doc.nodes) {
    if (!n.visible) continue;
    const spin = n.rotation
      ? ` transform="rotate(${(n.rotation * 180) / Math.PI} ${n.x} ${n.y})"`
      : "";

    if (isFurniture(n)) {
      parts.push(
        `<rect x="${n.x - n.width / 2}" y="${n.y - n.height / 2}" width="${n.width}" height="${n.height}" fill="none" stroke="${DEFAULT_PALETTE.blockLabel}" stroke-dasharray="6 4"${spin}/>`,
        `<text x="${n.x}" y="${n.y + 4}" fill="${DEFAULT_PALETTE.blockLabel}" font-size="13" text-anchor="middle" font-family="sans-serif">${esc(n.label)}</text>`,
      );
      continue;
    }
    if (isZone(n)) {
      parts.push(
        `<rect x="${n.x - n.width / 2}" y="${n.y - n.height / 2}" width="${n.width}" height="${n.height}" rx="12" fill="${DEFAULT_PALETTE.accentFill}" stroke="${DEFAULT_PALETTE.blockLabel}"${spin}/>`,
        `<text x="${n.x}" y="${n.y}" fill="${DEFAULT_PALETTE.blockLabel}" font-size="13" text-anchor="middle" font-family="sans-serif">${esc(n.name)}</text>`,
        `<text x="${n.x}" y="${n.y + 18}" fill="${DEFAULT_PALETTE.blockLabel}" font-size="15" text-anchor="middle" font-family="monospace">${n.capacity}</text>`,
      );
      continue;
    }
    if (isSeat(n)) {
      const fill = seatFill(n, colours, themes);
      if (n.shape === "circle") {
        parts.push(
          `<ellipse cx="${n.x}" cy="${n.y}" rx="${n.width / 2}" ry="${n.height / 2}" fill="${fill}"${spin}/>`,
        );
      } else {
        const rx = n.shape === "rounded" ? Math.min(n.width, n.height) * 0.28 : 0;
        parts.push(
          `<rect x="${n.x - n.width / 2}" y="${n.y - n.height / 2}" width="${n.width}" height="${n.height}" rx="${rx}" fill="${fill}"${spin}/>`,
        );
      }
      if (options.labels) {
        parts.push(
          `<text x="${n.x}" y="${n.y + 3.5}" fill="${DEFAULT_PALETTE.onStage}" font-size="${Math.min(n.height * 0.5, 11)}" text-anchor="middle" font-family="monospace">${esc(n.column)}</text>`,
        );
      }
      continue;
    }
    if (isLabel(n) || isText(n)) {
      const size = isText(n) ? n.fontSize : 13;
      const colour = isText(n) ? n.color : DEFAULT_PALETTE.labelText;
      parts.push(
        `<text x="${n.x}" y="${n.y + size / 3}" fill="${colour}" font-size="${size}" text-anchor="middle" font-family="sans-serif"${spin}>${esc(n.text)}</text>`,
      );
    }
  }

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x} ${y} ${w} ${h}" width="${Math.round(w)}" height="${Math.round(h)}">`,
    `<title>${esc(doc.name)}</title>`,
    ...parts,
    `</svg>`,
  ].join("\n");
}

/**
 * The seat manifest: one row per sellable position.
 *
 * This is the artefact a ticketing system ingests, so it carries identity and
 * state rather than geometry — except x/y, which is what a seat picker needs to
 * draw the same map.
 */
export function toCsv(doc: SeatmapDocument): string {
  const owner = new Map<string, string>();
  for (const b of doc.blocks) {
    for (const id of b.nodeIds) if (!owner.has(id)) owner.set(id, b.name);
  }
  const categories = new Map((doc.categories ?? []).map((c) => [c.id, c]));
  // Prices resolve through the same chain the editor shows, so the manifest and
  // the panel can never quote different numbers for one seat.
  const prices = priceContext(doc);

  const rows: (string | number)[][] = [
    [
      "id",
      "block",
      "row",
      "seat",
      "label",
      "status",
      "category",
      "price",
      "priceSource",
      "accessible",
      "obstructed",
      "held",
      "killed",
      "x",
      "y",
    ],
  ];
  for (const n of doc.nodes) {
    if (!isSeat(n)) continue;
    const category = n.metadata.categoryId ? categories.get(n.metadata.categoryId) : undefined;
    const price = resolvePrice(n, prices);
    rows.push([
      n.id,
      owner.get(n.id) ?? "",
      n.row,
      n.column,
      n.label,
      n.status,
      category?.name ?? "",
      // An empty cell means unpriced; a zero means free. The two must not
      // collapse, or a free-entry venue reads as one nobody has priced.
      price.price ?? "",
      price.source === "none" ? "" : price.source,
      n.metadata.accessible ? "yes" : "",
      n.metadata.obstructed ? "yes" : "",
      n.metadata.held ? "yes" : "",
      n.metadata.killed ? "yes" : "",
      Math.round(n.x * 100) / 100,
      Math.round(n.y * 100) / 100,
    ]);
  }
  return rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n");
}

/**
 * Rasterise the SVG in the browser.
 *
 * Async because decoding an image is; rejects rather than resolving a blank
 * canvas, so a caller never silently saves an empty PNG.
 */
export async function toPng(svg: string, scale = 2): Promise<Blob> {
  const source = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  const img = new Image();
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error("Could not rasterise the map"));
    img.src = source;
  });

  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(img.width * scale));
  canvas.height = Math.max(1, Math.round(img.height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D context unavailable");
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("Could not encode PNG"))),
      "image/png",
    );
  });
}
