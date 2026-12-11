/**
 * Selecting things. Selection lives in the store as a `Set<string>`; the
 * document's nodes never carry it.
 */

import { isSeat } from "../../editor/models";
import type { SliceContext } from "../context";
import type { EditorState } from "../types";

export function createSelectionSlice(
  ctx: SliceContext,
): Pick<
  EditorState,
  "setTool" | "select" | "clearSelection" | "selectAll" | "selectRow" | "selectColumn"
> {
  const { set, get, afterChange } = ctx;

  return {
    setTool: (tool) => set({ activeTool: tool }),

    select: (ids, mode) => {
      const cur = new Set(get().selection);
      if (mode === "replace") {
        set({ selection: new Set(ids) });
      } else if (mode === "add") {
        ids.forEach((i) => cur.add(i));
        set({ selection: cur });
      } else {
        ids.forEach((i) => (cur.has(i) ? cur.delete(i) : cur.add(i)));
        set({ selection: cur });
      }
      afterChange(false);
    },

    clearSelection: () => {
      if (get().selection.size) {
        set({ selection: new Set() });
        afterChange(false);
      }
    },

    selectAll: () => {
      const ids = get()
        .doc.nodes.filter((n) => n.visible && !n.locked)
        .map((n) => n.id);
      set({ selection: new Set(ids) });
      afterChange(false);
    },

    selectRow: (rowId) => {
      const ids = get()
        .doc.nodes.filter((n) => isSeat(n) && n.rowId === rowId && n.visible && !n.locked)
        .map((n) => n.id);
      if (ids.length) get().select(ids, "replace");
    },

    selectColumn: (columnId) => {
      const ids = get()
        .doc.nodes.filter((n) => isSeat(n) && n.columnId === columnId && n.visible && !n.locked)
        .map((n) => n.id);
      if (ids.length) get().select(ids, "replace");
    },
  };
}
