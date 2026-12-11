import type { AnyNode, Point, Rect } from "../models";
import { nodeAABB } from "../models/geometry";

/**
 * Uniform grid index over node AABBs. Rebuilt on structural change; gives O(1)
 * average point queries and cheap rectangle queries needed for 10k+ nodes.
 */
export class SpatialIndex {
  private readonly cell: number;
  private map = new Map<string, AnyNode[]>();
  /** Which cells each node currently occupies, so it can be pulled back out
   *  without scanning every bucket. This is what makes `update` cheap. */
  private cells = new Map<string, string[]>();

  constructor(cell = 64) {
    this.cell = cell;
  }

  private key(cx: number, cy: number): string {
    return `${cx}:${cy}`;
  }

  /** Cell keys covered by a node's AABB. */
  private keysFor(n: AnyNode): string[] {
    const b = nodeAABB(n);
    const cx0 = Math.floor(b.x / this.cell);
    const cy0 = Math.floor(b.y / this.cell);
    const cx1 = Math.floor((b.x + b.width) / this.cell);
    const cy1 = Math.floor((b.y + b.height) / this.cell);
    const keys: string[] = [];
    for (let ix = cx0; ix <= cx1; ix++) {
      for (let iy = cy0; iy <= cy1; iy++) keys.push(this.key(ix, iy));
    }
    return keys;
  }

  private insert(n: AnyNode): void {
    const keys = this.keysFor(n);
    for (const k of keys) {
      let bucket = this.map.get(k);
      if (!bucket) {
        bucket = [];
        this.map.set(k, bucket);
      }
      bucket.push(n);
    }
    this.cells.set(n.id, keys);
  }

  /** Drop a node from every bucket it sits in. No-op if it is not indexed. */
  remove(id: string): void {
    const keys = this.cells.get(id);
    if (!keys) return;
    for (const k of keys) {
      const bucket = this.map.get(k);
      if (!bucket) continue;
      const at = bucket.findIndex((n) => n.id === id);
      if (at >= 0) bucket.splice(at, 1);
      if (!bucket.length) this.map.delete(k);
    }
    this.cells.delete(id);
  }

  /**
   * Re-place one node after its geometry or visibility changed.
   *
   * Buckets hold only the handful of nodes overlapping a 64px cell, so this is
   * bounded work — against `build`, which walks the whole document.
   */
  update(n: AnyNode): void {
    this.remove(n.id);
    if (n.visible) this.insert(n);
  }

  build(nodes: readonly AnyNode[]): void {
    this.map.clear();
    this.cells.clear();
    for (const n of nodes) {
      if (!n.visible) continue;
      this.insert(n);
    }
  }

  /** Candidate nodes near a world point (dedup, caller does precise hit test). */
  queryPoint(p: Point): AnyNode[] {
    const cx = Math.floor(p.x / this.cell);
    const cy = Math.floor(p.y / this.cell);
    const seen = new Set<string>();
    const out: AnyNode[] = [];
    const bucket = this.map.get(this.key(cx, cy));
    if (bucket) {
      for (const n of bucket) {
        if (!seen.has(n.id)) {
          seen.add(n.id);
          out.push(n);
        }
      }
    }
    return out;
  }

  queryRect(r: Rect): AnyNode[] {
    const cx0 = Math.floor(r.x / this.cell);
    const cy0 = Math.floor(r.y / this.cell);
    const cx1 = Math.floor((r.x + r.width) / this.cell);
    const cy1 = Math.floor((r.y + r.height) / this.cell);
    const seen = new Set<string>();
    const out: AnyNode[] = [];
    for (let ix = cx0; ix <= cx1; ix++) {
      for (let iy = cy0; iy <= cy1; iy++) {
        const bucket = this.map.get(this.key(ix, iy));
        if (!bucket) continue;
        for (const n of bucket) {
          if (!seen.has(n.id)) {
            seen.add(n.id);
            out.push(n);
          }
        }
      }
    }
    return out;
  }
}
