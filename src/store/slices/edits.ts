/**
 * Structural edits: delete, ungroup, duplicate, clipboard, z-order, clear.
 */

import { contentCentre, instantiate } from "../../editor/models/clone";
import { command } from "../../editor/commands";
import type { SliceContext } from "../context";
import type { EditorState } from "../types";

export function createEditsSlice(
  ctx: SliceContext,
): Pick<
  EditorState,
  | "deleteSelected"
  | "ungroupBlock"
  | "duplicateSelected"
  | "reorderSelection"
  | "copySelected"
  | "paste"
  | "clearCanvas"
> {
  const { set, get, bundle, idMaps, pushCmd, selectionAsContent, addCopies } = ctx;

  return {
    /**
     * A block OWNS its members: deleting a block deletes the nodes inside it.
     * `ungroupBlock` is the explicit detach path for the other intent.
     *
     * Whatever is removed, surviving blocks must not keep `nodeIds` that no
     * longer resolve — a dangling id shows up later as a wrong count in the
     * Layers panel and as a block move that translates a node that is gone.
     */
    deleteSelected: () => {
      const sel = get().selection;
      if (!sel.size) return;
      const d = get().doc;

      const removedBlockIds = new Set(d.blocks.filter((b) => sel.has(b.id)).map((b) => b.id));
      const removedNodeIds = new Set<string>();
      for (const n of d.nodes) if (sel.has(n.id)) removedNodeIds.add(n.id);
      for (const b of d.blocks) {
        if (removedBlockIds.has(b.id)) for (const id of b.nodeIds) removedNodeIds.add(id);
      }

      // Keep the original index of everything removed so undo can splice it
      // back where it was — appending would silently reorder the draw order.
      const removedNodes = d.nodes
        .map((node, index) => ({ index, node }))
        .filter((e) => removedNodeIds.has(e.node.id));
      const removedBlocks = d.blocks
        .map((block, index) => ({ index, block }))
        .filter((e) => removedBlockIds.has(e.block.id));
      if (!removedNodes.length && !removedBlocks.length) return;

      // Membership repairs for the blocks that survive.
      const membership = d.blocks
        .filter((b) => !removedBlockIds.has(b.id))
        .map((b) => ({
          id: b.id,
          before: b.nodeIds,
          after: b.nodeIds.filter((id) => !removedNodeIds.has(id)),
        }))
        .filter((m) => m.after.length !== m.before.length);

      const applyMembership = (key: "before" | "after"): void => {
        if (!membership.length) return;
        const wanted = new Map(membership.map((m) => [m.id, m[key]]));
        for (const b of get().doc.blocks) {
          const ids = wanted.get(b.id);
          if (ids) b.nodeIds = ids;
        }
      };

      pushCmd(
        command(
          "Delete",
          () => {
            const dd = get().doc;
            dd.nodes = dd.nodes.filter((n) => !removedNodeIds.has(n.id));
            dd.blocks = dd.blocks.filter((b) => !removedBlockIds.has(b.id));
            applyMembership("after");
            set({ selection: new Set() });
          },
          () => {
            const dd = get().doc;
            for (const e of removedNodes) dd.nodes.splice(e.index, 0, e.node);
            for (const e of removedBlocks) dd.blocks.splice(e.index, 0, e.block);
            applyMembership("before");
          },
        ),
      );
    },

    /** Drop the block, keep its nodes where they are. The counterpart to
     *  deleting a block, which takes its members with it. */
    ungroupBlock: (id) => {
      const index = get().doc.blocks.findIndex((b) => b.id === id);
      if (index < 0) return;
      const block = get().doc.blocks[index];
      pushCmd(
        command(
          "Ungroup block",
          () => {
            const dd = get().doc;
            dd.blocks = dd.blocks.filter((b) => b.id !== id);
            get().selection.delete(id);
          },
          () => {
            get().doc.blocks.splice(index, 0, block);
          },
        ),
      );
    },

    duplicateSelected: () => {
      const content = selectionAsContent();
      if (!content) return;
      addCopies("Duplicate", instantiate(content, 24, 24));
    },

    reorderSelection: (dir) => {
      const sel = get().selection;
      if (!sel.size) return;
      const d = get().doc;
      const beforeBlocks = [...d.blocks];
      const affected = d.nodes.filter((n) => sel.has(n.id));
      const beforeZ = affected.map((n) => ({ id: n.id, z: n.zIndex }));
      const selBlockIds = new Set(d.blocks.filter((b) => sel.has(b.id)).map((b) => b.id));
      const zs = d.nodes.map((n) => n.zIndex);
      const targetZ =
        dir === "front"
          ? (zs.length ? Math.max(...zs) : 0) + 1
          : (zs.length ? Math.min(...zs) : 0) - 1;
      pushCmd(
        command(
          dir === "front" ? "Bring to front" : "Send to back",
          () => {
            const dd = get().doc;
            const { nodes } = idMaps();
            if (selBlockIds.size) {
              const rest = dd.blocks.filter((b) => !selBlockIds.has(b.id));
              const moved = dd.blocks.filter((b) => selBlockIds.has(b.id));
              dd.blocks = dir === "front" ? [...rest, ...moved] : [...moved, ...rest];
            }
            affected.forEach(({ id }) => {
              const node = nodes.get(id);
              if (node) node.zIndex = targetZ;
            });
          },
          () => {
            const dd = get().doc;
            const { nodes } = idMaps();
            dd.blocks = beforeBlocks;
            beforeZ.forEach(({ id, z }) => {
              const node = nodes.get(id);
              if (node) node.zIndex = z;
            });
          },
          { order: true },
        ),
      );
    },

    /** Everything selected, not just the seats — plus the members of any
     *  selected block, so a pasted block arrives with its contents. */
    copySelected: () => {
      const content = selectionAsContent();
      if (content) set({ clipboard: content });
    },

    /** Pastes centred on `at` when given, otherwise on the last known pointer
     *  position, otherwise nudged off the original like a classic editor. */
    paste: (at) => {
      const clip = get().clipboard;
      if (!clip || (!clip.nodes.length && !clip.blocks.length)) return;
      const target = at ?? bundle.pointerWorld;
      let dx = 28;
      let dy = 28;
      if (target) {
        const centre = contentCentre(clip);
        if (centre) {
          dx = target.x - centre.x;
          dy = target.y - centre.y;
        }
      }
      addCopies("Paste", instantiate(clip, dx, dy));
    },

    clearCanvas: () => {
      const d = get().doc;
      const savedNodes = d.nodes;
      const savedBlocks = d.blocks;
      const cam = bundle.camera.state;
      const savedCamera = { x: cam.x, y: cam.y, zoom: cam.zoom };
      // The reset lives inside the command: doing it outside meant undo
      // brought the geometry back but left the viewport at the origin.
      const setCamera = (to: { x: number; y: number; zoom: number }): void => {
        const c = bundle.camera.state;
        c.x = to.x;
        c.y = to.y;
        c.zoom = to.zoom;
        bundle.camera.notify();
      };
      pushCmd(
        command(
          "Clear canvas",
          () => {
            const dd = get().doc;
            dd.nodes = [];
            dd.blocks = [];
            set({ selection: new Set() });
            setCamera({ x: 0, y: 0, zoom: 1 });
          },
          () => {
            const dd = get().doc;
            dd.nodes = savedNodes;
            dd.blocks = savedBlocks;
            setCamera(savedCamera);
          },
        ),
      );
    },
  };
}
