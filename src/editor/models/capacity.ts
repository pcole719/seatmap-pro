import type { Block, SeatmapDocument, SeatStatus } from "./index";
import { isSeat, isZone } from "./index";
import { tallyByCategory, type CategoryTally } from "./categories";
import { revenueByTier, type PricedTally } from "./pricing";

/**
 * How many seats, and of what.
 *
 * The first question anyone asks of a venue map, and until now unanswerable
 * without counting by hand. Pure over the document so it can back a panel, an
 * export, or a test equally.
 */

export interface StatusTally {
  available: number;
  locked: number;
  sold: number;
  disabled: number;
}

export interface BlockTally {
  block: Block | null;
  seats: number;
  status: StatusTally;
}

export interface CapacityReport {
  /** Every seat in the document, whatever its state. */
  total: number;
  /** Headcount of the general-admission areas. */
  standing: number;
  /** Seats plus standing — what the room actually holds. */
  totalCapacity: number;
  /** Seats that could actually be sold — excludes held, killed and disabled. */
  sellable: number;
  accessible: number;
  obstructed: number;
  held: number;
  killed: number;
  status: StatusTally;
  byBlock: BlockTally[];
  byCategory: CategoryTally[];
  /** What the room is worth if every priced seat sells (T6.7). */
  byPrice: PricedTally[];
  revenueAtCapacity: number;
}

const emptyStatus = (): StatusTally => ({ available: 0, locked: 0, sold: 0, disabled: 0 });

const bump = (t: StatusTally, s: SeatStatus): void => {
  t[s] += 1;
};

export function capacityOf(doc: SeatmapDocument): CapacityReport {
  const status = emptyStatus();
  const perBlock = new Map<string, StatusTally>();
  const blockSeats = new Map<string, number>();
  const owner = new Map<string, string>();
  for (const b of doc.blocks) {
    for (const id of b.nodeIds) if (!owner.has(id)) owner.set(id, b.id);
  }

  let total = 0;
  let sellable = 0;
  let accessible = 0;
  let obstructed = 0;
  let held = 0;
  let killed = 0;
  let loose = 0;
  let standing = 0;
  const looseStatus = emptyStatus();
  for (const n of doc.nodes) if (isZone(n)) standing += n.capacity;

  for (const n of doc.nodes) {
    if (!isSeat(n)) continue;
    total += 1;
    bump(status, n.status);
    if (n.metadata.accessible) accessible += 1;
    if (n.metadata.obstructed) obstructed += 1;
    if (n.metadata.held) held += 1;
    if (n.metadata.killed) killed += 1;
    // "Sellable" is deliberately strict: a seat that is held, killed or
    // disabled is in the room but is not inventory.
    if (n.status === "available" && !n.metadata.held && !n.metadata.killed) sellable += 1;

    const blockId = owner.get(n.id);
    if (blockId) {
      blockSeats.set(blockId, (blockSeats.get(blockId) ?? 0) + 1);
      let tally = perBlock.get(blockId);
      if (!tally) {
        tally = emptyStatus();
        perBlock.set(blockId, tally);
      }
      bump(tally, n.status);
    } else {
      loose += 1;
      bump(looseStatus, n.status);
    }
  }

  const byPrice = revenueByTier(doc);
  const byBlock: BlockTally[] = doc.blocks.map((block) => ({
    block,
    seats: blockSeats.get(block.id) ?? 0,
    status: perBlock.get(block.id) ?? emptyStatus(),
  }));
  if (loose) byBlock.push({ block: null, seats: loose, status: looseStatus });

  return {
    total,
    standing,
    totalCapacity: total + standing,
    // A standing area is sellable inventory as much as a seat is.
    sellable: sellable + standing,
    accessible,
    obstructed,
    held,
    killed,
    status,
    byBlock,
    byCategory: tallyByCategory(doc),
    byPrice,
    revenueAtCapacity: byPrice.reduce((sum, t) => sum + t.revenue, 0),
  };
}

/** The report as a spreadsheet, for hand-off to a ticketing system. */
export function capacityCsv(doc: SeatmapDocument): string {
  const report = capacityOf(doc);
  const rows: string[][] = [
    ["Grouping", "Name", "Seats", "Available", "Locked", "Sold", "Disabled"],
  ];
  for (const b of report.byBlock) {
    rows.push([
      "Block",
      b.block?.name ?? "(no block)",
      String(b.seats),
      String(b.status.available),
      String(b.status.locked),
      String(b.status.sold),
      String(b.status.disabled),
    ]);
  }
  for (const c of report.byCategory) {
    rows.push(["Category", c.category?.name ?? "(uncategorised)", String(c.seats), "", "", "", ""]);
  }
  for (const p of report.byPrice) {
    rows.push([
      "Revenue at capacity",
      p.category?.name ?? "(per-seat prices)",
      String(p.seats),
      p.revenue ? p.revenue.toFixed(2) : "",
      "",
      "",
      "",
    ]);
  }
  rows.push([
    "Total",
    "",
    String(report.total),
    String(report.status.available),
    String(report.status.locked),
    String(report.status.sold),
    String(report.status.disabled),
  ]);
  // Quote every field: a block called `Stalls, left` must not become two columns.
  return rows.map((r) => r.map((v) => `"${v.replace(/"/g, '""')}"`).join(",")).join("\n");
}
