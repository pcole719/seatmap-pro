import type { SeatmapDocument } from "../../editor/models";
import { FULL_CHANGE } from "../../editor/models";
import {
  createFloor,
  createSection,
  type VenueFloor,
  type VenueSection,
} from "../../editor/models/venue";
import { detachBlocksFrom } from "../../editor/models/membership";
import { command } from "../../editor/commands";
import type { SliceContext } from "../context";
import type { EditorState } from "../types";

/**
 * Floors and sections: the venue above the block.
 *
 * Every action here is grouping metadata. None of them moves a seat, so none
 * declares a `geometry` scope; the ones that change what a floor shows declare
 * `membership`, because the hidden-node set the renderer and the hit test read
 * is derived from exactly that.
 *
 * **Deleting a section does not delete its blocks**, which is the opposite of
 * the block/node rule and is deliberate: a block is real seating, a section is
 * a label over it. Blocks own their nodes; sections only reference blocks.
 */
export type StructureSlice = Pick<
  EditorState,
  | "addFloor"
  | "renameFloor"
  | "setFloorLevel"
  | "deleteFloor"
  | "addSection"
  | "renameSection"
  | "assignSectionToFloor"
  | "deleteSection"
  | "assignBlockToSection"
  | "setActiveFloor"
>;

/** Structure changes are cheap and rare; a full reconcile is honest here. */
const STRUCTURE_SCOPE = FULL_CHANGE;

export function createStructureSlice(ctx: SliceContext): StructureSlice {
  const { get, set, pushCmd } = ctx;

  const doc = (): SeatmapDocument => get().doc;
  const floors = (): VenueFloor[] => {
    const d = doc();
    if (!d.floors) d.floors = [];
    return d.floors;
  };
  const sections = (): VenueSection[] => {
    const d = doc();
    if (!d.sections) d.sections = [];
    return d.sections;
  };

  return {
    addFloor: (name, level) => {
      const list = floors();
      const floor = createFloor(name, level ?? list.length);
      pushCmd(
        command(
          "Add floor",
          () => {
            floors().push(floor);
          },
          () => {
            const at = floors().findIndex((f) => f.id === floor.id);
            if (at >= 0) floors().splice(at, 1);
          },
          STRUCTURE_SCOPE,
        ),
      );
    },

    renameFloor: (id, name) => {
      const floor = floors().find((f) => f.id === id);
      if (!floor || floor.name === name) return;
      const before = floor.name;
      pushCmd(
        command(
          "Rename floor",
          () => {
            const f = floors().find((x) => x.id === id);
            if (f) f.name = name;
          },
          () => {
            const f = floors().find((x) => x.id === id);
            if (f) f.name = before;
          },
          STRUCTURE_SCOPE,
        ),
      );
    },

    setFloorLevel: (id, level) => {
      const floor = floors().find((f) => f.id === id);
      if (!floor || floor.level === level) return;
      const before = floor.level;
      pushCmd(
        command(
          "Reorder floor",
          () => {
            const f = floors().find((x) => x.id === id);
            if (f) f.level = level;
          },
          () => {
            const f = floors().find((x) => x.id === id);
            if (f) f.level = before;
          },
          STRUCTURE_SCOPE,
        ),
      );
    },

    /**
     * Remove a floor, leaving its sections — and therefore every seat —
     * exactly where they were, merely unplaced.
     */
    deleteFloor: (id) => {
      const list = floors();
      const at = list.findIndex((f) => f.id === id);
      if (at < 0) return;
      const floor = list[at];
      const orphaned = sections().filter((s) => s.floorId === id);
      pushCmd(
        command(
          "Delete floor",
          () => {
            const f = floors();
            const i = f.findIndex((x) => x.id === id);
            if (i >= 0) f.splice(i, 1);
            for (const s of sections()) if (s.floorId === id) delete s.floorId;
            if (get().activeFloorId === id) set({ activeFloorId: null });
          },
          () => {
            // Spliced back at its original index, not appended: floors are
            // ordered, and appending would quietly reorder the venue.
            floors().splice(at, 0, floor);
            const byId = new Map(sections().map((s) => [s.id, s]));
            for (const s of orphaned) {
              const live = byId.get(s.id);
              if (live) live.floorId = id;
            }
          },
          STRUCTURE_SCOPE,
        ),
      );
    },

    addSection: (name, floorId) => {
      const section = createSection(name, floorId);
      pushCmd(
        command(
          "Add section",
          () => {
            sections().push(section);
          },
          () => {
            const at = sections().findIndex((s) => s.id === section.id);
            if (at >= 0) sections().splice(at, 1);
          },
          STRUCTURE_SCOPE,
        ),
      );
    },

    renameSection: (id, name) => {
      const section = sections().find((s) => s.id === id);
      if (!section || section.name === name) return;
      const before = section.name;
      pushCmd(
        command(
          "Rename section",
          () => {
            const s = sections().find((x) => x.id === id);
            if (s) s.name = name;
          },
          () => {
            const s = sections().find((x) => x.id === id);
            if (s) s.name = before;
          },
          STRUCTURE_SCOPE,
        ),
      );
    },

    assignSectionToFloor: (sectionId, floorId) => {
      const section = sections().find((s) => s.id === sectionId);
      if (!section) return;
      const before = section.floorId;
      if (before === (floorId ?? undefined)) return;
      pushCmd(
        command(
          "Move section",
          () => {
            const s = sections().find((x) => x.id === sectionId);
            if (!s) return;
            // Single-parent by construction: one field, so reassigning is the
            // detach. No enforcement needed, unlike a block's list of ids.
            if (floorId) s.floorId = floorId;
            else delete s.floorId;
          },
          () => {
            const s = sections().find((x) => x.id === sectionId);
            if (!s) return;
            if (before) s.floorId = before;
            else delete s.floorId;
          },
          STRUCTURE_SCOPE,
        ),
      );
    },

    /** Detaches its blocks. It never deletes them — see the module comment. */
    deleteSection: (id) => {
      const list = sections();
      const at = list.findIndex((s) => s.id === id);
      if (at < 0) return;
      const section = list[at];
      pushCmd(
        command(
          "Delete section",
          () => {
            const s = sections();
            const i = s.findIndex((x) => x.id === id);
            if (i >= 0) s.splice(i, 1);
          },
          () => {
            sections().splice(at, 0, section);
          },
          STRUCTURE_SCOPE,
        ),
      );
    },

    /**
     * Put a block in a section, taking it out of whichever one had it.
     *
     * The same detach-on-claim shape as `createBlockFromSelection`, using the
     * same helper family, so the two membership rules cannot drift apart.
     */
    assignBlockToSection: (blockId, sectionId) => {
      const before = sections().map((s) => ({ id: s.id, blockIds: [...s.blockIds] }));
      const target = sectionId ? sections().find((s) => s.id === sectionId) : undefined;
      if (sectionId && !target) return;
      if (target?.blockIds.includes(blockId)) return;

      pushCmd(
        command(
          "Assign block",
          () => {
            const list = sections();
            detachBlocksFrom(list, [blockId], sectionId ?? undefined);
            if (!sectionId) return;
            const s = list.find((x) => x.id === sectionId);
            if (s && !s.blockIds.includes(blockId)) s.blockIds.push(blockId);
          },
          () => {
            const byId = new Map(sections().map((s) => [s.id, s]));
            for (const snapshot of before) {
              const live = byId.get(snapshot.id);
              if (live) live.blockIds = [...snapshot.blockIds];
            }
          },
          STRUCTURE_SCOPE,
        ),
      );
    },

    /**
     * Which floor is being looked at.
     *
     * Store state rather than document state, and deliberately **not
     * undoable**: it is a lens, like which panel tab is open. Putting it in the
     * document would make "look at the balcony" an edit that ships in the
     * export and lands in the undo stack between two real changes.
     */
    setActiveFloor: (floorId) => {
      if (get().activeFloorId === floorId) return;
      set({ activeFloorId: floorId });
      ctx.afterChange(STRUCTURE_SCOPE);
    },
  };
}
