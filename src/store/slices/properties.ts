/**
 * Property edits on a seat or block, including the bulk row and column renames.
 */

import type { Block, LabelNode, SeatNode } from "../../editor/models";
import { isLabel, isSeat } from "../../editor/models";
import { command } from "../../editor/commands";
import { NO_REBUILD } from "../scopes";
import type { AnyNode } from "../../editor/models";
import type { SliceContext } from "../context";
import type { EditorState } from "../types";

export function createPropertiesSlice(
  ctx: SliceContext,
): Pick<
  EditorState,
  | "patchSeat"
  | "patchNode"
  | "setSeatShapeForSelection"
  | "setSeatStatusForSelection"
  | "setSeatSvgForSelection"
  | "renameBlock"
  | "renameRow"
  | "renameColumn"
  | "setBlockShape"
  | "patchBlock"
> {
  const { get, idMaps, pushCmd, nodeById, blockById, selectedSeats } = ctx;

  return {
    patchSeat: (id, patch) => {
      const seat = nodeById(id);
      if (!seat || !isSeat(seat)) return;
      const before: Partial<SeatNode> = {};
      (Object.keys(patch) as (keyof SeatNode)[]).forEach((k) => {
        before[k] = seat[k] as never;
      });
      pushCmd(
        command(
          "Edit seat",
          () => {
            const s = nodeById(id);
            if (s && isSeat(s)) Object.assign(s, patch);
          },
          () => {
            const s = nodeById(id);
            if (s && isSeat(s)) Object.assign(s, before);
          },
        ),
      );
    },

    /** Scope is widened whenever the patch touches geometry; anything else is
     *  a property-only edit and skips the reindex. */
    patchNode: (id, patch) => {
      const node = nodeById(id);
      if (!node) return;
      const keys = Object.keys(patch) as (keyof AnyNode)[];
      const before: Partial<AnyNode> = {};
      for (const k of keys) before[k] = node[k] as never;
      const geometric = keys.some((k) =>
        ["x", "y", "width", "height", "rotation", "visible"].includes(k as string),
      );
      pushCmd(
        command(
          "Edit",
          () => {
            const n = nodeById(id);
            if (n) Object.assign(n, patch);
          },
          () => {
            const n = nodeById(id);
            if (n) Object.assign(n, before);
          },
          geometric ? { geometry: true, touched: [id] } : NO_REBUILD,
        ),
      );
    },

    setSeatShapeForSelection: (shape) => {
      const seats = selectedSeats();
      if (!seats.length) return;
      const before = seats.map((s) => ({ id: s.id, shape: s.shape }));
      pushCmd(
        command(
          "Change shape",
          () => seats.forEach((s) => (s.shape = shape)),
          () =>
            before.forEach((b) => {
              const s = nodeById(b.id);
              if (s && isSeat(s)) s.shape = b.shape;
            }),
          NO_REBUILD,
        ),
      );
    },

    setSeatStatusForSelection: (status) => {
      const seats = selectedSeats();
      if (!seats.length) return;
      const before = seats.map((s) => ({ id: s.id, status: s.status }));
      pushCmd(
        command(
          "Change status",
          () => seats.forEach((s) => (s.status = status)),
          () =>
            before.forEach((b) => {
              const s = nodeById(b.id);
              if (s && isSeat(s)) s.status = b.status;
            }),
          NO_REBUILD,
        ),
      );
    },

    setSeatSvgForSelection: (svg) => {
      const seats = selectedSeats();
      if (!seats.length) return;
      const before = seats.map((s) => ({ id: s.id, shape: s.shape, svg: s.svg }));
      pushCmd(
        command(
          "Apply SVG",
          () =>
            seats.forEach((s) => {
              s.shape = "custom";
              s.svg = svg;
            }),
          () =>
            before.forEach((b) => {
              const s = nodeById(b.id);
              if (s && isSeat(s)) {
                s.shape = b.shape;
                s.svg = b.svg;
              }
            }),
          NO_REBUILD,
        ),
      );
    },

    renameBlock: (id, name) => {
      const block = blockById(id);
      if (!block) return;
      const before = block.name;
      pushCmd(
        command(
          "Rename block",
          () => {
            const b = blockById(id);
            if (b) b.name = name;
          },
          () => {
            const b = blockById(id);
            if (b) b.name = before;
          },
          NO_REBUILD,
        ),
      );
    },

    renameRow: (rowId, name) => {
      const d = get().doc;
      const seats = d.nodes.filter((n): n is SeatNode => isSeat(n) && n.rowId === rowId);
      if (!seats.length) return;
      const beforeSeats = seats.map((n) => ({ id: n.id, row: n.row, label: n.label }));
      const labels = d.nodes.filter(
        (n): n is LabelNode => isLabel(n) && n.kind === "row" && n.refId === rowId,
      );
      const beforeLabels = labels.map((l) => ({ id: l.id, text: l.text }));
      pushCmd(
        command(
          "Rename row",
          () => {
            const { nodes } = idMaps();
            for (const { id } of beforeSeats) {
              const n = nodes.get(id);
              if (n && isSeat(n)) {
                n.row = name;
                n.label = `${name}${n.column}`;
              }
            }
            for (const { id } of beforeLabels) {
              const l = nodes.get(id);
              if (l && isLabel(l)) l.text = name;
            }
          },
          () => {
            const { nodes } = idMaps();
            for (const b of beforeSeats) {
              const n = nodes.get(b.id);
              if (n && isSeat(n)) {
                n.row = b.row;
                n.label = b.label;
              }
            }
            for (const b of beforeLabels) {
              const l = nodes.get(b.id);
              if (l && isLabel(l)) l.text = b.text;
            }
          },
          NO_REBUILD,
        ),
      );
    },

    renameColumn: (columnId, name) => {
      const d = get().doc;
      const seats = d.nodes.filter((n): n is SeatNode => isSeat(n) && n.columnId === columnId);
      if (!seats.length) return;
      const beforeSeats = seats.map((n) => ({ id: n.id, column: n.column, label: n.label }));
      const labels = d.nodes.filter(
        (n): n is LabelNode => isLabel(n) && n.kind === "column" && n.refId === columnId,
      );
      const beforeLabels = labels.map((l) => ({ id: l.id, text: l.text }));
      pushCmd(
        command(
          "Rename column",
          () => {
            const { nodes } = idMaps();
            for (const { id } of beforeSeats) {
              const n = nodes.get(id);
              if (n && isSeat(n)) {
                n.column = name;
                n.label = `${n.row}${name}`;
              }
            }
            for (const { id } of beforeLabels) {
              const l = nodes.get(id);
              if (l && isLabel(l)) l.text = name;
            }
          },
          () => {
            const { nodes } = idMaps();
            for (const b of beforeSeats) {
              const n = nodes.get(b.id);
              if (n && isSeat(n)) {
                n.column = b.column;
                n.label = b.label;
              }
            }
            for (const b of beforeLabels) {
              const l = nodes.get(b.id);
              if (l && isLabel(l)) l.text = b.text;
            }
          },
          NO_REBUILD,
        ),
      );
    },

    setBlockShape: (id, shape) => {
      const block = blockById(id);
      if (!block) return;
      const before = block.shape;
      pushCmd(
        command(
          "Block shape",
          () => {
            const b = blockById(id);
            if (b) b.shape = shape;
          },
          () => {
            const b = blockById(id);
            if (b) b.shape = before;
          },
          NO_REBUILD,
        ),
      );
    },

    patchBlock: (id, patch) => {
      const block = blockById(id);
      if (!block) return;
      const before: Partial<Block> = {};
      (Object.keys(patch) as (keyof Block)[]).forEach((k) => {
        before[k] = block[k] as never;
      });
      pushCmd(
        command(
          "Edit block",
          () => {
            const b = blockById(id);
            if (b) Object.assign(b, patch);
          },
          () => {
            const b = blockById(id);
            if (b) Object.assign(b, before);
          },
        ),
      );
    },
  };
}
