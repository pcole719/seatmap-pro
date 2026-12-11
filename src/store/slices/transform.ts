/**
 * Resize and rotate. `applyTransform` runs every frame of the gesture;
 * `commitTransform` records both endpoints, since a resize plus a rotate cannot
 * be replayed from a scalar the way a translation can.
 */

import { command } from "../../editor/commands";
import {
  packTransforms,
  readTransform,
  type CompactTransforms,
} from "../../editor/commands/snapshots";
import { movedIds } from "../scopes";
import type { AnyNode, Block } from "../../editor/models";
import type { SliceContext } from "../context";
import type { EditorState, TransformSnapshot, Xf } from "../types";

export function createTransformSlice(
  ctx: SliceContext,
): Pick<EditorState, "getTransformContext" | "applyTransform" | "commitTransform"> {
  const { get, bundle, index, idMaps, recordCmd, selectedNodes, selectedBlocks } = ctx;

  return {
    getTransformContext: () => {
      const snapNode = (n: AnyNode): Xf => ({
        x: n.x,
        y: n.y,
        width: n.width,
        height: n.height,
        rotation: n.rotation,
      });
      const snapBlock = (b: Block): Xf => ({
        x: b.x,
        y: b.y,
        width: b.width,
        height: b.height,
        rotation: b.rotation,
      });
      const blocks = selectedBlocks();
      const blockIds = blocks.map((b) => b.id);
      const memberIds = new Set<string>();
      blocks.forEach((b) => b.nodeIds.forEach((id) => memberIds.add(id)));
      const nodeIds = selectedNodes()
        .map((n) => n.id)
        .filter((id) => !memberIds.has(id));
      const before: TransformSnapshot = {};
      const maps = idMaps();
      for (const id of nodeIds) {
        const n = maps.nodes.get(id);
        if (n) before[id] = snapNode(n);
      }
      for (const b of blocks) {
        before[b.id] = snapBlock(b);
        for (const id of b.nodeIds) {
          const n = maps.nodes.get(id);
          if (n && !(id in before)) before[id] = snapNode(n);
        }
      }
      return { nodeIds, blockIds, before };
    },

    applyTransform: (ctx, pivot, sx, sy, theta) => {
      const cos = Math.cos(theta);
      const sin = Math.sin(theta);
      const tp = (x: number, y: number): { x: number; y: number } => {
        const dx = (x - pivot.x) * sx;
        const dy = (y - pivot.y) * sy;
        return { x: pivot.x + dx * cos - dy * sin, y: pivot.y + dx * sin + dy * cos };
      };
      const { nodes, blocks } = idMaps();
      const applyNode = (id: string): void => {
        const n = nodes.get(id);
        const s = ctx.before[id];
        if (!n || !s) return;
        const p = tp(s.x, s.y);
        n.x = p.x;
        n.y = p.y;
        n.width = Math.max(1, s.width * sx);
        n.height = Math.max(1, s.height * sy);
        n.rotation = s.rotation + theta;
      };
      ctx.nodeIds.forEach(applyNode);
      for (const id of ctx.blockIds) {
        const b = blocks.get(id);
        const s = ctx.before[id];
        if (!b || !s) continue;
        const p = tp(s.x, s.y);
        b.x = p.x;
        b.y = p.y;
        b.width = Math.max(1, s.width * sx);
        b.height = Math.max(1, s.height * sy);
        b.rotation = s.rotation + theta;
        b.nodeIds.forEach(applyNode);
      }
      bundle.onDirty?.();
    },

    /**
     * Transforms are genuinely lossy — a resize plus rotate cannot be replayed
     * from a scalar — so both endpoints are stored. They are packed into typed
     * arrays rather than one object per node: seven numbers each, 56 bytes,
     * against an object plus a map slot.
     */
    commitTransform: (before) => {
      const cur = idMaps();
      const beforeEntries: { id: string; xf: Xf }[] = [];
      const afterEntries: { id: string; xf: Xf }[] = [];
      let changed = false;

      for (const id in before) {
        const o = cur.nodes.get(id) ?? cur.blocks.get(id);
        if (!o) continue;
        const now: Xf = {
          x: o.x,
          y: o.y,
          width: o.width,
          height: o.height,
          rotation: o.rotation,
        };
        const b = before[id];
        if (
          now.x !== b.x ||
          now.y !== b.y ||
          now.width !== b.width ||
          now.height !== b.height ||
          now.rotation !== b.rotation
        ) {
          changed = true;
        }
        beforeEntries.push({ id, xf: b });
        afterEntries.push({ id, xf: now });
      }

      if (!changed) {
        index.build(get().doc.nodes);
        return;
      }

      const beforeSnapshot = packTransforms(beforeEntries);
      const afterSnapshot = packTransforms(afterEntries);
      const applySnap = (snapshot: CompactTransforms): void => {
        const { nodes, blocks } = idMaps();
        for (let i = 0; i < snapshot.ids.length; i++) {
          const id = snapshot.ids[i];
          const xf = readTransform(snapshot, i);
          const n = nodes.get(id);
          if (n) {
            n.x = xf.x;
            n.y = xf.y;
            n.width = xf.width;
            n.height = xf.height;
            n.rotation = xf.rotation;
            continue;
          }
          const b = blocks.get(id);
          if (b) {
            b.x = xf.x;
            b.y = xf.y;
            b.width = xf.width;
            b.height = xf.height;
            b.rotation = xf.rotation;
          }
        }
      };

      recordCmd(
        command(
          "Transform",
          () => applySnap(afterSnapshot),
          () => applySnap(beforeSnapshot),
          movedIds(beforeSnapshot.ids),
        ),
      );
    },
  };
}
