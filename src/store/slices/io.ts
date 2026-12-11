/**
 * History and serialisation.
 */

import { FULL_CHANGE } from "../../editor/models";
import { deserialize } from "../../persistence/json";
import type { SliceContext } from "../context";
import type { EditorState } from "../types";

export function createIoSlice(
  ctx: SliceContext,
): Pick<EditorState, "undo" | "redo" | "exportJSON" | "importJSON" | "adoptDocument"> {
  const { set, get, bundle, index, history, afterChange } = ctx;

  return {
    undo: () => history.undo(),

    redo: () => history.redo(),

    exportJSON: () => {
      const d = get().doc;
      d.camera = bundle.camera.state;
      return JSON.stringify(d, null, 2);
    },

    /** Load a document that is already parsed — the async restore path. */
    adoptDocument: (next) => {
      const importedCam = next.camera;
      next.camera = bundle.camera.state;
      bundle.camera.state.x = importedCam.x;
      bundle.camera.state.y = importedCam.y;
      bundle.camera.state.zoom = importedCam.zoom;
      bundle.camera.notify();
      set({ doc: next, selection: new Set() });
      history.clear();
      index.build(next.nodes);
      bundle.requestFit?.();
      afterChange(FULL_CHANGE);
    },

    importJSON: (text) => {
      const next = deserialize(text);
      const importedCam = next.camera;
      next.camera = bundle.camera.state; // keep canonical camera identity for export
      bundle.camera.state.x = importedCam.x;
      bundle.camera.state.y = importedCam.y;
      bundle.camera.state.zoom = importedCam.zoom;
      bundle.camera.notify();
      set({ doc: next, selection: new Set() });
      history.clear();
      index.build(next.nodes);
      bundle.requestFit?.();
      afterChange(FULL_CHANGE);
    },
  };
}
