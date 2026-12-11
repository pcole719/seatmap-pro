import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useStore } from "zustand";
import { createEditorBundle, type EditorBundle, type EditorState } from "../store/seatmap.store";
import { EditorEngine } from "../editor/engine/EditorEngine";
import { ShortcutManager } from "../editor/engine/ShortcutManager";
import { createAutoSaver, loadDocument, type SaveState } from "../persistence/documentStore";
import { serialize } from "../persistence/json";
import type { ToolId } from "../editor/models";

const EditorContext = createContext<EditorBundle | null>(null);

export interface SaveStatus {
  state: SaveState;
  error: string | null;
}

const SaveStatusContext = createContext<SaveStatus>({ state: "idle", error: null });

/** Current autosave state, for the toolbar indicator. */
export function useSaveStatus(): SaveStatus {
  return useContext(SaveStatusContext);
}

/**
 * How much of the keyboard a surface gets.
 *
 * `"none"` on the read-only preview, where a shortcut would act on a store the
 * page never means to write. `"safe"` on the pricing view, which does write —
 * so undo and redo must work — but where Delete must not reach the venue.
 */
export type ShortcutMode = "all" | "safe" | "none";

export interface EditorProviderProps {
  children: ReactNode;
  shortcuts?: ShortcutMode;
}

export function EditorProvider({ children, shortcuts = "all" }: EditorProviderProps): JSX.Element {
  const bundle = useMemo(() => createEditorBundle(), []);
  // IndexedDB is async, so the saved document cannot be read before the store
  // exists. Children wait for the restore rather than mounting the engine
  // against an empty document and having it seed the demo venue over the top.
  const [restored, setRestored] = useState(false);
  const [status, setStatus] = useState<SaveStatus>({ state: "idle", error: null });

  useEffect(() => {
    let cancelled = false;
    void loadDocument()
      .then((doc) => {
        if (cancelled) return;
        if (doc) bundle.store.getState().adoptDocument(doc);
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setRestored(true);
      });
    return () => {
      cancelled = true;
    };
  }, [bundle]);

  // debounced autosave on every committed change
  useEffect(() => {
    if (!restored) return;
    const saver = createAutoSaver();
    const offStatus = saver.subscribe((state, error) => setStatus({ state, error }));
    const unsub = bundle.store.subscribe((s, prev) => {
      if (s.rev !== prev.rev) saver.save(bundle.store.getState().doc);
    });
    return () => {
      void saver.flush();
      unsub();
      offStatus();
      saver.dispose();
    };
  }, [bundle, restored]);

  // centralized shortcuts
  useEffect(() => {
    if (shortcuts === "none") return;
    const sm = new ShortcutManager();
    const api = () => bundle.store.getState();
    // Undo, redo and save are safe everywhere that writes at all.
    sm.on("undo", () => api().undo());
    sm.on("redo", () => api().redo());
    sm.on("save", () => downloadJSON(serialize(api().doc)));

    if (shortcuts === "all") {
      sm.on("selectAll", () => api().selectAll());
      sm.on("delete", () => api().deleteSelected());
      sm.on("copy", () => api().copySelected());
      sm.on("paste", () => api().paste());
      sm.on("duplicate", () => api().duplicateSelected());
      sm.on("clearSelection", () => api().clearSelection());
      sm.on("open", () => bundle.events.emit("open"));
      sm.on("clearCanvas", () => bundle.events.emit("clear"));
    }

    // Arrow nudge — Shift takes a bigger step. Was a second raw keydown
    // listener in App.tsx with its own copy of the is-typing check.
    const nudge = (dx: number, dy: number) => (e: KeyboardEvent) => {
      if (!api().selection.size) return;
      const step = e.shiftKey ? 10 : 1;
      api().nudge(dx * step, dy * step);
    };
    sm.on("nudgeLeft", nudge(-1, 0));
    sm.on("nudgeRight", nudge(1, 0));
    sm.on("nudgeUp", nudge(0, -1));
    sm.on("nudgeDown", nudge(0, 1));

    // Hold space to pan, restoring whatever tool was active. Was a third raw
    // listener pair; `ShortcutManager` now owns the keyup half.
    let toolBeforePan: ToolId | null = null;
    sm.on("panHold", () => {
      if (toolBeforePan) return;
      toolBeforePan = api().activeTool;
      api().setTool("pan");
    });
    sm.onRelease("panHold", () => {
      if (!toolBeforePan) return;
      api().setTool(toolBeforePan);
      toolBeforePan = null;
    });

    sm.attach();
    return () => sm.detach();
  }, [bundle, shortcuts]);

  return (
    <EditorContext.Provider value={bundle}>
      <SaveStatusContext.Provider value={status}>
        {restored ? children : null}
      </SaveStatusContext.Provider>
    </EditorContext.Provider>
  );
}

export function useBundle(): EditorBundle {
  const b = useContext(EditorContext);
  if (!b) throw new Error("useBundle must be used within EditorProvider");
  return b;
}

/** Subscribe a component to a slice of the store. */
export function useEditorStore<T>(selector: (s: EditorState) => T): T {
  const bundle = useBundle();
  return useStore(bundle.store, selector);
}

/** Mount the canvas engine; returns live fps. */
export function useMountEngine(
  canvasRef: React.RefObject<HTMLCanvasElement>,
  wrapRef: React.RefObject<HTMLElement>,
): number {
  const bundle = useBundle();
  const [fps, setFps] = useState(0);
  const engineRef = useRef<EditorEngine | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const engine = new EditorEngine(canvas, bundle);
    engineRef.current = engine;
    engine.resize();

    // seed a small demo only when starting from an empty document
    const state = bundle.store.getState();
    if (state.doc.nodes.length === 0 && state.doc.blocks.length === 0) {
      state.generateGrid(6, 12, 26, -260, -120, "VIP");
      state.generateGrid(10, 18, 24, 0, 160, "Floor");
      state.clearSelection();
    }
    engine.fit();

    const ro = new ResizeObserver(() => engine.resize());
    ro.observe(wrap);
    const t = window.setInterval(() => setFps(engine.fps), 500);
    return () => {
      ro.disconnect();
      window.clearInterval(t);
      engine.dispose();
      engineRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bundle]);

  return fps;
}

/** Hand the browser a file to save. */
function download(text: string, name: string, type: string): void {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

export function downloadCsv(text: string, name = "capacity.csv"): void {
  download(text, name, "text/csv");
}

export function downloadSvg(text: string, name = "seatmap.svg"): void {
  download(text, name, "image/svg+xml");
}

/** Hands over an already-encoded file (the PNG rasteriser returns a Blob). */
export function downloadBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

export function downloadJSON(text: string, name = "seatmap.json"): void {
  const blob = new Blob([text], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}
