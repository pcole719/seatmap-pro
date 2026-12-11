import type { Category } from "../editor/models/categories";
import type { VenueFloor, VenueSection } from "../editor/models/venue";
import type { BlockLayoutOverride } from "../editor/blocks/layout";
import type { SeatTheme } from "../editor/engine/blockTheme";
import type {
  AnyNode,
  Block,
  FurnitureKind,
  FurnitureNode,
  ZoneNode,
  ImageNode,
  LabelNode,
  SeatNode,
  SeatShape,
  SeatStatus,
  SeatmapDocument,
  TextNode,
} from "../editor/models";
import { DOC_VERSION } from "../editor/models/factory";
import { migrate } from "./json";
import { packColumn, readColumn, type Column } from "./columns";

/**
 * The compact on-disk form, for local storage only.
 *
 * `json.ts` stays the interchange contract: what Export writes and Import
 * accepts is the plain, readable document, and that must not change shape for a
 * storage optimisation. This format exists because a 10,000-seat venue is
 * several megabytes of that against a ~5 MB localStorage quota, and `safeSet`
 * swallowed the failure — which is how work disappeared without a trace.
 *
 * Two ideas do most of the work: columns (see `columns.ts`), and not storing
 * what can be derived. A seat's `label` is almost always `row + column`, so it
 * is written only when a rename made it something else.
 */

const FORMAT = 1;

const SHAPES: SeatShape[] = ["circle", "square", "rounded", "rectangle", "custom"];
const STATUSES: SeatStatus[] = ["available", "locked", "sold", "disabled"];
const KINDS: LabelNode["kind"][] = ["row", "column", "block"];
const TYPES: AnyNode["type"][] = ["seat", "label", "text", "image", "zone", "furniture"];
const ZONE_SHAPES: ZoneNode["shape"][] = ["rectangle", "roundedRectangle", "circle"];
const FURNITURE_KINDS: FurnitureKind[] = [
  "stage",
  "aisle",
  "stairs",
  "entrance",
  "exit",
  "barrier",
  "restroom",
  "bar",
];

/** Boolean seat state, packed into one small integer per node. */
const F_LOCKED = 1;
const F_VISIBLE = 2;
const F_ACCESSIBLE = 4;
const F_OBSTRUCTED = 8;
const F_HELD = 16;
const F_KILLED = 32;

interface BaseColumns {
  id: Column<string>;
  x: Column<number>;
  y: Column<number>;
  w: Column<number>;
  h: Column<number>;
  rot: Column<number>;
  z: Column<number>;
  flags: Column<number>;
}

interface SeatColumns extends BaseColumns {
  rowId: Column<string>;
  colId: Column<string>;
  row: Column<string>;
  col: Column<string>;
  shape: Column<number>;
  status: Column<number>;
  /** Empty string means "derived from row + column". */
  label: Column<string>;
  category: Column<string>;
  categoryId: Column<string>;
  companionTo: Column<string>;
  svg: Column<string>;
  /**
   * Per-seat price overrides, as a column.
   *
   * `NaN` stands for "no override", because zero is a real price: a free seat
   * and an unpriced seat are different facts and a sentinel of 0 would merge
   * them. Columnar because in a venue that uses overrides at all there is one
   * per seat.
   */
  priceOverride: Column<number>;
  /**
   * Per-seat style overrides, as JSON text.
   *
   * A column of strings rather than one per field: overrides are rare, and the
   * column encoder dictionary-compresses repeats, so a hundred seats sharing
   * one override cost one entry rather than six columns of mostly-empty data.
   */
  theme: Column<string>;
}

interface LabelColumns extends BaseColumns {
  text: Column<string>;
  kind: Column<number>;
  refId: Column<string>;
}

interface TextColumns extends BaseColumns {
  text: Column<string>;
  size: Column<number>;
  color: Column<string>;
}

interface ImageColumns extends BaseColumns {
  src: Column<string>;
  opacity: Column<number>;
}

interface ZoneColumns extends BaseColumns {
  name: Column<string>;
  capacity: Column<number>;
  categoryId: Column<string>;
  shape: Column<number>;
}

interface FurnitureColumns extends BaseColumns {
  kind: Column<number>;
  label: Column<string>;
}

interface CompactDocument {
  f: typeof FORMAT;
  v: string;
  name: string;
  camera: [number, number, number];
  created: string;
  updated: string;
  counts: [number, number, number, number, number, number];
  /** Node type per position in document order, so the round trip preserves it.
   *  Order is the draw-order fallback and the index a delete/undo splices back
   *  into, so regrouping by type would be a real change, not a formatting one. */
  order: Column<number>;
  seats?: SeatColumns;
  labels?: LabelColumns;
  texts?: TextColumns;
  images?: ImageColumns;
  zones?: ZoneColumns;
  furniture?: FurnitureColumns;
  blocks: Block[];
  /** Small enough to keep verbatim; a venue has tiers, not thousands of them. */
  categories?: Category[];
  /** Likewise: a venue has a handful of floors and sections, not a column's
   *  worth. Columnar packing pays off per seat, not per section. */
  floors?: VenueFloor[];
  sections?: VenueSection[];
  blockLayout?: BlockLayoutOverride;
  seatTheme?: SeatTheme;
}

const flagsOf = (n: AnyNode): number => {
  let f = (n.locked ? F_LOCKED : 0) | (n.visible ? F_VISIBLE : 0);
  if (n.type === "seat") {
    const m = n.metadata;
    if (m.accessible) f |= F_ACCESSIBLE;
    if (m.obstructed) f |= F_OBSTRUCTED;
    if (m.held) f |= F_HELD;
    if (m.killed) f |= F_KILLED;
  }
  return f;
};

function packBase(nodes: readonly AnyNode[]): BaseColumns {
  return {
    id: packColumn(nodes.map((n) => n.id)),
    x: packColumn(nodes.map((n) => n.x)),
    y: packColumn(nodes.map((n) => n.y)),
    w: packColumn(nodes.map((n) => n.width)),
    h: packColumn(nodes.map((n) => n.height)),
    rot: packColumn(nodes.map((n) => n.rotation)),
    z: packColumn(nodes.map((n) => n.zIndex)),
    flags: packColumn(nodes.map(flagsOf)),
  };
}

interface BaseValues {
  id: string[];
  x: number[];
  y: number[];
  w: number[];
  h: number[];
  rot: number[];
  z: number[];
  flags: number[];
}

function readBase(c: BaseColumns, n: number): BaseValues {
  return {
    id: readColumn(c.id, n, ""),
    x: readColumn(c.x, n, 0),
    y: readColumn(c.y, n, 0),
    w: readColumn(c.w, n, 18),
    h: readColumn(c.h, n, 18),
    rot: readColumn(c.rot, n, 0),
    z: readColumn(c.z, n, 0),
    flags: readColumn(c.flags, n, F_VISIBLE),
  };
}

export function encodeCompact(doc: SeatmapDocument): string {
  const seats = doc.nodes.filter((n): n is SeatNode => n.type === "seat");
  const labels = doc.nodes.filter((n): n is LabelNode => n.type === "label");
  const texts = doc.nodes.filter((n): n is TextNode => n.type === "text");
  const images = doc.nodes.filter((n): n is ImageNode => n.type === "image");
  const zones = doc.nodes.filter((n): n is ZoneNode => n.type === "zone");
  const furniture = doc.nodes.filter((n): n is FurnitureNode => n.type === "furniture");

  const out: CompactDocument = {
    f: FORMAT,
    v: doc.version,
    name: doc.name,
    camera: [doc.camera.x, doc.camera.y, doc.camera.zoom],
    created: doc.metadata.createdAt,
    updated: doc.metadata.updatedAt,
    counts: [
      seats.length,
      labels.length,
      texts.length,
      images.length,
      zones.length,
      furniture.length,
    ],
    order: packColumn(doc.nodes.map((n) => TYPES.indexOf(n.type))),
    blocks: doc.blocks,
  };
  if (doc.categories?.length) out.categories = doc.categories;
  if (doc.floors?.length) out.floors = doc.floors;
  if (doc.sections?.length) out.sections = doc.sections;
  if (doc.blockLayout) out.blockLayout = doc.blockLayout;
  if (doc.seatTheme) out.seatTheme = doc.seatTheme;

  if (seats.length) {
    out.seats = {
      ...packBase(seats),
      rowId: packColumn(seats.map((s) => s.rowId)),
      colId: packColumn(seats.map((s) => s.columnId)),
      row: packColumn(seats.map((s) => s.row)),
      col: packColumn(seats.map((s) => s.column)),
      shape: packColumn(seats.map((s) => SHAPES.indexOf(s.shape))),
      status: packColumn(seats.map((s) => STATUSES.indexOf(s.status))),
      // Derivable in the overwhelming majority of cases; only renames cost bytes.
      label: packColumn(seats.map((s) => (s.label === s.row + s.column ? "" : s.label))),
      category: packColumn(seats.map((s) => s.metadata.category ?? "")),
      categoryId: packColumn(seats.map((s) => s.metadata.categoryId ?? "")),
      companionTo: packColumn(seats.map((s) => s.metadata.companionTo ?? "")),
      priceOverride: packColumn(seats.map((s) => s.metadata.priceOverride ?? NaN)),
      theme: packColumn(
        seats.map((s) => (s.metadata.theme ? JSON.stringify(s.metadata.theme) : "")),
      ),
      svg: packColumn(seats.map((s) => s.svg ?? "")),
    };
  }
  if (labels.length) {
    out.labels = {
      ...packBase(labels),
      text: packColumn(labels.map((l) => l.text)),
      kind: packColumn(labels.map((l) => KINDS.indexOf(l.kind))),
      refId: packColumn(labels.map((l) => l.refId)),
    };
  }
  if (texts.length) {
    out.texts = {
      ...packBase(texts),
      text: packColumn(texts.map((t) => t.text)),
      size: packColumn(texts.map((t) => t.fontSize)),
      color: packColumn(texts.map((t) => t.color)),
    };
  }
  if (images.length) {
    out.images = {
      ...packBase(images),
      src: packColumn(images.map((i) => i.src)),
      opacity: packColumn(images.map((i) => i.opacity ?? 1)),
    };
  }
  if (zones.length) {
    out.zones = {
      ...packBase(zones),
      name: packColumn(zones.map((zn) => zn.name)),
      capacity: packColumn(zones.map((zn) => zn.capacity)),
      categoryId: packColumn(zones.map((zn) => zn.categoryId ?? "")),
      shape: packColumn(zones.map((zn) => ZONE_SHAPES.indexOf(zn.shape))),
    };
  }
  if (furniture.length) {
    out.furniture = {
      ...packBase(furniture),
      kind: packColumn(furniture.map((f) => FURNITURE_KINDS.indexOf(f.kind))),
      label: packColumn(furniture.map((f) => f.label)),
    };
  }
  return JSON.stringify(out);
}

/**
 * Read the compact form back.
 *
 * Anything that is not a recognised compact envelope is handed to `migrate()`,
 * so a plain document — an older autosave, or an export someone pasted in —
 * still loads.
 */
/** A stored seat style, or nothing. Storage is ours, but a corrupted cell must
 *  still not take the whole document down with it. */
function parseTheme(json: string): SeatTheme | undefined {
  if (!json) return undefined;
  try {
    const parsed: unknown = JSON.parse(json);
    return parsed && typeof parsed === "object" ? (parsed as SeatTheme) : undefined;
  } catch {
    return undefined;
  }
}

export function decodeCompact(text: string): SeatmapDocument {
  const parsed: unknown = JSON.parse(text);
  if (!parsed || typeof parsed !== "object") throw new Error("Invalid seatmap: not an object");

  const raw = parsed as Record<string, unknown>;
  if (raw.f !== FORMAT) return migrate(raw);

  const c = parsed as CompactDocument;
  const [nSeats, nLabels, nTexts, nImages, nZones = 0, nFurniture = 0] = c.counts;
  const byType: AnyNode[][] = [[], [], [], [], [], []];

  if (c.seats && nSeats) {
    const b = readBase(c.seats, nSeats);
    const rowId = readColumn(c.seats.rowId, nSeats, "");
    const colId = readColumn(c.seats.colId, nSeats, "");
    const row = readColumn(c.seats.row, nSeats, "");
    const col = readColumn(c.seats.col, nSeats, "");
    const shape = readColumn(c.seats.shape, nSeats, 0);
    const status = readColumn(c.seats.status, nSeats, 0);
    const label = readColumn(c.seats.label, nSeats, "");
    const category = readColumn(c.seats.category, nSeats, "");
    const categoryId = readColumn(c.seats.categoryId, nSeats, "");
    const companionTo = readColumn(c.seats.companionTo, nSeats, "");
    const priceOverride = readColumn(c.seats.priceOverride ?? [], nSeats, NaN);
    const themeJson = readColumn(c.seats.theme ?? [], nSeats, "");
    const svg = readColumn(c.seats.svg, nSeats, "");
    for (let i = 0; i < nSeats; i++) {
      const seat: SeatNode = {
        id: b.id[i],
        type: "seat",
        x: b.x[i],
        y: b.y[i],
        width: b.w[i],
        height: b.h[i],
        rotation: b.rot[i],
        locked: (b.flags[i] & F_LOCKED) !== 0,
        visible: (b.flags[i] & F_VISIBLE) !== 0,
        zIndex: b.z[i],
        label: label[i] || row[i] + col[i],
        rowId: rowId[i],
        columnId: colId[i],
        row: row[i],
        column: col[i],
        shape: SHAPES[shape[i]] ?? "circle",
        status: STATUSES[status[i]] ?? "available",
        metadata: {
          accessible: (b.flags[i] & F_ACCESSIBLE) !== 0,
          category: category[i] || undefined,
          categoryId: categoryId[i] || undefined,
          obstructed: (b.flags[i] & F_OBSTRUCTED) !== 0 || undefined,
          held: (b.flags[i] & F_HELD) !== 0 || undefined,
          killed: (b.flags[i] & F_KILLED) !== 0 || undefined,
          companionTo: companionTo[i] || undefined,
          priceOverride: Number.isFinite(priceOverride[i]) ? priceOverride[i] : undefined,
          theme: parseTheme(themeJson[i]),
        },
      };
      if (svg[i]) seat.svg = svg[i];
      byType[0].push(seat);
    }
  }

  if (c.labels && nLabels) {
    const b = readBase(c.labels, nLabels);
    const text = readColumn(c.labels.text, nLabels, "");
    const kind = readColumn(c.labels.kind, nLabels, 2);
    const refId = readColumn(c.labels.refId, nLabels, "");
    for (let i = 0; i < nLabels; i++) {
      byType[1].push({
        id: b.id[i],
        type: "label",
        x: b.x[i],
        y: b.y[i],
        width: b.w[i],
        height: b.h[i],
        rotation: b.rot[i],
        locked: (b.flags[i] & F_LOCKED) !== 0,
        visible: (b.flags[i] & F_VISIBLE) !== 0,
        zIndex: b.z[i],
        text: text[i],
        kind: KINDS[kind[i]] ?? "block",
        refId: refId[i],
      });
    }
  }

  if (c.texts && nTexts) {
    const b = readBase(c.texts, nTexts);
    const text = readColumn(c.texts.text, nTexts, "");
    const size = readColumn(c.texts.size, nTexts, 14);
    const color = readColumn(c.texts.color, nTexts, "#c7ced8");
    for (let i = 0; i < nTexts; i++) {
      byType[2].push({
        id: b.id[i],
        type: "text",
        x: b.x[i],
        y: b.y[i],
        width: b.w[i],
        height: b.h[i],
        rotation: b.rot[i],
        locked: (b.flags[i] & F_LOCKED) !== 0,
        visible: (b.flags[i] & F_VISIBLE) !== 0,
        zIndex: b.z[i],
        text: text[i],
        fontSize: size[i],
        color: color[i],
      });
    }
  }

  if (c.images && nImages) {
    const b = readBase(c.images, nImages);
    const src = readColumn(c.images.src, nImages, "");
    const opacity = readColumn(c.images.opacity, nImages, 1);
    for (let i = 0; i < nImages; i++) {
      byType[3].push({
        id: b.id[i],
        type: "image",
        x: b.x[i],
        y: b.y[i],
        width: b.w[i],
        height: b.h[i],
        rotation: b.rot[i],
        locked: (b.flags[i] & F_LOCKED) !== 0,
        visible: (b.flags[i] & F_VISIBLE) !== 0,
        zIndex: b.z[i],
        src: src[i],
        opacity: opacity[i],
      });
    }
  }

  if (c.zones && nZones) {
    const b = readBase(c.zones, nZones);
    const name = readColumn(c.zones.name, nZones, "Standing");
    const capacity = readColumn(c.zones.capacity, nZones, 0);
    const categoryId = readColumn(c.zones.categoryId, nZones, "");
    const shape = readColumn(c.zones.shape, nZones, 1);
    for (let i = 0; i < nZones; i++) {
      byType[4].push({
        id: b.id[i],
        type: "zone",
        x: b.x[i],
        y: b.y[i],
        width: b.w[i],
        height: b.h[i],
        rotation: b.rot[i],
        locked: (b.flags[i] & F_LOCKED) !== 0,
        visible: (b.flags[i] & F_VISIBLE) !== 0,
        zIndex: b.z[i],
        name: name[i],
        capacity: capacity[i],
        categoryId: categoryId[i] || undefined,
        shape: ZONE_SHAPES[shape[i]] ?? "roundedRectangle",
      });
    }
  }

  if (c.furniture && nFurniture) {
    const b = readBase(c.furniture, nFurniture);
    const kind = readColumn(c.furniture.kind, nFurniture, 0);
    const label = readColumn(c.furniture.label, nFurniture, "");
    for (let i = 0; i < nFurniture; i++) {
      byType[5].push({
        id: b.id[i],
        type: "furniture",
        x: b.x[i],
        y: b.y[i],
        width: b.w[i],
        height: b.h[i],
        rotation: b.rot[i],
        locked: (b.flags[i] & F_LOCKED) !== 0,
        visible: (b.flags[i] & F_VISIBLE) !== 0,
        zIndex: b.z[i],
        kind: FURNITURE_KINDS[kind[i]] ?? "stage",
        label: label[i],
      });
    }
  }

  // Re-interleave into the original document order.
  const total = nSeats + nLabels + nTexts + nImages + nZones + nFurniture;
  const types = readColumn(c.order, total, 0);
  const cursor = [0, 0, 0, 0, 0, 0];
  const ordered: AnyNode[] = [];
  for (let i = 0; i < total; i++) {
    const t = types[i] ?? 0;
    const node = byType[t]?.[cursor[t]];
    if (node) {
      cursor[t] += 1;
      ordered.push(node);
    }
  }

  return {
    version: c.v || DOC_VERSION,
    name: c.name,
    nodes: ordered,
    blocks: c.blocks ?? [],
    ...(c.categories?.length ? { categories: c.categories } : {}),
    ...(c.floors?.length ? { floors: c.floors } : {}),
    ...(c.sections?.length ? { sections: c.sections } : {}),
    ...(c.blockLayout ? { blockLayout: c.blockLayout } : {}),
    ...(c.seatTheme ? { seatTheme: c.seatTheme } : {}),
    camera: { x: c.camera[0], y: c.camera[1], zoom: c.camera[2] },
    metadata: { createdAt: c.created, updatedAt: c.updated },
  };
}
