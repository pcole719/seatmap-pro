/**
 * Making things: seats, grids, blocks and the labels derived from them.
 */

import type { LabelNode, SeatNode } from "../../editor/models";
import { isLabel, isSeat } from "../../editor/models";
import {
  alphaLabel,
  createBlockFromBounds,
  createLabel,
  createSeat,
  createZone,
  createFurniture,
  uid,
} from "../../editor/models/factory";
import { boundsOf } from "../../editor/models/geometry";
import { detachFrom } from "../../editor/models/membership";
import { command } from "../../editor/commands";
import { pathLength, placeSeats } from "../../editor/rows/geometry";
import { ROW_LETTERS, seatNumbers } from "../../editor/rows/numbering";
import { bankPlacements, reconcileRows } from "../../editor/rows/reconcile";
import { NO_REBUILD } from "../scopes";
import type { SliceContext } from "../context";
import type { EditorState, RowsSpec } from "../types";
import type { FurnitureKind, ImageNode } from "../../editor/models";

export function createCreationSlice(
  ctx: SliceContext,
): Pick<
  EditorState,
  | "addSeatAt"
  | "generateGrid"
  | "createBlockFromSelection"
  | "createBlockRect"
  | "generateRows"
  | "setBlockRows"
  | "flipBlock"
  | "addRowAlong"
  | "addZone"
  | "addFurniture"
  | "addUnderlay"
  | "calibrateUnderlay"
  | "setUnderlayOpacity"
  | "generateLabelsForBlock"
  | "toggleLabels"
> {
  const { set, get, bundle, pushCmd, recordCmd, blockById, selectedNodes } = ctx;

  return {
    addSeatAt: (x, y) => {
      const seat = createSeat({ x, y, label: "S1", row: "A", column: "1" });
      get().doc.nodes.push(seat);
      recordCmd(
        command(
          "Add seat",
          () => {
            if (!get().doc.nodes.includes(seat)) get().doc.nodes.push(seat);
          },
          () => {
            const d = get().doc;
            d.nodes = d.nodes.filter((n) => n.id !== seat.id);
            get().selection.delete(seat.id);
          },
        ),
      );
      set({ selection: new Set([seat.id]) });
    },

    generateGrid: (rows, cols, gap, cx, cy, name) => {
      const seats: SeatNode[] = [];
      const labels: LabelNode[] = [];
      const totalW = (cols - 1) * gap;
      const totalH = (rows - 1) * gap;
      const ox = cx - totalW / 2;
      const oy = cy - totalH / 2;
      const rowIds = Array.from({ length: rows }, () => uid("row"));
      const colIds = Array.from({ length: cols }, () => uid("col"));
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          seats.push(
            createSeat({
              x: ox + c * gap,
              y: oy + r * gap,
              rowId: rowIds[r],
              columnId: colIds[c],
              row: alphaLabel(r),
              column: String(c + 1),
              label: `${alphaLabel(r)}${c + 1}`,
            }),
          );
        }
      }
      // one row label per row (to the left), one column label per column (above)
      for (let r = 0; r < rows; r++) {
        labels.push(
          createLabel({
            x: ox - gap,
            y: oy + r * gap,
            text: alphaLabel(r),
            kind: "row",
            refId: rowIds[r],
          }),
        );
      }
      for (let c = 0; c < cols; c++) {
        labels.push(
          createLabel({
            x: ox + c * gap,
            y: oy - gap,
            text: String(c + 1),
            kind: "column",
            refId: colIds[c],
          }),
        );
      }
      const created = [...seats, ...labels];
      pushCmd(
        command(
          name ? `Generate ${name}` : "Generate seats",
          () => created.forEach((n) => get().doc.nodes.push(n)),
          () => {
            const d = get().doc;
            const ids = new Set(created.map((n) => n.id));
            d.nodes = d.nodes.filter((n) => !ids.has(n.id));
            ids.forEach((id) => get().selection.delete(id));
          },
        ),
      );
      set({ selection: new Set(seats.map((s) => s.id)) });
    },

    createBlockFromSelection: (name) => {
      const nodes = selectedNodes();
      if (nodes.length < 1) return;
      const b = boundsOf(nodes);
      if (!b) return;
      const block = createBlockFromBounds(
        name ?? `Block ${get().doc.blocks.length + 1}`,
        {
          x: b.x + b.width / 2,
          y: b.y + b.height / 2,
          width: b.width + 40,
          height: b.height + 40,
        },
        nodes.map((n) => n.id),
      );
      // A node belongs to one block. Wrapping a selection that is already
      // inside another block moves it, rather than leaving two owners.
      const previous = get()
        .doc.blocks.map((b) => ({ id: b.id, nodeIds: b.nodeIds }))
        .filter((b) => b.nodeIds.some((id) => block.nodeIds.includes(id)));

      pushCmd(
        command(
          "Create block",
          () => {
            const d = get().doc;
            detachFrom(d.blocks, block.nodeIds, block.id);
            d.blocks.push(block);
          },
          () => {
            const d = get().doc;
            d.blocks = d.blocks.filter((x) => x.id !== block.id);
            for (const snapshot of previous) {
              const b = d.blocks.find((x) => x.id === snapshot.id);
              if (b) b.nodeIds = snapshot.nodeIds;
            }
            get().selection.delete(block.id);
          },
        ),
      );
      set({ selection: new Set([block.id]) });
    },

    createBlockRect: (x, y, width, height) => {
      const block = createBlockFromBounds(
        `Block ${get().doc.blocks.length + 1}`,
        { x, y, width, height },
        [],
      );
      pushCmd(
        command(
          "Add block",
          () => get().doc.blocks.push(block),
          () => {
            const d = get().doc;
            d.blocks = d.blocks.filter((b) => b.id !== block.id);
            get().selection.delete(block.id);
          },
        ),
      );
      set({ selection: new Set([block.id]) });
    },

    /**
     * Curved seating (T4.2 / T4.3).
     *
     * The whole bank is one undoable step. Each row is its own arc: deeper rows
     * sit on a larger radius, so a bowed bank opens outward the way a real
     * auditorium does rather than sweeping every row through the same angle.
     * Row and seat labels come from the numbering rules, so an odd/even or
     * right-to-left venue is described rather than renamed afterwards.
     */
    /**
     * A whole bank, and the recipe that made it.
     *
     * The block carries its `generation` spec so the bank can later be resized
     * rather than rebuilt — see `setBlockRows`. Without it, "make it fourteen
     * rows" costs every seat its id, and with the ids every status, category
     * and price hung off them.
     */
    generateRows: (spec: RowsSpec) => {
      const rows = bankPlacements(spec);
      if (!rows.length) return;

      const created: SeatNode[] = [];
      for (const row of rows) {
        const rowIdValue = uid("row");
        row.seats.forEach((place, c) => {
          const seat = createSeat({
            x: place.x,
            y: place.y,
            rowId: rowIdValue,
            columnId: `col_${c}`,
            row: place.row,
            column: place.column,
            label: place.label,
          });
          seat.rotation = place.rotation;
          created.push(seat);
        });
      }
      if (!created.length) return;

      const bounds = boundsOf(created);
      const block = createBlockFromBounds(
        spec.name ?? "Seating",
        bounds ?? { x: spec.x, y: spec.y, width: 1, height: 1 },
        created.map((n) => n.id),
      );
      block.generation = { ...spec };

      pushCmd(
        command(
          spec.name ? `Add ${spec.name}` : "Add rows",
          () => {
            created.forEach((n) => get().doc.nodes.push(n));
            get().doc.blocks.push(block);
          },
          () => {
            const d = get().doc;
            const ids = new Set(created.map((n) => n.id));
            d.nodes = d.nodes.filter((n) => !ids.has(n.id));
            d.blocks = d.blocks.filter((b) => b.id !== block.id);
            ids.forEach((id) => get().selection.delete(id));
            get().selection.delete(block.id);
          },
        ),
      );
      set({ selection: new Set([block.id]) });
    },

    /**
     * Mirror a bank across its own axis.
     *
     * A toggle on the recipe rather than a separate transform: it goes through
     * the same reconcile as every other reshape, so the flip is one undoable
     * step and every seat keeps its id.
     */
    flipBlock: (blockId, axis) => {
      const block = blockById(blockId);
      if (!block?.generation) return;
      const key = axis === "horizontal" ? "flipH" : "flipV";
      get().setBlockRows(blockId, { [key]: !block.generation[key] });
    },

    /**
     * Resize a generated bank in place.
     *
     * A diff, not a rebuild: surviving seats keep their ids and everything hung
     * off them. Seats come off the tail of a row and rows off the back of the
     * bank, which is where a venue actually loses capacity — taking them off
     * the front renumbers the whole house.
     */
    setBlockRows: (blockId, patch) => {
      const block = blockById(blockId);
      if (!block?.generation) return;
      const next: RowsSpec = { ...block.generation, ...patch };
      if (next.rows < 1 || next.seatsPerRow < 1) return;

      const members = new Set(block.nodeIds);
      const seats = get().doc.nodes.filter((n): n is SeatNode => isSeat(n) && members.has(n.id));
      const diff = reconcileRows(seats, next);

      // The seats that survive, as they are now — so undo restores position and
      // numbering together rather than leaving one of the two behind.
      const before = diff.kept.map((k) => {
        const seat = seats.find((s) => s.id === k.id)!;
        return {
          id: seat.id,
          x: seat.x,
          y: seat.y,
          rotation: seat.rotation,
          row: seat.row,
          column: seat.column,
          label: seat.label,
          rowId: seat.rowId,
        };
      });
      const removedSeats = seats.filter((s) => diff.removed.includes(s.id));
      const removedAt = removedSeats.map((s) => get().doc.nodes.indexOf(s));
      const specBefore = block.generation;

      // One row id per row, reused where a row survives so a row that merely
      // grew is still one row rather than two halves.
      const rowIds: string[] = [];
      const existingRowIds = [...new Set(seats.map((s) => s.rowId))];
      for (let r = 0; r < diff.rowCount; r++) rowIds.push(existingRowIds[r] ?? uid("row"));

      const madeSeats = diff.added.map((a, i) =>
        createSeat({
          x: a.place.x,
          y: a.place.y,
          rowId: rowIds[a.rowIndex],
          columnId: `col_${i}`,
          row: a.place.row,
          column: a.place.column,
          label: a.place.label,
        }),
      );
      madeSeats.forEach((seat, i) => {
        seat.rotation = diff.added[i].place.rotation;
      });

      pushCmd(
        command(
          "Resize bank",
          () => {
            const d = get().doc;
            const byId = new Map(d.nodes.map((n) => [n.id, n]));
            for (const k of diff.kept) {
              const seat = byId.get(k.id);
              if (!seat || !isSeat(seat)) continue;
              seat.x = k.place.x;
              seat.y = k.place.y;
              seat.rotation = k.place.rotation;
              seat.row = k.place.row;
              seat.column = k.place.column;
              seat.label = k.place.label;
              seat.rowId = rowIds[k.rowIndex];
            }
            const gone = new Set(diff.removed);
            if (gone.size) {
              d.nodes = d.nodes.filter((n) => !gone.has(n.id));
              for (const b of d.blocks) b.nodeIds = b.nodeIds.filter((id) => !gone.has(id));
              gone.forEach((id) => get().selection.delete(id));
            }
            for (const seat of madeSeats) d.nodes.push(seat);
            const live = blockById(blockId);
            if (live) {
              live.generation = next;
              const ids = new Set(live.nodeIds);
              for (const seat of madeSeats) if (!ids.has(seat.id)) live.nodeIds.push(seat.id);
            }
          },
          () => {
            const d = get().doc;
            const madeIds = new Set(madeSeats.map((n) => n.id));
            d.nodes = d.nodes.filter((n) => !madeIds.has(n.id));
            for (const b of d.blocks) b.nodeIds = b.nodeIds.filter((id) => !madeIds.has(id));

            // Spliced back at their original indices, never appended: node
            // order is draw order, and appending would reorder the venue.
            removedSeats.forEach((seat, i) => {
              const at = Math.min(removedAt[i], d.nodes.length);
              d.nodes.splice(at, 0, seat);
            });
            const byId = new Map(d.nodes.map((n) => [n.id, n]));
            for (const snapshot of before) {
              const seat = byId.get(snapshot.id);
              if (!seat || !isSeat(seat)) continue;
              Object.assign(seat, snapshot);
            }
            const live = blockById(blockId);
            if (live) {
              live.generation = specBefore;
              const back = new Set(live.nodeIds);
              for (const seat of removedSeats) if (!back.has(seat.id)) live.nodeIds.push(seat.id);
            }
          },
        ),
      );
    },

    /** One undoable step each, and both select what they made — like every
     *  other creation action, so the properties panel opens on it. */
    /**
     * One row, drawn between two points.
     *
     * The seat count falls out of the path length and the spacing rather than
     * being asked for: someone drawing a row is saying where it goes and how
     * tight the seats are, and the number is whatever fits.
     */
    addRowAlong: (start, end, spacing, sagitta = 0, rowName) => {
      const path = { start, end, sagitta };
      const gap = Math.max(1, spacing);
      const count = Math.max(1, Math.round(pathLength(path) / gap) + 1);
      const places = placeSeats(path, count);
      const rowIdValue = uid("row");
      const numbers = seatNumbers({ ...ROW_LETTERS, mode: "numeric", skip: [] }, count);
      // Continue the alphabet from whatever rows already exist, so a row drawn
      // after A and B is called C rather than A again.
      const existingRows = new Set(
        get()
          .doc.nodes.filter(isSeat)
          .map((s) => s.row),
      );
      const name = rowName ?? seatNumbers(ROW_LETTERS, existingRows.size + 1)[existingRows.size];

      const created = places.map((place, i) =>
        createSeat({
          x: place.x,
          y: place.y,
          rowId: rowIdValue,
          columnId: `col_${i}`,
          row: name,
          column: numbers[i],
          label: name + numbers[i],
        }),
      );
      if (sagitta !== 0) created.forEach((seat, i) => (seat.rotation = places[i].rotation));

      pushCmd(
        command(
          `Add row ${name}`,
          () => created.forEach((n) => get().doc.nodes.push(n)),
          () => {
            const d = get().doc;
            const ids = new Set(created.map((n) => n.id));
            d.nodes = d.nodes.filter((n) => !ids.has(n.id));
            ids.forEach((id) => get().selection.delete(id));
          },
        ),
      );
      set({ selection: new Set(created.map((n) => n.id)) });
    },

    addZone: (x, y, capacity = 100, name = "Standing") => {
      const zone = createZone({ x, y, capacity, name });
      pushCmd(
        command(
          "Add zone",
          () => get().doc.nodes.push(zone),
          () => {
            const d = get().doc;
            d.nodes = d.nodes.filter((n) => n.id !== zone.id);
            get().selection.delete(zone.id);
          },
        ),
      );
      set({ selection: new Set([zone.id]) });
    },

    addFurniture: (kind: FurnitureKind, x, y) => {
      const node = createFurniture(kind, x, y);
      pushCmd(
        command(
          `Add ${kind}`,
          () => get().doc.nodes.push(node),
          () => {
            const d = get().doc;
            d.nodes = d.nodes.filter((n) => n.id !== node.id);
            get().selection.delete(node.id);
          },
        ),
      );
      set({ selection: new Set([node.id]) });
    },

    /**
     * A floorplan to trace over.
     *
     * Locked on arrival, because the point of an underlay is to stay put while
     * seats are drawn on top of it; unlock it from the Layers panel to move or
     * calibrate it. The renderer already paints images beneath everything else.
     */
    addUnderlay: (src, width, height) => {
      const node: ImageNode = {
        id: uid("image"),
        type: "image",
        x: 0,
        y: 0,
        width,
        height,
        rotation: 0,
        locked: true,
        visible: true,
        zIndex: 0,
        src,
        opacity: 0.45,
      };
      pushCmd(
        command(
          "Add floorplan",
          () => get().doc.nodes.push(node),
          () => {
            const d = get().doc;
            d.nodes = d.nodes.filter((n) => n.id !== node.id);
            get().selection.delete(node.id);
          },
        ),
      );
    },

    /**
     * Scale the underlay so a span the user measured on it equals a real length.
     *
     * Without this the plan is at whatever pixel size the file happened to be,
     * and every distance drawn over it is meaningless — which is the difference
     * between a traced map and a decorated one.
     */
    calibrateUnderlay: (id, measuredPx, realPx) => {
      const node = get().doc.nodes.find((n) => n.id === id);
      if (!node || node.type !== "image") return;
      if (!(measuredPx > 0) || !(realPx > 0)) return;
      const factor = realPx / measuredPx;
      const before = { width: node.width, height: node.height };
      const after = { width: node.width * factor, height: node.height * factor };
      const apply = (to: { width: number; height: number }) => () => {
        const n = get().doc.nodes.find((x) => x.id === id);
        if (n) {
          n.width = to.width;
          n.height = to.height;
        }
      };
      pushCmd(
        command("Calibrate floorplan", apply(after), apply(before), {
          geometry: true,
          touched: [id],
        }),
      );
    },

    setUnderlayOpacity: (id, opacity) => {
      const node = get().doc.nodes.find((n) => n.id === id);
      if (!node || node.type !== "image") return;
      const before = node.opacity ?? 1;
      const next = Math.max(0, Math.min(1, opacity));
      const apply = (value: number) => () => {
        const n = get().doc.nodes.find((x) => x.id === id);
        if (n && n.type === "image") n.opacity = value;
      };
      pushCmd(command("Floorplan opacity", apply(next), apply(before), NO_REBUILD));
    },

    generateLabelsForBlock: (blockId) => {
      const block = blockById(blockId);
      if (!block) return;
      const memberIds = new Set(block.nodeIds);
      const seats = get().doc.nodes.filter((n): n is SeatNode => isSeat(n) && memberIds.has(n.id));
      if (!seats.length) return;

      // group by rowId / columnId, deriving names from the seats' current values
      const rowGroups = new Map<string, SeatNode[]>();
      const colGroups = new Map<string, SeatNode[]>();
      for (const s of seats) {
        (rowGroups.get(s.rowId) ?? rowGroups.set(s.rowId, []).get(s.rowId)!).push(s);
        (colGroups.get(s.columnId) ?? colGroups.set(s.columnId, []).get(s.columnId)!).push(s);
      }

      const newLabels: LabelNode[] = [];
      for (const [rowId, group] of rowGroups) {
        const left = group.reduce((a, b) => (b.x < a.x ? b : a));
        newLabels.push(
          createLabel({ x: left.x - 24, y: left.y, text: left.row, kind: "row", refId: rowId }),
        );
      }
      for (const [colId, group] of colGroups) {
        const top = group.reduce((a, b) => (b.y < a.y ? b : a));
        newLabels.push(
          createLabel({
            x: top.x,
            y: top.y - 24,
            text: top.column,
            kind: "column",
            refId: colId,
          }),
        );
      }

      // remove any existing labels that target these same rows/columns (regenerate)
      const refIds = new Set<string>([...rowGroups.keys(), ...colGroups.keys()]);
      const removed = get().doc.nodes.filter(
        (n): n is LabelNode => isLabel(n) && refIds.has(n.refId),
      );
      const removedIds = new Set(removed.map((n) => n.id));
      const newIds = new Set(newLabels.map((n) => n.id));
      const beforeNodeIds = [...block.nodeIds];
      const afterNodeIds = beforeNodeIds.filter((id) => !removedIds.has(id)).concat([...newIds]);

      pushCmd(
        command(
          "Generate labels",
          () => {
            const d = get().doc;
            d.nodes = d.nodes.filter((n) => !removedIds.has(n.id)).concat(newLabels);
            const b = blockById(blockId);
            if (b) b.nodeIds = afterNodeIds;
          },
          () => {
            const d = get().doc;
            d.nodes = d.nodes.filter((n) => !newIds.has(n.id)).concat(removed);
            const b = blockById(blockId);
            if (b) b.nodeIds = beforeNodeIds;
          },
        ),
      );
    },

    toggleLabels: () => {
      set({ labelsVisible: !get().labelsVisible });
      bundle.onDirty?.();
    },
  };
}
