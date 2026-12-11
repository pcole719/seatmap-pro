/**
 * Arranging: seat layouts inside a block, and aligning or distributing.
 */

import type { AnyNode, SeatNode } from "../../editor/models";
import { isSeat } from "../../editor/models";
import { command } from "../../editor/commands";
import type { PositionMap } from "../../editor/commands";
import { computeBlockAlignment, layoutSeats } from "../../editor/alignment";
import { frameBox, resolveBlockLayout } from "../../editor/blocks/layout";
import { movedIds } from "../scopes";
import type { SliceContext } from "../context";
import type { EditorState } from "../types";

export function createLayoutSlice(
  ctx: SliceContext,
): Pick<
  EditorState,
  "applyLayout" | "alignBlocks" | "alignSeats" | "distributeSeats" | "reorderBlocks"
> {
  const { get, idMaps, pushCmd, nodeById, selectedBlocks } = ctx;

  return {
    applyLayout: (name) => {
      const blocks = selectedBlocks();
      if (!blocks.length) return;
      const before: PositionMap = {};
      const afterFns: (() => void)[] = [];
      for (const block of blocks) {
        const seats = get().doc.nodes.filter(
          (n): n is SeatNode => isSeat(n) && block.nodeIds.includes(n.id),
        );
        seats.forEach((s) => (before[s.id] = { x: s.x, y: s.y }));
        const laid = layoutSeats(name, seats, block);
        afterFns.push(() =>
          laid.forEach((ls) => {
            const s = nodeById(ls.id);
            if (s && isSeat(s)) {
              s.x = ls.x;
              s.y = ls.y;
            }
          }),
        );
      }
      pushCmd(
        command(
          `Layout: ${name}`,
          () => afterFns.forEach((f) => f()),
          () => {
            for (const id in before) {
              const s = nodeById(id);
              if (s) {
                s.x = before[id].x;
                s.y = before[id].y;
              }
            }
          },
          movedIds(Object.keys(before)),
        ),
      );
    },

    alignBlocks: (op) => {
      const blocks = selectedBlocks();
      if (blocks.length < 2) return;
      // Aligned on what a person can see: the frame, not the inner seating box.
      const layouts = get().doc.blockLayout;
      const targets = computeBlockAlignment(blocks, op, (b) =>
        frameBox(b, resolveBlockLayout(b, layouts)),
      );
      const before: PositionMap = {};
      const after: PositionMap = {};
      for (const b of blocks) {
        const t = targets.get(b.id);
        if (!t) continue;
        const dx = t.x - b.x;
        const dy = t.y - b.y;
        before[b.id] = { x: b.x, y: b.y };
        after[b.id] = { x: t.x, y: t.y };
        for (const nid of b.nodeIds) {
          const n = nodeById(nid);
          if (n) {
            before[nid] = { x: n.x, y: n.y };
            after[nid] = { x: n.x + dx, y: n.y + dy };
          }
        }
      }
      const apply = (map: PositionMap): void => {
        const { nodes, blocks: bm } = idMaps();
        for (const id in map) {
          const t = nodes.get(id) ?? bm.get(id);
          if (t) {
            t.x = map[id].x;
            t.y = map[id].y;
          }
        }
      };
      pushCmd(
        command(
          `Align: ${op}`,
          () => apply(after),
          () => apply(before),
          movedIds(Object.keys(after)),
        ),
      );
    },

    alignSeats: (op) => {
      const nodes = get().doc.nodes.filter((n) => get().selection.has(n.id) && !n.locked);
      if (nodes.length < 2) return;
      const hx = (n: AnyNode): number => n.width / 2;
      const hy = (n: AnyNode): number => n.height / 2;
      const minLeft = Math.min(...nodes.map((n) => n.x - hx(n)));
      const maxRight = Math.max(...nodes.map((n) => n.x + hx(n)));
      const minTop = Math.min(...nodes.map((n) => n.y - hy(n)));
      const maxBottom = Math.max(...nodes.map((n) => n.y + hy(n)));
      const midX = (minLeft + maxRight) / 2;
      const midY = (minTop + maxBottom) / 2;
      const target = (n: AnyNode): { x: number; y: number } => {
        switch (op) {
          case "left":
            return { x: minLeft + hx(n), y: n.y };
          case "right":
            return { x: maxRight - hx(n), y: n.y };
          case "top":
            return { x: n.x, y: minTop + hy(n) };
          case "bottom":
            return { x: n.x, y: maxBottom - hy(n) };
          case "centerH":
            return { x: midX, y: n.y };
          case "centerV":
            return { x: n.x, y: midY };
          default:
            return { x: n.x, y: n.y };
        }
      };
      const before: PositionMap = {};
      const after: PositionMap = {};
      nodes.forEach((n) => {
        before[n.id] = { x: n.x, y: n.y };
        after[n.id] = target(n);
      });
      const apply = (map: PositionMap): void => {
        const { nodes } = idMaps();
        for (const id in map) {
          const n = nodes.get(id);
          if (n) {
            n.x = map[id].x;
            n.y = map[id].y;
          }
        }
      };
      pushCmd(
        command(
          `Align seats: ${op}`,
          () => apply(after),
          () => apply(before),
          movedIds(Object.keys(after)),
        ),
      );
    },

    distributeSeats: (axis) => {
      const nodes = get().doc.nodes.filter((n) => get().selection.has(n.id) && !n.locked);
      if (nodes.length < 3) return;
      const key = axis === "h" ? "x" : "y";
      const sorted = [...nodes].sort((a, b) => a[key] - b[key]);
      const first = sorted[0][key];
      const last = sorted[sorted.length - 1][key];
      const step = (last - first) / (sorted.length - 1);
      const before: PositionMap = {};
      const after: PositionMap = {};
      sorted.forEach((n, i) => {
        before[n.id] = { x: n.x, y: n.y };
        after[n.id] =
          axis === "h" ? { x: first + step * i, y: n.y } : { x: n.x, y: first + step * i };
      });
      const apply = (map: PositionMap): void => {
        const { nodes } = idMaps();
        for (const id in map) {
          const n = nodes.get(id);
          if (n) {
            n.x = map[id].x;
            n.y = map[id].y;
          }
        }
      };
      pushCmd(
        command(
          `Distribute ${axis === "h" ? "horizontally" : "vertically"}`,
          () => apply(after),
          () => apply(before),
          movedIds(Object.keys(after)),
        ),
      );
    },

    reorderBlocks: (draggedIds, targetId, before) => {
      const draggedSet = new Set(draggedIds);
      if (draggedSet.has(targetId)) return;
      const d = get().doc;
      const beforeOrder = [...d.blocks];
      const dragged = d.blocks.filter((b) => draggedSet.has(b.id));
      const rest = d.blocks.filter((b) => !draggedSet.has(b.id));
      const ti = rest.findIndex((b) => b.id === targetId);
      if (ti < 0 || !dragged.length) return;
      const insertAt = before ? ti : ti + 1;
      const next = [...rest.slice(0, insertAt), ...dragged, ...rest.slice(insertAt)];
      pushCmd(
        command(
          "Reorder blocks",
          () => {
            get().doc.blocks = next;
          },
          () => {
            get().doc.blocks = beforeOrder;
          },
        ),
      );
    },
  };
}
