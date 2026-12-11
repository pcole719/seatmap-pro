import type { BlockSummary } from "../../preview/levels";

/**
 * The venue-level cards: one frosted panel per section, naming it and saying
 * what is left in it.
 *
 * At this zoom the seats are two pixels across and tell you nothing, so the
 * counts have to be written out. The card is the block's label, which is why
 * the renderer stops drawing block names at level 1 — two labels for one
 * section is one too many.
 *
 * **The cards do not re-render as the camera moves.** React renders this list
 * once per document or basket change; `PreviewPage` then writes each card's
 * `transform` directly on every painted frame. Positioning them through state
 * would put a React render on the pan path, which is the one thing the canvas
 * architecture exists to avoid.
 *
 * They are also `pointer-events-none` throughout: a card must never sit between
 * the pointer and the map and swallow a drag.
 */
export interface BlockOverlayProps {
  summaries: BlockSummary[];
  /** Hands each card's element back so the frame loop can position it. */
  register: (blockId: string, el: HTMLDivElement | null) => void;
}

export function BlockOverlay({ summaries, register }: BlockOverlayProps): JSX.Element {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      {summaries.map((s) => {
        const soldOut = s.seats > 0 && s.available === 0;
        return (
          <div
            key={s.block.id}
            ref={(el) => register(s.block.id, el)}
            // Positioned by the frame loop, which also fades it in: hidden
            // until that has run once, so a card never flashes at the origin
            // on the first paint.
            style={{ left: 0, top: 0, visibility: "hidden", opacity: 0 }}
            className="absolute w-max min-w-[8.5rem] max-w-[13rem] rounded-lg border border-border/70 bg-surface/55 px-3 py-2 text-center shadow-lg backdrop-blur-md transition-opacity duration-200"
          >
            <div className="truncate text-xs font-semibold text-foreground">{s.block.name}</div>
            <div className="mt-0.5 font-mono text-[11px] text-muted-foreground">
              {s.seats} {s.seats === 1 ? "seat" : "seats"}
            </div>
            <div
              className={`mt-1 font-mono text-sm ${soldOut ? "text-muted-foreground" : "text-[--pick-picked]"}`}
            >
              {soldOut ? "Sold out" : `${s.available} left`}
            </div>
            {s.picked > 0 && (
              <div className="mt-1 rounded bg-[--pick-picked]/15 px-1.5 py-0.5 text-[11px] text-[--pick-picked]">
                {s.picked} in your selection
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
