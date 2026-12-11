import type { StoreApi } from "zustand/vanilla";
import type {
  AnyNode,
  Block,
  BlockAlignOp,
  NodeAlignmentName,
  Point,
  SeatNode,
  SeatShape,
  SeatStatus,
  SeatmapDocument,
  ToolId,
  FurnitureKind,
} from "../editor/models";
import type { Camera } from "../editor/engine/Camera";
import type { SpatialIndex } from "../editor/engine/SpatialIndex";
import type { SelectionManager, HitResult } from "../editor/engine/SelectionManager";
import type { HistoryManager } from "../editor/engine/HistoryManager";
import type { EditorEvents } from "../editor/engine/events";
import type { PositionMap } from "../editor/commands";
import type { ClipboardContent } from "../editor/models/clone";
import type { RowsSpec } from "../editor/rows/spec";

// The spec moved to `editor/rows/spec.ts` when blocks started keeping it
// (T6.3). Re-exported so every existing importer keeps working.
export type { RowsSpec };

export type SelectMode = "replace" | "add" | "toggle";

export interface MoveContext {
  nodeIds: string[];
  blockIds: string[];
  before: PositionMap;
}

export interface Xf {
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
}
export type TransformSnapshot = Record<string, Xf>;
export interface TransformContext {
  nodeIds: string[];
  blockIds: string[];
  before: TransformSnapshot;
}

/**
 * What is selected, and how big the document is — derived once per change
 * instead of by every panel on every render.
 *
 * `PropertiesPanel`, `LayersPanel` and `ContextMenu` all used to run
 * `doc.nodes.filter(...)` in their render bodies, which is O(document) per panel
 * per render. Computed here it is O(selection), because `idMaps()` already
 * resolves an id without scanning.
 */
export interface SelectionSummary {
  total: number;
  nodes: number;
  blocks: number;
  seats: number;
  /** Set only when the selection is exactly one node and no blocks. */
  singleNode: AnyNode | null;
  /** Set only when the selection is exactly one block and no nodes. */
  singleBlock: Block | null;
}

export interface DocStats {
  nodes: number;
  seats: number;
  blocks: number;
}

export interface EditorState {
  doc: SeatmapDocument;
  selection: Set<string>;
  selectionSummary: SelectionSummary;
  stats: DocStats;
  activeTool: ToolId;
  rev: number;
  canUndo: boolean;
  canRedo: boolean;
  clipboard: ClipboardContent | null;
  labelsVisible: boolean;
  /**
   * Which floor is being looked at, or null for the whole venue.
   *
   * A lens, not a document field: it never ships in an export and never lands
   * in the undo stack. See `slices/structure.ts`.
   */
  activeFloorId: string | null;

  // selection
  setTool(tool: ToolId): void;
  select(ids: string[], mode: SelectMode): void;
  clearSelection(): void;
  selectAll(): void;

  // creation
  addSeatAt(x: number, y: number): void;
  generateGrid(
    rows: number,
    cols: number,
    gap: number,
    cx: number,
    cy: number,
    name?: string,
  ): void;
  createBlockFromSelection(name?: string): void;
  createBlockRect(x: number, y: number, width: number, height: number): void;
  /** Curved or straight seating, laid out along arc paths (T4.2 / T4.3). */
  generateRows(spec: RowsSpec): void;
  /** Seats along a dragged path. `sagitta` bows it; `spacing` sets the gap. */
  addRowAlong(start: Point, end: Point, spacing: number, sagitta?: number, rowName?: string): void;
  /** A general-admission area: capacity, not seats. */
  addZone(x: number, y: number, capacity?: number, name?: string): void;
  /** Stage, aisle, stairs and the rest — the room, not the inventory. */
  addFurniture(kind: FurnitureKind, x: number, y: number): void;
  /** Place a floorplan to trace over. Locked and sent to the back by default. */
  addUnderlay(src: string, width: number, height: number): void;
  /** Rescale an underlay so a known real-world span measures correctly. */
  calibrateUnderlay(id: string, measuredPx: number, realPx: number): void;
  /** Underlay opacity, 0-1. */
  setUnderlayOpacity(id: string, opacity: number): void;
  generateLabelsForBlock(blockId: string): void;
  toggleLabels(): void;

  // movement (live drag + commit)
  getMoveContext(): MoveContext;
  moveBy(before: PositionMap, dx: number, dy: number): void;
  nudge(dx: number, dy: number): void;
  commitMove(before: PositionMap): void;

  // transform (resize / rotate around a pivot)
  getTransformContext(): TransformContext;
  applyTransform(
    ctx: TransformContext,
    pivot: { x: number; y: number },
    sx: number,
    sy: number,
    theta: number,
  ): void;
  commitTransform(before: TransformSnapshot): void;

  // edits
  deleteSelected(): void;
  ungroupBlock(id: string): void;
  duplicateSelected(): void;
  reorderSelection(dir: "front" | "back"): void;
  copySelected(): void;
  paste(at?: Point): void;
  clearCanvas(): void;

  // node/block property setters (used by the properties panel)
  patchSeat(id: string, patch: Partial<SeatNode>): void;
  /** Patch any node by id — zones, furniture and underlays have no bespoke
   *  setter, and every one of them would be the same five lines. */
  patchNode(id: string, patch: Partial<AnyNode>): void;
  setSeatShapeForSelection(shape: SeatShape): void;
  setSeatStatusForSelection(status: SeatStatus): void;
  setSeatSvgForSelection(svg: string): void;
  renameBlock(id: string, name: string): void;

  /** Resize a generated bank in place, keeping the seats it can (T6.3). */
  setBlockRows(blockId: string, patch: Partial<RowsSpec>): void;
  /** Mirror a bank, reversing its numbering with it (T6.5). */
  flipBlock(blockId: string, axis: "horizontal" | "vertical"): void;

  // pricing (T6.7)
  setBlockPrice(blockId: string, categoryId: string | null): void;
  setSectionPrice(sectionId: string, categoryId: string | null): void;
  setSeatPriceOverride(seatIds: string[], price: number | null): void;
  setSeatCategory(seatIds: string[], categoryId: string | null): void;

  // venue structure (T6.2)
  addFloor(name: string, level?: number): void;
  renameFloor(id: string, name: string): void;
  setFloorLevel(id: string, level: number): void;
  deleteFloor(id: string): void;
  addSection(name: string, floorId?: string): void;
  renameSection(id: string, name: string): void;
  assignSectionToFloor(sectionId: string, floorId: string | null): void;
  deleteSection(id: string): void;
  assignBlockToSection(blockId: string, sectionId: string | null): void;
  setActiveFloor(floorId: string | null): void;

  renameRow(rowId: string, name: string): void;
  renameColumn(columnId: string, name: string): void;
  selectRow(rowId: string): void;
  selectColumn(columnId: string): void;
  setBlockShape(id: string, shape: Block["shape"]): void;
  patchBlock(id: string, patch: Partial<Block>): void;

  // layout & alignment
  applyLayout(name: NodeAlignmentName): void;
  alignBlocks(op: BlockAlignOp): void;
  alignSeats(op: BlockAlignOp): void;
  distributeSeats(axis: "h" | "v"): void;
  reorderBlocks(draggedIds: string[], targetId: string, before: boolean): void;

  // history / io
  undo(): void;
  redo(): void;
  exportJSON(): string;
  importJSON(text: string): void;
  /** Adopt an already-parsed document (the async restore path). */
  adoptDocument(doc: SeatmapDocument): void;
}

/** Where a right-click landed, in client coordinates — enough for a popup to
 *  centre itself on the hit object rather than on the pointer. */
export interface ContextAnchor {
  /** Screen centre of the hit node. */
  x: number;
  y: number;
  /** The pointer that opened the menu; popup libraries anchor to this. */
  pointerX: number;
  pointerY: number;
}

export interface EditorBundle {
  store: StoreApi<EditorState>;
  index: SpatialIndex;
  selection: SelectionManager;
  history: HistoryManager;
  camera: Camera;
  onDirty: (() => void) | null;
  requestFit: (() => void) | null;
  /** Typed cross-component signals; replaces the `seatmap:*` window events. */
  events: EditorEvents;
  /** What the last right-click resolved to. Read by the canvas host to decide
   *  whether the radial node menu may open. */
  contextHit: HitResult | null;
  /** Screen geometry of that right-click, so the radial can centre on the node.
   *  Null when the click did not land on a node. */
  contextAnchor: ContextAnchor | null;
  /** Last pointer position in world space, so paste can land under the cursor.
   *  Null until the pointer has moved over the canvas. */
  pointerWorld: Point | null;
  /** True once any node carries a non-default `zIndex`. Recomputed on
   *  structural change; read by the renderer to decide whether to sort. */
  hasCustomZ: boolean;
}
