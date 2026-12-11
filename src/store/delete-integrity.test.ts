import { describe, expect, it } from "vitest";
import { gridDoc, rig, type Rig } from "../test/factory";
import { createBlockFromBounds, createSeat } from "../editor/models/factory";
import { doubleClaimed, doubleClaimedBlocks } from "../editor/models/membership";

/** Every id a block claims must resolve to a node that actually exists. */
function danglingIds(r: Rig): string[] {
  const live = new Set(r.nodes().map((n) => n.id));
  const out: string[] = [];
  for (const b of r.blocks()) {
    for (const id of b.nodeIds) if (!live.has(id)) out.push(`${b.id}→${id}`);
  }
  return out;
}

describe("deleting a block", () => {
  it("takes its member nodes with it", () => {
    const r = rig(gridDoc());
    const block = r.blocks()[0];
    expect(r.seats()).toHaveLength(9);

    r.api().select([block.id], "replace");
    r.api().deleteSelected();

    expect(r.blocks()).toHaveLength(0);
    expect(r.nodes()).toHaveLength(0);
  });

  it("leaves nodes that were never members alone", () => {
    const doc = gridDoc();
    const loose = createSeat({ x: 500, y: 500 });
    doc.nodes.push(loose);
    const r = rig(doc);

    r.api().select([r.blocks()[0].id], "replace");
    r.api().deleteSelected();

    expect(r.nodes().map((n) => n.id)).toEqual([loose.id]);
  });

  it("restores the block and every member on undo", () => {
    const r = rig(gridDoc());
    const block = r.blocks()[0];
    const idsBefore = r.nodes().map((n) => n.id);

    r.api().select([block.id], "replace");
    r.api().deleteSelected();
    r.api().undo();

    expect(r.nodes().map((n) => n.id)).toEqual(idsBefore);
    expect(r.blocks()).toHaveLength(1);
    expect(r.block(block.id)!.nodeIds).toEqual(block.nodeIds);
    expect(danglingIds(r)).toEqual([]);
  });

  it("puts everything back in its original position, not appended", () => {
    const doc = gridDoc();
    // A loose seat in the middle of the array, so a naive push-on-undo reorders.
    doc.nodes.splice(4, 0, createSeat({ x: 900, y: 900 }));
    const r = rig(doc);
    const orderBefore = r.nodes().map((n) => n.id);

    r.api().select([orderBefore[4]], "replace");
    r.api().deleteSelected();
    r.api().undo();

    expect(r.nodes().map((n) => n.id)).toEqual(orderBefore);
  });

  it("survives a redo", () => {
    const r = rig(gridDoc());
    r.api().select([r.blocks()[0].id], "replace");
    r.api().deleteSelected();
    r.api().undo();
    r.api().redo();

    expect(r.nodes()).toHaveLength(0);
    expect(r.blocks()).toHaveLength(0);
  });
});

describe("deleting nodes out of a block", () => {
  it("prunes their ids from the block", () => {
    const r = rig(gridDoc());
    const block = r.blocks()[0];
    const victim = r.seats()[0];

    r.api().select([victim.id], "replace");
    r.api().deleteSelected();

    expect(r.seats()).toHaveLength(8);
    expect(r.block(block.id)!.nodeIds).toHaveLength(8);
    expect(r.block(block.id)!.nodeIds).not.toContain(victim.id);
    expect(danglingIds(r)).toEqual([]);
  });

  it("restores both the node and its membership on undo", () => {
    const r = rig(gridDoc());
    const block = r.blocks()[0];
    const membershipBefore = [...block.nodeIds];
    const victim = r.seats()[3];

    r.api().select([victim.id], "replace");
    r.api().deleteSelected();
    r.api().undo();

    expect(r.node(victim.id)).toBeDefined();
    expect(r.block(block.id)!.nodeIds).toEqual(membershipBefore);
  });

  it("prunes across every block that claimed the node", () => {
    // Nothing currently stops a node belonging to two blocks (finding S5), so
    // the repair has to cover that case until T2.8 makes it impossible.
    const doc = gridDoc();
    const shared = doc.nodes[0].id;
    doc.blocks.push(
      createBlockFromBounds("Overlap", { x: 0, y: 0, width: 50, height: 50 }, [shared]),
    );
    const r = rig(doc);

    r.api().select([shared], "replace");
    r.api().deleteSelected();

    expect(danglingIds(r)).toEqual([]);
    for (const b of r.blocks()) expect(b.nodeIds).not.toContain(shared);
  });

  it("does not touch blocks that lose nothing", () => {
    const doc = gridDoc();
    const other = createBlockFromBounds("Far", { x: 900, y: 900, width: 40, height: 40 }, []);
    doc.blocks.push(other);
    const r = rig(doc);

    r.api().select([r.seats()[0].id], "replace");
    r.api().deleteSelected();

    expect(r.block(other.id)!.nodeIds).toEqual([]);
  });
});

describe("mixed selections", () => {
  it("removes a block and one of its own members exactly once", () => {
    const r = rig(gridDoc());
    const block = r.blocks()[0];
    const member = r.seats()[0];

    r.api().select([block.id, member.id], "replace");
    r.api().deleteSelected();
    r.api().undo();

    const ids = r.nodes().map((n) => n.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toHaveLength(9);
    expect(danglingIds(r)).toEqual([]);
  });

  it("does nothing, and records nothing, on an empty selection", () => {
    const r = rig(gridDoc());
    r.api().deleteSelected();
    expect(r.api().canUndo).toBe(false);
    expect(r.nodes()).toHaveLength(9);
  });
});

describe("ungroupBlock", () => {
  it("drops the block but keeps its nodes", () => {
    const r = rig(gridDoc());
    const block = r.blocks()[0];

    r.api().ungroupBlock(block.id);

    expect(r.blocks()).toHaveLength(0);
    expect(r.seats()).toHaveLength(9);
  });

  it("restores the block, at its index, with membership intact", () => {
    const doc = gridDoc();
    doc.blocks.unshift(
      createBlockFromBounds("First", { x: -900, y: 0, width: 10, height: 10 }, []),
    );
    const r = rig(doc);
    const target = r.blocks()[1];

    r.api().ungroupBlock(target.id);
    r.api().undo();

    expect(r.blocks().map((b) => b.id)).toEqual(doc.blocks.map((b) => b.id));
    expect(r.block(target.id)!.nodeIds).toHaveLength(9);
  });

  it("deselects the block it removed", () => {
    const r = rig(gridDoc());
    const block = r.blocks()[0];
    r.api().select([block.id], "replace");

    r.api().ungroupBlock(block.id);
    expect(r.selection()).not.toContain(block.id);
  });

  it("ignores an unknown id", () => {
    const r = rig(gridDoc());
    r.api().ungroupBlock("nope");
    expect(r.api().canUndo).toBe(false);
    expect(r.blocks()).toHaveLength(1);
  });
});

/** Deterministic PRNG so a failing seed is reproducible. */
function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("fuzz — no sequence of edits leaves a dangling reference", () => {
  for (const seed of [1, 7, 42, 1337, 90210]) {
    it(`holds the invariant for seed ${seed}`, () => {
      const rand = mulberry32(seed);
      const r = rig(gridDoc(4, 4));
      const pick = <T>(xs: T[]): T | undefined =>
        xs.length ? xs[Math.floor(rand() * xs.length)] : undefined;

      for (let step = 0; step < 60; step++) {
        const roll = rand();
        if (roll < 0.3) {
          const n = pick(r.nodes());
          if (n) {
            r.api().select([n.id], "replace");
            r.api().deleteSelected();
          }
        } else if (roll < 0.45) {
          const b = pick(r.blocks());
          if (b) {
            r.api().select([b.id], "replace");
            r.api().deleteSelected();
          }
        } else if (roll < 0.6) {
          const b = pick(r.blocks());
          if (b) r.api().ungroupBlock(b.id);
        } else if (roll < 0.7) {
          r.api().selectAll();
          r.api().createBlockFromSelection();
        } else if (roll < 0.75) {
          // T6.2: structure churns alongside the blocks it references, so the
          // single-parent rule is exercised against deletion and undo rather
          // than only in its own quiet test.
          const b = pick(r.blocks());
          const sections = r.doc().sections ?? [];
          if (!sections.length) r.api().addSection("Fuzz");
          else if (b) {
            const target = sections[Math.floor(rand() * sections.length)];
            r.api().assignBlockToSection(b.id, rand() < 0.2 ? null : target.id);
          }
        } else if (roll < 0.78) {
          const sections = r.doc().sections ?? [];
          const target = sections[Math.floor(rand() * sections.length)];
          if (target) r.api().deleteSection(target.id);
        } else if (roll < 0.85) {
          r.api().undo();
        } else {
          r.api().redo();
        }

        expect(danglingIds(r), `dangling after step ${step}`).toEqual([]);
        // T2.8: no node may be claimed by two blocks, at any point.
        expect(doubleClaimed(r.doc()), `double-claimed after step ${step}`).toEqual([]);
        // T6.2: the same rule one level up — no block in two sections.
        expect(doubleClaimedBlocks(r.doc()), `block double-claimed after step ${step}`).toEqual([]);
      }
    });
  }
});
