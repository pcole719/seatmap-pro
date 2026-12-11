import { Accessibility, Ban, EyeOff, Ticket } from "lucide-react";
import type { Point } from "../../editor/models";
import type { SeatInfo } from "../../preview/basket";
import { formatPrice } from "../../preview/basket";

/**
 * The card that appears over a hovered seat.
 *
 * Anchored to the *seat*, not to the cursor: it is placed once when the pointer
 * enters a seat and does not move again until a different seat is entered. That
 * is what keeps hover off the per-frame path — see `PreviewEngine.onHover`.
 *
 * `pointer-events-none` throughout, so the card can never sit between the
 * pointer and the seat it describes and swallow the click.
 */
export interface SeatCardProps {
  info: SeatInfo;
  anchor: Point;
  picked: boolean;
}

const AVAILABILITY_TEXT: Record<SeatInfo["availability"], string> = {
  available: "Available",
  reserved: "Already taken",
  unavailable: "Not for sale",
};

export function SeatCard({ info, anchor, picked }: SeatCardProps): JSX.Element {
  const tone =
    info.availability === "available"
      ? "text-[--pick-picked]"
      : info.availability === "reserved"
        ? "text-[--pick-taken]"
        : "text-muted-foreground";

  return (
    <div
      role="tooltip"
      className="pointer-events-none fixed z-50 w-52 -translate-x-1/2 -translate-y-full rounded-lg border border-border bg-surface/95 p-2.5 text-xs shadow-xl backdrop-blur"
      // Positioned in viewport coordinates because the anchor comes from the
      // canvas's bounding rect, which is already viewport-relative.
      style={{ left: anchor.x, top: anchor.y - 10 }}
    >
      <div className="flex items-baseline justify-between gap-2">
        <span className="font-mono text-sm text-foreground">{info.label}</span>
        {info.category && (
          <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
            <span
              className="inline-block size-2 rounded-full"
              style={{ background: info.category.color }}
            />
            {info.category.name}
          </span>
        )}
      </div>

      <div className="mt-1 text-[11px] text-muted-foreground">
        {info.block ? `${info.block} · ` : ""}Row {info.row} · Seat {info.column}
      </div>

      <div className={`mt-1.5 flex items-center gap-1.5 text-[11px] ${tone}`}>
        {info.availability === "available" ? <Ticket size={12} /> : <Ban size={12} />}
        {picked ? "In your selection — click to remove" : AVAILABILITY_TEXT[info.availability]}
      </div>

      {(info.accessible || info.obstructed) && (
        <div className="mt-1.5 flex flex-wrap gap-2 text-[11px] text-muted-foreground">
          {info.accessible && (
            <span className="flex items-center gap-1">
              <Accessibility size={12} /> Accessible
            </span>
          )}
          {info.obstructed && (
            <span className="flex items-center gap-1">
              <EyeOff size={12} /> Restricted view
            </span>
          )}
        </div>
      )}

      {info.price !== null && (
        <div className="mt-2 border-t border-border pt-1.5 font-mono text-sm text-foreground">
          {formatPrice(info.price)}
        </div>
      )}
    </div>
  );
}
