import type {
  AlignmentStrategy,
  Block,
  BlockAlignOp,
  NodeAlignmentName,
  Rect,
  SeatNode,
} from "../models";

const PAD = 26;

function innerRect(block: Block): { x: number; y: number; w: number; h: number } {
  return {
    x: block.x - block.width / 2 + PAD,
    y: block.y - block.height / 2 + PAD,
    w: Math.max(1, block.width - PAD * 2),
    h: Math.max(1, block.height - PAD * 2),
  };
}

/** Arrange seats in a centered grid filling the block. */
const gridStrategy: AlignmentStrategy = {
  name: "grid",
  apply(nodes, block) {
    const n = nodes.length;
    if (!n) return nodes;
    const cols = Math.ceil(Math.sqrt(n));
    const rows = Math.ceil(n / cols);
    const r = innerRect(block);
    const dx = cols > 1 ? r.w / (cols - 1) : 0;
    const dy = rows > 1 ? r.h / (rows - 1) : 0;
    return nodes.map((seat, i) => {
      const c = i % cols;
      const rowIndex = Math.floor(i / cols);
      return {
        ...seat,
        x: cols > 1 ? r.x + c * dx : block.x,
        y: rows > 1 ? r.y + rowIndex * dy : block.y,
      };
    });
  },
};

/** Distribute seats evenly around an inscribed ellipse. */
const circleStrategy: AlignmentStrategy = {
  name: "circle",
  apply(nodes, block) {
    const n = nodes.length;
    if (!n) return nodes;
    const rx = (block.width - PAD * 2) / 2;
    const ry = (block.height - PAD * 2) / 2;
    return nodes.map((seat, i) => {
      const t = (i / n) * Math.PI * 2 - Math.PI / 2;
      return { ...seat, x: block.x + Math.cos(t) * rx, y: block.y + Math.sin(t) * ry };
    });
  },
};

/** Distribute seats around the perimeter of the (rounded) block rectangle. */
const roundedRectStrategy: AlignmentStrategy = {
  name: "roundedRectangle",
  apply(nodes, block) {
    const n = nodes.length;
    if (!n) return nodes;
    const r = innerRect(block);
    const perim = 2 * (r.w + r.h);
    return nodes.map((seat, i) => {
      let d = (i / n) * perim;
      // Every branch below assigns x; only the first leaves y at the top edge.
      let x: number;
      let y = r.y;
      if (d < r.w) {
        x = r.x + d;
      } else if ((d -= r.w) < r.h) {
        x = r.x + r.w;
        y = r.y + d;
      } else if ((d -= r.h) < r.w) {
        x = r.x + r.w - d;
        y = r.y + r.h;
      } else {
        d -= r.w;
        x = r.x;
        y = r.y + r.h - d;
      }
      return { ...seat, x, y };
    });
  },
};

export const NODE_STRATEGIES: Record<NodeAlignmentName, AlignmentStrategy> = {
  grid: gridStrategy,
  circle: circleStrategy,
  roundedRectangle: roundedRectStrategy,
};

export function layoutSeats(name: NodeAlignmentName, seats: SeatNode[], block: Block): SeatNode[] {
  return NODE_STRATEGIES[name].apply(seats, block);
}

/**
 * Compute new center positions for a set of blocks under an align/distribute op.
 * Returns a map blockId -> {x,y}. The caller applies the delta to each block and
 * its member nodes so seats travel with their block.
 */
export function computeBlockAlignment(
  blocks: Block[],
  op: BlockAlignOp,
  /**
   * The box a block actually occupies on the map.
   *
   * Defaults to its seating box. Callers that know the block layouts pass the
   * *frame* — the box grown by the padding — so aligning twelve sections lines
   * up what a person can see rather than an invisible inner rectangle. The
   * offset between the two is applied back after the maths, so a block's own
   * centre still moves to the right place.
   */
  frameOf: (b: Block) => Rect = (b) => ({
    x: b.x - b.width / 2,
    y: b.y - b.height / 2,
    width: b.width,
    height: b.height,
  }),
): Map<string, { x: number; y: number }> {
  const out = new Map<string, { x: number; y: number }>();
  if (blocks.length < 2) return out;

  const frames = new Map(blocks.map((b) => [b.id, frameOf(b)] as const));
  const frame = (b: Block): Rect => frames.get(b.id)!;
  // How far the block's own centre sits from its frame's centre.
  const shiftX = (b: Block): number => b.x - (frame(b).x + frame(b).width / 2);
  const shiftY = (b: Block): number => b.y - (frame(b).y + frame(b).height / 2);

  const lefts = blocks.map((b) => frame(b).x);
  const rights = blocks.map((b) => frame(b).x + frame(b).width);
  const tops = blocks.map((b) => frame(b).y);
  const bottoms = blocks.map((b) => frame(b).y + frame(b).height);
  const minLeft = Math.min(...lefts);
  const maxRight = Math.max(...rights);
  const minTop = Math.min(...tops);
  const maxBottom = Math.max(...bottoms);
  const midX = (minLeft + maxRight) / 2;
  const midY = (minTop + maxBottom) / 2;

  if (op === "left") {
    for (const b of blocks) out.set(b.id, { x: minLeft + frame(b).width / 2 + shiftX(b), y: b.y });
  } else if (op === "right") {
    for (const b of blocks) out.set(b.id, { x: maxRight - frame(b).width / 2 + shiftX(b), y: b.y });
  } else if (op === "top") {
    for (const b of blocks) out.set(b.id, { x: b.x, y: minTop + frame(b).height / 2 + shiftY(b) });
  } else if (op === "bottom") {
    for (const b of blocks)
      out.set(b.id, { x: b.x, y: maxBottom - frame(b).height / 2 + shiftY(b) });
  } else if (op === "centerH") {
    for (const b of blocks) out.set(b.id, { x: midX + shiftX(b), y: b.y });
  } else if (op === "centerV") {
    for (const b of blocks) out.set(b.id, { x: b.x, y: midY + shiftY(b) });
  } else if (op === "distributeH") {
    const sorted = [...blocks].sort((a, b) => a.x - b.x);
    const span = maxRight - minLeft;
    const totalW = sorted.reduce((s, b) => s + frame(b).width, 0);
    const gap = sorted.length > 1 ? (span - totalW) / (sorted.length - 1) : 0;
    let cursor = minLeft;
    for (const b of sorted) {
      out.set(b.id, { x: cursor + frame(b).width / 2 + shiftX(b), y: b.y });
      cursor += frame(b).width + gap;
    }
  } else if (op === "distributeV") {
    const sorted = [...blocks].sort((a, b) => a.y - b.y);
    const span = maxBottom - minTop;
    const totalH = sorted.reduce((s, b) => s + frame(b).height, 0);
    const gap = sorted.length > 1 ? (span - totalH) / (sorted.length - 1) : 0;
    let cursor = minTop;
    for (const b of sorted) {
      out.set(b.id, { x: b.x, y: cursor + frame(b).height / 2 + shiftY(b) });
      cursor += frame(b).height + gap;
    }
  }
  return out;
}
