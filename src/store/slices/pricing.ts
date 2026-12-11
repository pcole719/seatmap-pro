import type { SeatNode } from "../../editor/models";
import { FULL_CHANGE, isSeat } from "../../editor/models";
import { command } from "../../editor/commands";
import { NO_REBUILD } from "../scopes";
import type { SliceContext } from "../context";
import type { EditorState } from "../types";

/**
 * Setting prices at the three levels that exist.
 *
 * Pricing a hall is one field on the block, not a bulk write across four
 * thousand seats — that is the whole point of T6.7, and it is why these actions
 * are so small. Only the per-seat override touches seats at all, and it is the
 * exception rather than the route.
 */
export type PricingSlice = Pick<
  EditorState,
  "setBlockPrice" | "setSectionPrice" | "setSeatPriceOverride" | "setSeatCategory"
>;

export function createPricingSlice(ctx: SliceContext): PricingSlice {
  const { get, pushCmd, blockById, nodeById } = ctx;

  return {
    /** One field, whatever the block holds. */
    setBlockPrice: (blockId, categoryId) => {
      const block = blockById(blockId);
      if (!block) return;
      const before = block.priceId;
      if (before === (categoryId ?? undefined)) return;
      pushCmd(
        command(
          "Price block",
          () => {
            const b = blockById(blockId);
            if (!b) return;
            if (categoryId) b.priceId = categoryId;
            else delete b.priceId;
          },
          () => {
            const b = blockById(blockId);
            if (!b) return;
            if (before) b.priceId = before;
            else delete b.priceId;
          },
          NO_REBUILD,
        ),
      );
    },

    setSectionPrice: (sectionId, categoryId) => {
      const sections = get().doc.sections ?? [];
      const section = sections.find((s) => s.id === sectionId);
      if (!section) return;
      const before = section.priceId;
      if (before === (categoryId ?? undefined)) return;
      const find = () => (get().doc.sections ?? []).find((s) => s.id === sectionId);
      pushCmd(
        command(
          "Price section",
          () => {
            const s = find();
            if (!s) return;
            if (categoryId) s.priceId = categoryId;
            else delete s.priceId;
          },
          () => {
            const s = find();
            if (!s) return;
            if (before) s.priceId = before;
            else delete s.priceId;
          },
          FULL_CHANGE,
        ),
      );
    },

    /**
     * Put seats on a tier.
     *
     * One command whatever the selection's size — two thousand seats is one
     * undo step, not two thousand.
     */
    setSeatCategory: (seatIds, categoryId) => {
      const seats = seatIds
        .map((id) => nodeById(id))
        .filter((n): n is SeatNode => !!n && isSeat(n));
      if (!seats.length) return;
      const before = seats.map((s) => ({ id: s.id, categoryId: s.metadata.categoryId }));

      pushCmd(
        command(
          "Set price tier",
          () => {
            for (const { id } of before) {
              const seat = nodeById(id);
              if (!seat || !isSeat(seat)) continue;
              if (categoryId) seat.metadata.categoryId = categoryId;
              else seat.metadata.categoryId = undefined;
            }
          },
          () => {
            for (const snapshot of before) {
              const seat = nodeById(snapshot.id);
              if (!seat || !isSeat(seat)) continue;
              seat.metadata.categoryId = snapshot.categoryId;
            }
          },
          NO_REBUILD,
        ),
      );
    },

    /**
     * A price for particular seats, escaping the tiers entirely.
     *
     * `null` clears it, and clearing is not the same as setting zero: a free
     * seat and an unpriced seat are different facts, and collapsing them is how
     * a venue ends up giving away a stand.
     */
    setSeatPriceOverride: (seatIds, price) => {
      const seats = seatIds
        .map((id) => nodeById(id))
        .filter((n): n is SeatNode => !!n && isSeat(n));
      if (!seats.length) return;
      const before = seats.map((s) => ({ id: s.id, price: s.metadata.priceOverride }));

      pushCmd(
        command(
          price === null ? "Clear seat price" : "Price seats",
          () => {
            for (const { id } of before) {
              const seat = nodeById(id);
              if (!seat || !isSeat(seat)) continue;
              if (price === null) delete seat.metadata.priceOverride;
              else seat.metadata.priceOverride = price;
            }
          },
          () => {
            for (const snapshot of before) {
              const seat = nodeById(snapshot.id);
              if (!seat || !isSeat(seat)) continue;
              if (snapshot.price === undefined) delete seat.metadata.priceOverride;
              else seat.metadata.priceOverride = snapshot.price;
            }
          },
          NO_REBUILD,
        ),
      );
    },
  };
}
