import { createStore, type StoreApi } from "zustand/vanilla";
import type {
  AnyNode,
  Block,
  ChangeScope,
  Command,
  SeatNode,
  SeatmapDocument,
} from "../editor/models";
import { FULL_CHANGE, isSeat } from "../editor/models";
import { createDocument } from "../editor/models/factory";
import { cloneBlock, cloneNode, type ClipboardContent } from "../editor/models/clone";
import { Camera } from "../editor/engine/Camera";
import { SpatialIndex } from "../editor/engine/SpatialIndex";
import { anyCustomZ } from "../editor/engine/drawOrder";
import { hiddenBlockIds, hiddenNodeIds } from "../editor/models/venue";
import { SelectionManager } from "../editor/engine/SelectionManager";
import { HistoryManager } from "../editor/engine/HistoryManager";
import { createEmitter } from "../editor/engine/events";
import { command } from "../editor/commands";
import { INCREMENTAL_INDEX_RATIO } from "./scopes";
import { countStats, summarise } from "./derive";
import type { SliceContext } from "./context";
import type { EditorBundle, EditorState } from "./types";
import { createSelectionSlice } from "./slices/selection";
import { createCreationSlice } from "./slices/creation";
import { createMoveSlice } from "./slices/move";
import { createTransformSlice } from "./slices/transform";
import { createEditsSlice } from "./slices/edits";
import { createPropertiesSlice } from "./slices/properties";
import { createLayoutSlice } from "./slices/layout";
import { createIoSlice } from "./slices/io";
import { createStructureSlice } from "./slices/structure";
import { createPricingSlice } from "./slices/pricing";

export * from "./types";
export type { SliceContext } from "./context";

/**
 * Builds the editor bundle: the store, plus the spatial index, history, camera
 * and the callbacks the engine hangs off.
 *
 * The actions themselves live in `./slices`. What stays here is the shared
 * machinery they all need — the id maps, `afterChange`, the command funnel —
 * and the wiring that hands it to them.
 */
export function createEditorBundle(initial?: SeatmapDocument): EditorBundle {
  const index = new SpatialIndex();
  const selManager = new SelectionManager(index);

  const bundle: EditorBundle = {
    store: null as unknown as StoreApi<EditorState>,
    index,
    selection: selManager,
    history: null as unknown as HistoryManager,
    camera: null as unknown as Camera,
    onDirty: null,
    requestFit: null,
    events: createEmitter(),
    contextHit: null,
    contextAnchor: null,
    pointerWorld: null,
    hasCustomZ: false,
  };

  const store = createStore<EditorState>((set, get) => {
    const doc = initial ?? createDocument();
    const camera = new Camera(doc.camera);
    bundle.camera = camera;

    /** Persistent O(1) id lookups for bulk operations (drag, transform, undo apply).
     *  Rebuilt only on structural change, alongside the spatial index — so a
     *  per-frame moveBy over a 10k selection does zero linear scans. */
    const maps = { nodes: new Map<string, AnyNode>(), blocks: new Map<string, Block>() };
    const rebuildMaps = (d: SeatmapDocument): void => {
      maps.nodes.clear();
      for (const n of d.nodes) maps.nodes.set(n.id, n);
      maps.blocks.clear();
      for (const bl of d.blocks) maps.blocks.set(bl.id, bl);
    };
    const idMaps = (): { nodes: Map<string, AnyNode>; blocks: Map<string, Block> } => maps;

    /**
     * Reconcile derived state after a change.
     *
     * `false` means selection only. Otherwise the scope says what the command
     * actually touched, and everything it did not touch is skipped — most
     * commands (rename, status, shape, block name) change no geometry and no
     * membership at all, and used to trigger a full index rebuild over the whole
     * document for nothing.
     */
    const afterChange = (scope: ChangeScope | false): void => {
      const d = get().doc;
      // What the active floor hides, refreshed wherever structure or membership
      // could have moved: the renderer and the hit test both read these, and a
      // stale set means clicks landing on a floor nobody can see.
      if (scope && scope.membership) {
        const floor = get().activeFloorId;
        selManager.hiddenBlocks = hiddenBlockIds(d, floor);
        selManager.hiddenNodes = hiddenNodeIds(d, floor);
      }
      if (scope) {
        if (scope.membership) {
          index.build(d.nodes);
          rebuildMaps(d);
        } else if (scope.geometry) {
          // Incremental update wins only while the touched set is small. Each
          // `update` is a remove-then-insert across the cells a node spans,
          // which costs more per node than a fresh insert during a full build —
          // so past roughly a third of the document, rebuilding is cheaper.
          const touched = scope.touched;
          if (touched && touched.length * INCREMENTAL_INDEX_RATIO < d.nodes.length) {
            for (const id of touched) {
              const n = maps.nodes.get(id);
              if (n) index.update(n);
            }
          } else {
            index.build(d.nodes);
          }
        }
        if (scope.membership || scope.order) bundle.hasCustomZ = anyCustomZ(d.nodes);
      }
      d.metadata.updatedAt = new Date().toISOString();
      bundle.onDirty?.();
      set({
        rev: get().rev + 1,
        canUndo: history.canUndo(),
        canRedo: history.canRedo(),
        selectionSummary: summarise(get().selection, idMaps()),
        ...(scope && scope.membership ? { stats: countStats(d) } : {}),
      });
    };

    const history = new HistoryManager((cmd) => afterChange(cmd?.scope ?? FULL_CHANGE));
    bundle.history = history;
    index.build(doc.nodes);
    rebuildMaps(doc);
    bundle.hasCustomZ = anyCustomZ(doc.nodes);

    /**
     * Map-backed lookups. These used to be `Array.find`, which made every
     * command that resolved ids in a loop O(n·m) — renaming a 130-seat row in a
     * 10k document was ~1.3M scans, twice (execute and undo).
     *
     * Safe inside a command's execute/undo: the maps are rebuilt on every
     * structural change, and these paths only ever resolve objects that exist
     * for the whole life of the command.
     */
    const nodeById = (id: string): AnyNode | undefined => idMaps().nodes.get(id);
    const blockById = (id: string): Block | undefined => idMaps().blocks.get(id);

    /** The current selection as a self-contained slice: every selected node,
     *  plus the members of every selected block. Null when nothing is selected. */
    const selectionAsContent = (): ClipboardContent | null => {
      const sel = get().selection;
      if (!sel.size) return null;
      const d = get().doc;
      const blocks = d.blocks.filter((b) => sel.has(b.id));
      const wanted = new Set<string>();
      for (const n of d.nodes) if (sel.has(n.id)) wanted.add(n.id);
      for (const b of blocks) for (const id of b.nodeIds) wanted.add(id);
      const nodes = d.nodes.filter((n) => wanted.has(n.id));
      if (!nodes.length && !blocks.length) return null;
      return { nodes: nodes.map(cloneNode), blocks: blocks.map(cloneBlock) };
    };

    /**
     * Every mutation goes through one of these two rather than touching
     * `history` directly, so undo can put the selection back the way it was.
     *
     * Only the *pre-command* selection is captured. Redo deliberately leaves
     * selection to the command's own `execute`, because several actions choose
     * a new selection after recording (duplicate selects the copies, add-seat
     * selects the new seat) and there is no honest "after" to capture at record
     * time. The camera is *not* snapshotted here — it changes on every pan and
     * an undo that yanked the viewport would be worse than one that did not.
     * `clearCanvas` handles its own camera reset explicitly.
     */
    const withSelection = (cmd: Command): Command => {
      const before = [...get().selection];
      return command(
        cmd.label,
        cmd.execute,
        () => {
          cmd.undo();
          set({ selection: new Set(before) });
        },
        cmd.scope,
      );
    };
    const pushCmd = (cmd: Command): void => history.push(withSelection(cmd));
    /** For effects already applied live (drag, transform) — see HistoryManager. */
    const recordCmd = (cmd: Command): void => history.record(withSelection(cmd));

    /** Insert a freshly instantiated copy as one undoable step, and select it. */
    const addCopies = (label: string, made: ClipboardContent): void => {
      const nodeIds = new Set(made.nodes.map((n) => n.id));
      const blockIds = new Set(made.blocks.map((b) => b.id));
      pushCmd(
        command(
          label,
          () => {
            const d = get().doc;
            made.nodes.forEach((n) => d.nodes.push(n));
            made.blocks.forEach((b) => d.blocks.push(b));
          },
          () => {
            const d = get().doc;
            d.nodes = d.nodes.filter((n) => !nodeIds.has(n.id));
            d.blocks = d.blocks.filter((b) => !blockIds.has(b.id));
            const sel = get().selection;
            nodeIds.forEach((id) => sel.delete(id));
            blockIds.forEach((id) => sel.delete(id));
          },
        ),
      );
      set({ selection: new Set([...nodeIds, ...blockIds]) });
    };

    const selectedNodes = (): AnyNode[] => {
      const { doc: d, selection: sel } = get();
      return d.nodes.filter((n) => sel.has(n.id));
    };
    const selectedSeats = (): SeatNode[] => selectedNodes().filter(isSeat);
    const selectedBlocks = (): Block[] => {
      const { doc: d, selection: sel } = get();
      return d.blocks.filter((b) => sel.has(b.id));
    };

    const ctx: SliceContext = {
      set,
      get,
      bundle,
      index,
      history,
      idMaps,
      afterChange,
      pushCmd,
      recordCmd,
      nodeById,
      blockById,
      selectedNodes,
      selectedSeats,
      selectedBlocks,
      selectionAsContent,
      addCopies,
    };

    return {
      doc,
      selection: new Set<string>(),
      selectionSummary: {
        total: 0,
        nodes: 0,
        blocks: 0,
        seats: 0,
        singleNode: null,
        singleBlock: null,
      },
      stats: countStats(doc),
      activeTool: "select",
      rev: 0,
      canUndo: false,
      canRedo: false,
      clipboard: null,
      labelsVisible: true,
      activeFloorId: null,

      ...createSelectionSlice(ctx),
      ...createCreationSlice(ctx),
      ...createMoveSlice(ctx),
      ...createTransformSlice(ctx),
      ...createEditsSlice(ctx),
      ...createPropertiesSlice(ctx),
      ...createLayoutSlice(ctx),
      ...createIoSlice(ctx),
      ...createStructureSlice(ctx),
      ...createPricingSlice(ctx),
    };
  });

  bundle.store = store;
  return bundle;
}
