import type { AnyNode, Block, Point } from "./index";
import { isLabel, isSeat } from "./index";
import { uid } from "./factory";

/** A self-contained slice of a document: nodes plus any blocks that own them. */
export interface ClipboardContent {
  nodes: AnyNode[];
  blocks: Block[];
}

/** Copy with no sub-object shared with the source — editing a copy's metadata
 *  must never reach back into the original. */
export function cloneNode(n: AnyNode): AnyNode {
  return isSeat(n) ? { ...n, metadata: { ...n.metadata } } : { ...n };
}

export function cloneBlock(b: Block): Block {
  return {
    ...b,
    nodeIds: [...b.nodeIds],
    style: { ...b.style },
    points: b.points ? b.points.map((p) => ({ ...p })) : undefined,
  };
}

/** Combined centre of everything in a clipboard, or null if it is empty. */
export function contentCentre(src: ClipboardContent): Point | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const consider = (x: number, y: number, w: number, h: number): void => {
    minX = Math.min(minX, x - w / 2);
    minY = Math.min(minY, y - h / 2);
    maxX = Math.max(maxX, x + w / 2);
    maxY = Math.max(maxY, y + h / 2);
  };
  for (const n of src.nodes) consider(n.x, n.y, n.width, n.height);
  for (const b of src.blocks) consider(b.x, b.y, b.width, b.height);
  if (minX === Infinity) return null;
  return { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
}

/**
 * Independent copies of a clipboard, offset by (dx, dy).
 *
 * Everything gets a fresh id, **including `rowId` and `columnId`** — otherwise a
 * later `renameRow` on the original silently renames the copy too. Seats that
 * shared a row in the source still share one in the copy, and the human-facing
 * `row` / `column` names are preserved; only the identity changes.
 *
 * Labels follow their target: a label whose row, column or block is part of the
 * copy is re-pointed at the copy. A label copied without its target keeps the
 * original reference, since it is still a label for that row.
 */
export function instantiate(src: ClipboardContent, dx: number, dy: number): ClipboardContent {
  const nodeIds = new Map<string, string>();
  const blockIds = new Map<string, string>();
  const rowIds = new Map<string, string>();
  const colIds = new Map<string, string>();

  const remap = (map: Map<string, string>, key: string, prefix: string): string => {
    const hit = map.get(key);
    if (hit) return hit;
    const fresh = uid(prefix);
    map.set(key, fresh);
    return fresh;
  };

  // Block ids first: labels of kind "block" need them while nodes are mapped.
  for (const b of src.blocks) blockIds.set(b.id, uid("block"));
  // Row and column identity next, so labels can follow their seats.
  for (const n of src.nodes) {
    if (isSeat(n)) {
      remap(rowIds, n.rowId, "row");
      remap(colIds, n.columnId, "col");
    }
  }

  const nodes = src.nodes.map((n) => {
    const copy = cloneNode(n);
    copy.id = uid(n.type);
    nodeIds.set(n.id, copy.id);
    copy.x += dx;
    copy.y += dy;
    if (isSeat(copy)) {
      copy.rowId = rowIds.get(copy.rowId) ?? copy.rowId;
      copy.columnId = colIds.get(copy.columnId) ?? copy.columnId;
    } else if (isLabel(copy)) {
      const target =
        copy.kind === "row"
          ? rowIds.get(copy.refId)
          : copy.kind === "column"
            ? colIds.get(copy.refId)
            : blockIds.get(copy.refId);
      if (target) copy.refId = target;
    }
    return copy;
  });

  const blocks = src.blocks.map((b) => {
    const copy = cloneBlock(b);
    copy.id = blockIds.get(b.id)!;
    copy.x += dx;
    copy.y += dy;
    // Only members that came along; a half-copied block must not claim the rest.
    copy.nodeIds = b.nodeIds
      .map((id) => nodeIds.get(id))
      .filter((id): id is string => id !== undefined);
    return copy;
  });

  return { nodes, blocks };
}
