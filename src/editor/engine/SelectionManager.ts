import type { AnyNode, Block, Point, Rect, SeatmapDocument } from "../models";
import {
  blockAABB,
  hitNode,
  hitTolerance,
  nodeAABB,
  rectContainsPoint,
  rectsIntersect,
} from "../models/geometry";
import { SpatialIndex } from "./SpatialIndex";

export interface HitResult {
  kind: "node" | "block";
  id: string;
}

/**
 * Stateless-ish helper for resolving what the pointer is over and which objects
 * fall inside a marquee. Selection *state* lives in the store; this only queries.
 */
export class SelectionManager {
  /**
   * What the active floor is hiding.
   *
   * Hit testing has to honour the filter as well as the draw pass: a block you
   * cannot see but can still click is worse than either on its own. Kept as
   * sets the store refreshes on structural change, rather than re-derived per
   * click.
   */
  hiddenNodes: ReadonlySet<string> = new Set();
  hiddenBlocks: ReadonlySet<string> = new Set();

  constructor(private readonly index: SpatialIndex) {}

  /**
   * Topmost hittable object under a world point (nodes win over blocks).
   *
   * `zoom` widens the target as the view shrinks; omit it for an exact test.
   */
  hitTest(doc: SeatmapDocument, p: Point, zoom = 1): HitResult | null {
    const slack = hitTolerance(zoom);
    const candidates = this.index.queryPoint(p);
    let best: AnyNode | null = null;
    for (const n of candidates) {
      if (!n.visible || n.locked || this.hiddenNodes.has(n.id)) continue;
      if (hitNode(n, p, slack) && (!best || n.zIndex >= best.zIndex)) best = n;
    }
    if (best) return { kind: "node", id: best.id };

    for (let i = doc.blocks.length - 1; i >= 0; i--) {
      const b = doc.blocks[i];
      if (!b.visible || b.locked || this.hiddenBlocks.has(b.id)) continue;
      if (rectContainsPoint(blockAABB(b), p)) return { kind: "block", id: b.id };
    }
    return null;
  }

  /** All node ids whose AABB intersects the marquee (world rect). */
  nodesInRect(rect: Rect): string[] {
    const out: string[] = [];
    for (const n of this.index.queryRect(rect)) {
      if (!n.visible || n.locked || this.hiddenNodes.has(n.id)) continue;
      if (rectsIntersect(nodeAABB(n), rect)) out.push(n.id);
    }
    return out;
  }

  blocksInRect(doc: SeatmapDocument, rect: Rect): string[] {
    const out: string[] = [];
    for (const b of doc.blocks) {
      if (!b.visible || b.locked || this.hiddenBlocks.has(b.id)) continue;
      if (rectsIntersect(blockAABB(b), rect)) out.push(b.id);
    }
    return out;
  }
}

export type { Block };
