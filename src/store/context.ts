import type { StoreApi } from "zustand/vanilla";
import type { AnyNode, Block, ChangeScope, Command, SeatNode } from "../editor/models";
import type { ClipboardContent } from "../editor/models/clone";
import type { SpatialIndex } from "../editor/engine/SpatialIndex";
import type { HistoryManager } from "../editor/engine/HistoryManager";
import type { EditorBundle, EditorState } from "./types";

/**
 * Everything the action slices share.
 *
 * The store used to be one 1,600-line `createStore` initializer, which its own
 * documentation warned you about editing. The closures that made it work are
 * gathered here instead and handed to each slice, so a slice can be read — and
 * changed — without the other five in view.
 */
export interface SliceContext {
  set: StoreApi<EditorState>["setState"];
  get: StoreApi<EditorState>["getState"];
  bundle: EditorBundle;
  index: SpatialIndex;
  history: HistoryManager;

  /** Persistent id -> object maps, rebuilt only on structural change. */
  idMaps(): { nodes: Map<string, AnyNode>; blocks: Map<string, Block> };
  /** Reconcile derived state. `false` means the selection changed and nothing else. */
  afterChange(scope: ChangeScope | false): void;

  /** Record a command, running it now. Restores the selection on undo. */
  pushCmd(cmd: Command): void;
  /** Record a command whose effect is already applied (drag, transform). */
  recordCmd(cmd: Command): void;

  nodeById(id: string): AnyNode | undefined;
  blockById(id: string): Block | undefined;
  selectedNodes(): AnyNode[];
  selectedSeats(): SeatNode[];
  selectedBlocks(): Block[];

  /** The selection as a self-contained slice, blocks bringing their members. */
  selectionAsContent(): ClipboardContent | null;
  /** Insert freshly instantiated copies as one undoable step, and select them. */
  addCopies(label: string, made: ClipboardContent): void;
}
