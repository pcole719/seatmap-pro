/**
 * Domain models for the seatmap editor.
 *
 * Convention: a node's (x, y) is its CENTER in world space; width/height are the
 * full extents; rotation is radians about the center. Extents are the single
 * representation of size — there is no separate scale factor, because two ways
 * to express the same thing is one way too many. This makes rotate/scale about
 * center trivial and keeps seats (points) and blocks (rects) uniform.
 *
 * Nothing here imports React or canvas — the whole document is serializable JSON.
 */

/** Blocks are not nodes — they live in `SeatmapDocument.blocks` and have their
 *  own interface. "block" was in this union with nothing implementing it. */
import type { Category } from "./categories";
import type { BlockLayoutOverride } from "../blocks/layout";
import type { VenueFloor, VenueSection } from "./venue";
import type { RowsSpec } from "../rows/spec";
import type { SeatTheme } from "../engine/blockTheme";

export type NodeType = "seat" | "label" | "text" | "image" | "zone" | "furniture";

export interface CanvasNode {
  id: string;
  type: NodeType;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  locked: boolean;
  visible: boolean;
  zIndex: number;
}

export type SeatShape = "circle" | "square" | "rounded" | "rectangle" | "custom";
export type SeatStatus = "available" | "locked" | "sold" | "disabled";

export interface SeatMetadata {
  accessible: boolean;
  /** Free text, superseded by `categoryId`. Kept so older files still import. */
  category?: string;
  /** References `SeatmapDocument.categories`. */
  categoryId?: string;
  /** A pillar or overhang blocks the view of the stage. */
  obstructed?: boolean;
  /** Held back from sale — a house seat, or a temporary hold. */
  held?: boolean;
  /** The seat exists in the room but is not sellable at all. */
  killed?: boolean;
  /** Paired with a wheelchair space; sold together. */
  companionTo?: string;
  /** This one seat's look, overriding its block's (T6.6). */
  theme?: SeatTheme;
  /**
   * A price for this seat alone, in the venue's currency (T6.7).
   *
   * A number rather than a tier: inventing a tier per exception — a box, a
   * restricted view — is how a price list grows to two hundred rows.
   */
  priceOverride?: number;
}

export interface SeatNode extends CanvasNode {
  type: "seat";
  label: string;
  rowId: string;
  columnId: string;
  /** Human-facing row/column names (e.g. "A", "12"). */
  row: string;
  column: string;
  shape: SeatShape;
  svg?: string;
  status: SeatStatus;
  metadata: SeatMetadata;
}

export type LabelKind = "row" | "column" | "block";

export interface LabelNode extends CanvasNode {
  type: "label";
  text: string;
  kind: LabelKind;
  /** id of the row/column/block this label is attached to. */
  refId: string;
}

export interface TextNode extends CanvasNode {
  type: "text";
  text: string;
  fontSize: number;
  color: string;
}

export interface ImageNode extends CanvasNode {
  type: "image";
  /** A data: URI or a URL the browser can load. */
  src: string;
  /** 0–1. A traced floorplan sits back so the seating reads on top of it. */
  opacity?: number;
}

/**
 * General admission: a region with a headcount instead of individual seats.
 *
 * Standing areas, lawns and boxes are sold by capacity, not by seat. Modelling
 * them as a thousand invisible seats would be a lie about the room and would
 * cost a thousand nodes to draw.
 */
export interface ZoneNode extends CanvasNode {
  type: "zone";
  name: string;
  /** How many people the area holds. */
  capacity: number;
  categoryId?: string;
  shape: "rectangle" | "roundedRectangle" | "circle";
}

/** Everything in the room that is not sold: the map's context. */
export type FurnitureKind =
  "stage" | "aisle" | "stairs" | "entrance" | "exit" | "barrier" | "restroom" | "bar";

export interface FurnitureNode extends CanvasNode {
  type: "furniture";
  kind: FurnitureKind;
  label: string;
}

export type AnyNode = SeatNode | LabelNode | TextNode | ImageNode | ZoneNode | FurnitureNode;

export type BlockShape = "rectangle" | "roundedRectangle" | "circle" | "polygon";

export interface BlockStyle {
  border: string;
  fill: string;
}

export interface Block {
  id: string;
  name: string;
  nodeIds: string[];
  shape: BlockShape;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  locked: boolean;
  visible: boolean;
  zIndex: number;
  style: BlockStyle;
  /** Optional polygon points (world) when shape === "polygon". */
  points?: Point[];
  /** What this block overrides. Absent = the document's default throughout. */
  layout?: BlockLayoutOverride;
  /**
   * The recipe that produced this block's seating, if it was generated.
   *
   * Kept so the bank can be resized rather than rebuilt — see
   * `rows/reconcile.ts`. Absent on a block of hand-placed seats, which is also
   * how the panel knows not to offer row counts for one.
   */
  generation?: RowsSpec;
  /** How this block's seats are drawn. Absent = inherited. */
  seatTheme?: SeatTheme;
  /** The tier this whole block is priced at. References `doc.categories`. */
  priceId?: string;
}

export interface Camera {
  x: number;
  y: number;
  zoom: number;
}

export interface SeatmapDocument {
  version: string;
  name: string;
  blocks: Block[];
  nodes: AnyNode[];
  /** Price tiers. Optional so older documents stay valid. */
  categories?: Category[];
  /** Presentation every block inherits unless it overrides it. */
  blockLayout?: BlockLayoutOverride;
  /** House style every seat inherits unless something nearer overrides it. */
  seatTheme?: SeatTheme;
  /** Venue structure. Grouping metadata over blocks, never geometry. */
  floors?: VenueFloor[];
  sections?: VenueSection[];
  camera: Camera;
  metadata: {
    createdAt: string;
    updatedAt: string;
  };
}

export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/* ------------------------------- tools -------------------------------- */

export type ToolId = "select" | "pan" | "seat" | "block" | "row";

/* ---------------------------- shortcuts ------------------------------- */

export type ShortcutAction =
  | "nudgeLeft"
  | "nudgeRight"
  | "nudgeUp"
  | "nudgeDown"
  | "panHold"
  | "selectAll"
  | "delete"
  | "copy"
  | "paste"
  | "duplicate"
  | "undo"
  | "redo"
  | "save"
  | "open"
  | "clearSelection"
  | "panMode"
  | "clearCanvas";

export interface Shortcut {
  key: string;
  ctrl?: boolean;
  shift?: boolean;
  alt?: boolean;
  action: ShortcutAction;
  /** Match whatever Shift is doing — for nudge, where Shift means a bigger step. */
  anyShift?: boolean;
  /** Also fire on keyup, through `ShortcutManager.onRelease`. */
  hold?: boolean;
}

/* --------------------------- alignment -------------------------------- */

export type NodeAlignmentName = "grid" | "roundedRectangle" | "circle";

export interface AlignmentStrategy {
  name: NodeAlignmentName;
  apply(nodes: SeatNode[], block: Block): SeatNode[];
}

export type BlockAlignOp =
  "left" | "right" | "top" | "bottom" | "centerH" | "centerV" | "distributeH" | "distributeV";

/* ---------------------------- commands -------------------------------- */

/**
 * What a command changed, so the store can skip work it does not need.
 *
 * Every field is optional and an absent scope means "assume everything", so a
 * command that declares nothing is still correct — just not optimised. Narrow
 * it only when you are sure: getting this wrong leaves a stale spatial index,
 * which shows up as clicks landing on nothing.
 */
export interface ChangeScope {
  /** The set of nodes or blocks changed — added, removed, or replaced. */
  membership?: boolean;
  /** Positions or extents changed. List the ids in `touched` when known. */
  geometry?: boolean;
  /** `zIndex` changed somewhere. */
  order?: boolean;
  /** Ids whose geometry moved. Without this a geometry change rebuilds fully. */
  touched?: readonly string[];
}

/** The safe default: rebuild everything. */
export const FULL_CHANGE: ChangeScope = { membership: true, geometry: true, order: true };

export interface Command {
  label: string;
  execute(): void;
  undo(): void;
  /** Optional optimisation hint; absent means `FULL_CHANGE`. */
  scope?: ChangeScope;
}

/* --------------------------- type guards ------------------------------ */

export const isSeat = (n: AnyNode): n is SeatNode => n.type === "seat";
export const isLabel = (n: AnyNode): n is LabelNode => n.type === "label";
export const isText = (n: AnyNode): n is TextNode => n.type === "text";
export const isImage = (n: AnyNode): n is ImageNode => n.type === "image";
export const isZone = (n: AnyNode): n is ZoneNode => n.type === "zone";
export const isFurniture = (n: AnyNode): n is FurnitureNode => n.type === "furniture";
