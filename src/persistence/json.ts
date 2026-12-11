import type {
  AnyNode,
  Block,
  Camera,
  LabelNode,
  SeatNode,
  SeatShape,
  SeatStatus,
  SeatmapDocument,
  TextNode,
  ImageNode,
  ZoneNode,
  FurnitureNode,
  FurnitureKind,
} from "../editor/models";
import { DOC_VERSION, defaultCamera, uid } from "../editor/models/factory";
import { MAX_ZOOM, MIN_ZOOM } from "../editor/engine/Camera";
import { adoptLegacyCategories } from "../editor/models/categories";
import {
  DEFAULT_BLOCK_LAYOUT,
  TITLE_POSITIONS,
  type BlockLayoutOverride,
  type LabelFormat,
  type TitlePosition,
} from "../editor/blocks/layout";
import { DEFAULT_NUMBERING } from "../editor/rows/numbering";
import type { SeatTheme } from "../editor/engine/blockTheme";
import { BANK_SHAPES, type BankShape } from "../editor/blocks/transform";
import type { RowsSpec } from "../editor/rows/spec";

const SEAT_SHAPES: SeatShape[] = ["circle", "square", "rounded", "rectangle", "custom"];
const SEAT_STATUS: SeatStatus[] = ["available", "locked", "sold", "disabled"];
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

type Raw = Record<string, unknown>;

const num = (v: unknown, d: number): number => (typeof v === "number" && isFinite(v) ? v : d);
const str = (v: unknown, d: string): string => (typeof v === "string" ? v : d);
const bool = (v: unknown, d: boolean): boolean => (typeof v === "boolean" ? v : d);

function baseNode(r: Raw): {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  locked: boolean;
  visible: boolean;
  zIndex: number;
} {
  return {
    id: str(r.id, uid("node")),
    x: num(r.x, 0),
    y: num(r.y, 0),
    // `scaleX`/`scaleY` were a second way to express size and were removed in
    // T2.9. An older file carrying them is folded into the extents, so it looks
    // identical on screen after import.
    width: num(r.width, 18) * num(r.scaleX, 1),
    height: num(r.height, 18) * num(r.scaleY, 1),
    rotation: num(r.rotation, 0),
    // `selected` used to be persisted; old files still carry it and it is
    // simply ignored — selection truth is the store's Set, never the document.
    locked: bool(r.locked, false),
    visible: bool(r.visible, true),
    zIndex: num(r.zIndex, 0),
  };
}

function migrateNode(r: Raw): AnyNode | null {
  const type = str(r.type, "seat");
  if (type === "seat") {
    const meta = (r.metadata ?? {}) as Raw;
    const shape = str(r.shape, "circle") as SeatShape;
    const status = str(r.status, "available") as SeatStatus;
    const seat: SeatNode = {
      ...baseNode(r),
      type: "seat",
      label: str(r.label, "S"),
      rowId: str(r.rowId, uid("row")),
      columnId: str(r.columnId, uid("col")),
      row: str(r.row, "A"),
      column: str(r.column, "1"),
      shape: SEAT_SHAPES.includes(shape) ? shape : "circle",
      svg: typeof r.svg === "string" ? r.svg : undefined,
      status: SEAT_STATUS.includes(status) ? status : "available",
      metadata: {
        accessible: bool(meta.accessible, false),
        category: typeof meta.category === "string" ? meta.category : undefined,
        categoryId: typeof meta.categoryId === "string" ? meta.categoryId : undefined,
        obstructed: meta.obstructed === true ? true : undefined,
        held: meta.held === true ? true : undefined,
        killed: meta.killed === true ? true : undefined,
        companionTo: typeof meta.companionTo === "string" ? meta.companionTo : undefined,
        theme: migrateSeatTheme(meta.theme),
        // A finite number, so an explicit 0 survives: a free seat and an
        // unpriced one are different facts.
        priceOverride:
          typeof meta.priceOverride === "number" && isFinite(meta.priceOverride)
            ? meta.priceOverride
            : undefined,
      },
    };
    return seat;
  }
  if (type === "label") {
    const kind = str(r.kind, "block");
    const label: LabelNode = {
      ...baseNode(r),
      type: "label",
      text: str(r.text, ""),
      kind: kind === "row" || kind === "column" ? kind : "block",
      refId: str(r.refId, ""),
    };
    return label;
  }
  if (type === "text") {
    const text: TextNode = {
      ...baseNode(r),
      type: "text",
      text: str(r.text, ""),
      fontSize: num(r.fontSize, 14),
      color: str(r.color, "#c7ced8"),
    };
    return text;
  }
  if (type === "zone") {
    const zone: ZoneNode = {
      ...baseNode(r),
      type: "zone",
      name: str(r.name, "Standing"),
      capacity: Math.max(0, Math.floor(num(r.capacity, 0))),
      categoryId: typeof r.categoryId === "string" ? r.categoryId : undefined,
      shape: ZONE_SHAPES.includes(str(r.shape, "roundedRectangle") as ZoneNode["shape"])
        ? (str(r.shape, "roundedRectangle") as ZoneNode["shape"])
        : "roundedRectangle",
    };
    return zone;
  }
  if (type === "furniture") {
    const kind = str(r.kind, "stage") as FurnitureKind;
    const furniture: FurnitureNode = {
      ...baseNode(r),
      type: "furniture",
      kind: FURNITURE_KINDS.includes(kind) ? kind : "stage",
      label: str(r.label, ""),
    };
    return furniture;
  }
  if (type === "image") {
    const image: ImageNode = {
      ...baseNode(r),
      type: "image",
      src: str(r.src, ""),
      opacity:
        typeof r.opacity === "number" && isFinite(r.opacity)
          ? Math.max(0, Math.min(1, r.opacity))
          : undefined,
    };
    // An image with no source is a hole in the document, not a node.
    return image.src ? image : null;
  }
  return null; // unknown/unsupported node types are dropped
}

function migrateBlock(r: Raw): Block {
  const style = (r.style ?? {}) as Raw;
  const layout = migrateBlockLayout(r.layout);
  const theme = migrateSeatTheme(r.seatTheme);
  const generation = migrateGeneration(r.generation);
  const shape = str(r.shape, "roundedRectangle") as Block["shape"];
  return {
    id: str(r.id, uid("block")),
    // An empty name is a deliberate state — "this block has no title" — so it
    // is preserved rather than replaced by a default.
    name: typeof r.name === "string" ? r.name : "Block",
    nodeIds: Array.isArray(r.nodeIds)
      ? (r.nodeIds.filter((x) => typeof x === "string") as string[])
      : [],
    shape: (["rectangle", "roundedRectangle", "circle", "polygon"] as Block["shape"][]).includes(
      shape,
    )
      ? shape
      : "roundedRectangle",
    x: num(r.x, 0),
    y: num(r.y, 0),
    width: num(r.width, 100),
    height: num(r.height, 100),
    rotation: num(r.rotation, 0),
    locked: bool(r.locked, false),
    visible: bool(r.visible, true),
    zIndex: num(r.zIndex, 0),
    style: { border: str(style.border, "#4c9aff"), fill: str(style.fill, "rgba(76,154,255,0.06)") },
    ...(layout ? { layout } : {}),
    ...(theme ? { seatTheme: theme } : {}),
    ...(typeof r.priceId === "string" ? { priceId: r.priceId } : {}),
    ...(generation ? { generation } : {}),
  };
}

/**
 * The recipe a generated bank keeps, or nothing.
 *
 * Absent for a block of hand-placed seats, which is also how the panel knows
 * not to offer row counts for one — so an unrecognisable value must come back
 * as absent rather than as a half-built spec that promises a reshape it cannot
 * deliver.
 */
function migrateGeneration(r: unknown): RowsSpec | undefined {
  if (!r || typeof r !== "object") return undefined;
  const g = r as Raw;
  const rows = num(g.rows, 0);
  const seatsPerRow = num(g.seatsPerRow, 0);
  if (rows < 1 || seatsPerRow < 1) return undefined;
  const shape = str(g.shape, "");
  return {
    rows,
    seatsPerRow,
    x: num(g.x, 0),
    y: num(g.y, 0),
    seatSpacing: num(g.seatSpacing, 26),
    rowSpacing: num(g.rowSpacing, 30),
    sagitta: num(g.sagitta, 0),
    stagger: bool(g.stagger, false),
    faceCentre: bool(g.faceCentre, false),
    ...(typeof g.name === "string" ? { name: g.name } : {}),
    ...(BANK_SHAPES.includes(shape as BankShape) ? { shape: shape as BankShape } : {}),
    ...(bool(g.flipH, false) ? { flipH: true } : {}),
    ...(bool(g.flipV, false) ? { flipV: true } : {}),
  };
}

/**
 * A seat style, or nothing.
 *
 * Every field optional and absent-means-inherit, the same shape as the block
 * layout: filling in defaults would freeze a block against later changes to the
 * document's house style.
 */
function migrateSeatTheme(r: unknown): SeatTheme | undefined {
  if (!r || typeof r !== "object") return undefined;
  const t = r as Raw;
  const out: SeatTheme = {};
  if (typeof t.fill === "string") out.fill = t.fill;
  if (typeof t.border === "string") out.border = t.border;
  if (typeof t.outline === "string") out.outline = t.outline;
  if (typeof t.textColor === "string") out.textColor = t.textColor;
  if (typeof t.borderWidth === "number" && isFinite(t.borderWidth)) {
    out.borderWidth = t.borderWidth;
  }
  if (typeof t.fontSize === "number" && isFinite(t.fontSize)) out.fontSize = t.fontSize;
  return Object.keys(out).length ? out : undefined;
}

/**
 * A block's presentation, or nothing.
 *
 * Absent stays absent rather than being filled in with the defaults: a block
 * that never overrode anything must keep inheriting, so that changing the
 * document default still moves it. Each group is likewise only emitted when the
 * file actually carried it.
 */
function migrateBlockLayout(r: unknown): BlockLayoutOverride | undefined {
  if (!r || typeof r !== "object") return undefined;
  const raw = r as Raw;
  const out: BlockLayoutOverride = {};

  if (raw.padding && typeof raw.padding === "object") {
    const p = raw.padding as Raw;
    out.padding = {
      top: num(p.top, 0),
      right: num(p.right, 0),
      bottom: num(p.bottom, 0),
      left: num(p.left, 0),
    };
  }
  if (raw.title && typeof raw.title === "object") {
    const t = raw.title as Raw;
    const position = str(t.position, DEFAULT_BLOCK_LAYOUT.title.position) as TitlePosition;
    out.title = {
      visible: bool(t.visible, DEFAULT_BLOCK_LAYOUT.title.visible),
      position: TITLE_POSITIONS.includes(position) ? position : DEFAULT_BLOCK_LAYOUT.title.position,
      fontSize: num(t.fontSize, DEFAULT_BLOCK_LAYOUT.title.fontSize),
      offset: num(t.offset, 0),
    };
  }
  if (raw.rowLabels && typeof raw.rowLabels === "object") {
    const l = raw.rowLabels as Raw;
    const side = str(l.side, "left");
    out.rowLabels = {
      visible: bool(l.visible, false),
      side: side === "right" || side === "both" ? side : "left",
      fontSize: num(l.fontSize, DEFAULT_BLOCK_LAYOUT.rowLabels.fontSize),
      format: migrateFormat(l.format),
    };
  }
  if (raw.columnLabels && typeof raw.columnLabels === "object") {
    const l = raw.columnLabels as Raw;
    const side = str(l.side, "top");
    out.columnLabels = {
      visible: bool(l.visible, false),
      side: side === "bottom" || side === "both" ? side : "top",
      fontSize: num(l.fontSize, DEFAULT_BLOCK_LAYOUT.columnLabels.fontSize),
      format: migrateFormat(l.format),
    };
  }
  if (raw.outline && typeof raw.outline === "object") {
    const o = raw.outline as Raw;
    out.outline = {
      visible: bool(o.visible, true),
      width: num(o.width, DEFAULT_BLOCK_LAYOUT.outline.width),
      dashed: bool(o.dashed, false),
    };
  }
  return Object.keys(out).length ? out : undefined;
}

/** A numbering rule, repaired against the engine's own vocabulary. */
function migrateFormat(r: unknown): LabelFormat {
  const base = { ...DEFAULT_NUMBERING };
  if (!r || typeof r !== "object") return base;
  const f = r as Raw;
  const mode = str(f.mode, base.mode);
  const parity = str(f.parity, base.parity);
  const direction = str(f.direction, base.direction);
  return {
    mode: mode === "alpha" || mode === "numeric" ? mode : base.mode,
    start: num(f.start, base.start),
    step: num(f.step, base.step),
    parity: parity === "odd" || parity === "even" || parity === "all" ? parity : base.parity,
    direction: direction === "rtl" ? "rtl" : "ltr",
    skip: Array.isArray(f.skip) ? (f.skip.filter((x) => typeof x === "string") as string[]) : [],
    prefix: str(f.prefix, ""),
    suffix: str(f.suffix, ""),
  };
}

function migrateCamera(r: unknown): Camera {
  if (r && typeof r === "object") {
    const c = r as Raw;
    const zoom = num(c.zoom, 1);
    return {
      x: num(c.x, 0),
      y: num(c.y, 0),
      // A zoom outside the camera's range would stick on load with no way back.
      zoom: Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom)),
    };
  }
  return defaultCamera();
}

/**
 * Schema upgrades, keyed by the version they upgrade *from*, applied in
 * sequence until the document reports the current version.
 *
 * Empty today — there has only ever been one schema. It exists so the first
 * real change has somewhere to go: `migrate()` used to overwrite `version`
 * unconditionally, which left no hook at all.
 */
const MIGRATIONS: Record<string, (raw: Raw) => Raw> = {
  /**
   * 1.0 to 1.1 — the M6 fields.
   *
   * Purely additive: floors, sections, block layout, seat themes and the three
   * levels of price are all optional, and every one of them means "inherit" or
   * "none" when absent. So there is nothing to rewrite — a 1.0 document is
   * already a valid 1.1 one, and stamping the version is the whole migration.
   *
   * The entry exists rather than being skipped because the *next* change may
   * not be additive, and a version chain with a hole in it cannot be walked.
   */
  "1.0": (raw) => ({ ...raw, version: "1.1" }),
};

function upgrade(raw: Raw): Raw {
  let current = raw;
  let version = str(current.version, DOC_VERSION);
  const seen = new Set<string>();
  while (version !== DOC_VERSION && MIGRATIONS[version] && !seen.has(version)) {
    seen.add(version); // a migration that fails to advance must not spin forever
    current = MIGRATIONS[version](current);
    version = str(current.version, DOC_VERSION);
  }
  return current;
}

/** Parse + validate + migrate arbitrary JSON into a valid document. Throws on
 *  structurally invalid input (not an object / not parseable). */
/** Give anything with an id we have already seen a fresh one. Two nodes sharing
 *  an id makes every id lookup ambiguous, and `idMaps()` would silently keep
 *  only one of them. */
function deduplicate<T extends { id: string }>(items: T[], prefix: string): T[] {
  const seen = new Set<string>();
  for (const item of items) {
    if (seen.has(item.id)) item.id = uid(prefix);
    seen.add(item.id);
  }
  return items;
}

export function migrate(input: Raw): SeatmapDocument {
  const raw = upgrade(input);
  const now = new Date().toISOString();
  const nodesRaw = Array.isArray(raw.nodes) ? (raw.nodes as Raw[]) : [];
  const blocksRaw = Array.isArray(raw.blocks) ? (raw.blocks as Raw[]) : [];
  const metadata = (raw.metadata ?? {}) as Raw;

  const nodes = deduplicate(
    nodesRaw.map(migrateNode).filter((n): n is AnyNode => n !== null),
    "node",
  );
  const blocks = deduplicate(blocksRaw.map(migrateBlock), "block");

  // Referential integrity: a block must not claim an id that resolves to
  // nothing. A dangling id surfaces later as a wrong count in the Layers panel
  // and as a block move that translates a node which is not there.
  const live = new Set(nodes.map((n) => n.id));
  for (const b of blocks) {
    const kept = b.nodeIds.filter((id) => live.has(id));
    if (kept.length !== b.nodeIds.length) b.nodeIds = kept;
  }

  // A node belongs to at most one block. Where a file claims otherwise the
  // first block in document order keeps it; the rest let go.
  const claimed = new Set<string>();
  for (const b of blocks) {
    const mine = b.nodeIds.filter((id) => !claimed.has(id));
    if (mine.length !== b.nodeIds.length) b.nodeIds = mine;
    for (const id of mine) claimed.add(id);
  }

  const doc: SeatmapDocument = {
    version: DOC_VERSION,
    name: str(raw.name, "Imported Venue"),
    nodes,
    blocks,
    camera: migrateCamera(raw.camera),
    metadata: {
      createdAt: str(metadata.createdAt, now),
      updatedAt: now,
    },
  };

  const categories = Array.isArray(raw.categories) ? (raw.categories as Raw[]) : [];
  if (categories.length) {
    doc.categories = categories.map((c) => ({
      id: str(c.id, uid("cat")),
      name: str(c.name, "Category"),
      color: str(c.color, "#4c9aff"),
      price: typeof c.price === "number" && isFinite(c.price) ? c.price : undefined,
    }));
  }
  // Free-text categories become real ones on the way in (T4.5). A document that
  // has never seen this build carries only the old field.
  adoptLegacyCategories(doc);

  // The document-level defaults every block inherits from. Absent stays absent,
  // the same rule the per-block versions follow.
  const docLayout = migrateBlockLayout(raw.blockLayout);
  if (docLayout) doc.blockLayout = docLayout;
  const docTheme = migrateSeatTheme(raw.seatTheme);
  if (docTheme) doc.seatTheme = docTheme;

  migrateStructure(raw, doc, blocks);

  // A categoryId pointing at nothing is the same class of bug as a dangling
  // nodeId, and just as invisible until a legend renders blank.
  const known = new Set((doc.categories ?? []).map((c) => c.id));
  for (const n of doc.nodes) {
    if (n.type === "seat" && n.metadata.categoryId && !known.has(n.metadata.categoryId)) {
      n.metadata.categoryId = undefined;
    }
  }
  // A block or section priced at a tier that no longer exists, likewise.
  for (const b of doc.blocks) if (b.priceId && !known.has(b.priceId)) delete b.priceId;
  for (const s of doc.sections ?? []) if (s.priceId && !known.has(s.priceId)) delete s.priceId;
  return doc;
}

/**
 * Floors and sections, with the same referential repairs the rest of the
 * contract performs.
 *
 * A section pointing at a deleted block, or at a floor nothing defines, is the
 * same class of bug as a dangling `nodeId`: silent until a panel renders a
 * count that is wrong. Both are pruned rather than trusted, and the
 * single-parent rule is applied the same way blocks apply theirs — the first
 * claimant in document order keeps it.
 */
function migrateStructure(raw: Raw, doc: SeatmapDocument, blocks: Block[]): void {
  const floorsRaw = Array.isArray(raw.floors) ? (raw.floors as Raw[]) : [];
  const sectionsRaw = Array.isArray(raw.sections) ? (raw.sections as Raw[]) : [];
  if (!floorsRaw.length && !sectionsRaw.length) return;

  const floors = deduplicate(
    floorsRaw.map((f, i) => ({
      id: str(f.id, uid("floor")),
      name: str(f.name, "Floor"),
      level: num(f.level, i),
    })),
    "floor",
  );

  const knownFloors = new Set(floors.map((f) => f.id));
  const liveBlocks = new Set(blocks.map((b) => b.id));
  const claimed = new Set<string>();

  const sections = deduplicate(
    sectionsRaw.map((sec) => {
      const floorId = typeof sec.floorId === "string" ? sec.floorId : undefined;
      const ids = Array.isArray(sec.blockIds)
        ? (sec.blockIds.filter((x) => typeof x === "string") as string[])
        : [];
      const mine = ids.filter((id) => liveBlocks.has(id) && !claimed.has(id));
      for (const id of mine) claimed.add(id);
      return {
        id: str(sec.id, uid("section")),
        name: str(sec.name, "Section"),
        blockIds: mine,
        ...(migrateSeatTheme(sec.seatTheme) ? { seatTheme: migrateSeatTheme(sec.seatTheme) } : {}),
        ...(typeof sec.priceId === "string" ? { priceId: sec.priceId } : {}),
        ...(floorId && knownFloors.has(floorId) ? { floorId } : {}),
      };
    }),
    "section",
  );

  if (floors.length) doc.floors = floors;
  if (sections.length) doc.sections = sections;
}

export function serialize(doc: SeatmapDocument): string {
  return JSON.stringify(doc, null, 2);
}

export function deserialize(text: string): SeatmapDocument {
  const parsed: unknown = JSON.parse(text);
  if (!parsed || typeof parsed !== "object") throw new Error("Invalid seatmap: not an object");
  return migrate(parsed as Raw);
}
