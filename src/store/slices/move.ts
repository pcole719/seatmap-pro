/**
 * Dragging. `moveBy` runs every frame and mutates in place; `commitMove`
 * records the whole gesture as one undoable step at the end of it.
 */

import { command } from "../../editor/commands";
import { packPositions, type CompactPositions } from "../../editor/commands/snapshots";
import { movedIds } from "../scopes";
import type { SliceContext } from "../context";
import type { EditorState } from "../types";
import type { PositionMap } from "../../editor/commands";

export function createMoveSlice(
  ctx: SliceContext,
): Pick<EditorState, "getMoveContext" | "moveBy" | "nudge" | "commitMove"> {
  const { get, bundle, index, idMaps, recordCmd, selectedNodes, selectedBlocks } = ctx;

  return {
    getMoveContext: () => {
      const blocks = selectedBlocks();
      const blockIds = blocks.map((b) => b.id);
      const memberIds = new Set<string>();
      blocks.forEach((b) => b.nodeIds.forEach((id) => memberIds.add(id)));
      const nodeIds = selectedNodes()
        .map((n) => n.id)
        .filter((id) => !memberIds.has(id));
      const maps = idMaps();
      const before: PositionMap = {};
      for (const id of nodeIds) {
        const n = maps.nodes.get(id);
        if (n) before[id] = { x: n.x, y: n.y };
      }
      for (const b of blocks) {
        before[b.id] = { x: b.x, y: b.y };
        for (const id of b.nodeIds) {
          const n = maps.nodes.get(id);
          if (n && !(id in before)) before[id] = { x: n.x, y: n.y };
        }
      }
      return { nodeIds, blockIds, before };
    },

    moveBy: (before, dx, dy) => {
      const { nodes, blocks } = idMaps();
      for (const id in before) {
        const t = nodes.get(id) ?? blocks.get(id);
        if (t) {
          t.x = before[id].x + dx;
          t.y = before[id].y + dy;
        }
      }
      bundle.onDirty?.();
    },

    nudge: (dx, dy) => {
      if (!get().selection.size) return;
      const ctx = get().getMoveContext();
      get().moveBy(ctx.before, dx, dy);
      get().commitMove(ctx.before);
    },

    /**
     * A drag is a uniform translation — `moveBy` adds the same delta to every
     * target — so the whole gesture records as one before-snapshot plus a
     * single (dx, dy). Redo replays `before + delta` rather than
     * `current + delta`, so repeated undo/redo cannot drift.
     *
     * If a caller ever produces a non-uniform move, the delta is abandoned and
     * an after-snapshot is stored instead. Correctness first, size second.
     */
    commitMove: (before) => {
      const cur = idMaps();
      const entries: { id: string; x: number; y: number }[] = [];
      const afterEntries: { id: string; x: number; y: number }[] = [];
      let moved = false;
      let uniform = true;
      let dx = 0;
      let dy = 0;
      let first = true;

      for (const id in before) {
        const n = cur.nodes.get(id) ?? cur.blocks.get(id);
        if (!n) continue;
        const dxi = n.x - before[id].x;
        const dyi = n.y - before[id].y;
        if (dxi !== 0 || dyi !== 0) moved = true;
        if (first) {
          dx = dxi;
          dy = dyi;
          first = false;
        } else if (dxi !== dx || dyi !== dy) {
          uniform = false;
        }
        entries.push({ id, x: before[id].x, y: before[id].y });
        afterEntries.push({ id, x: n.x, y: n.y });
      }

      if (!moved) {
        index.build(get().doc.nodes);
        return;
      }

      const snapshot = packPositions(entries);
      const afterSnapshot = uniform ? null : packPositions(afterEntries);
      const restore = (from: CompactPositions, ox: number, oy: number): void => {
        const { nodes, blocks } = idMaps();
        for (let i = 0; i < from.ids.length; i++) {
          const t = nodes.get(from.ids[i]) ?? blocks.get(from.ids[i]);
          if (t) {
            t.x = from.x[i] + ox;
            t.y = from.y[i] + oy;
          }
        }
      };

      recordCmd(
        command(
          "Move",
          () => (afterSnapshot ? restore(afterSnapshot, 0, 0) : restore(snapshot, dx, dy)),
          () => restore(snapshot, 0, 0),
          movedIds(snapshot.ids),
        ),
      );
    },
  };
}
