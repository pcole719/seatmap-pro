import type { BlockSummary, Projection } from "../../preview/levels";

/**
 * The way out of a block.
 *
 * At the seat level the camera is held inside one section, which is right for
 * choosing a seat and useless for choosing a section. This is the other half of
 * that trade: the whole house at a glance, the section you are in picked out,
 * and one click to move to another.
 *
 * The viewport box is positioned by the frame loop through a ref, for the same
 * reason the block cards are — a mini-map that re-rendered React on every pan
 * would cost more than the map it summarises.
 */
export const MINIMAP_WIDTH = 184;
export const MINIMAP_HEIGHT = 124;

export interface MiniMapProps {
  summaries: BlockSummary[];
  projection: Projection;
  focusBlockId: string | null;
  onFocus: (blockId: string) => void;
  /** Receives the viewport rectangle so the frame loop can move it. */
  viewportRef: (el: SVGRectElement | null) => void;
}

export function MiniMap({
  summaries,
  projection,
  focusBlockId,
  onFocus,
  viewportRef,
}: MiniMapProps): JSX.Element {
  const { scale, offsetX, offsetY } = projection;

  return (
    <div className="pick-fade-in absolute bottom-3 left-3 rounded-lg border border-border bg-surface/90 p-1.5 shadow-xl backdrop-blur">
      <svg
        width={MINIMAP_WIDTH}
        height={MINIMAP_HEIGHT}
        role="group"
        aria-label="Venue mini-map: choose another section"
        className="block"
      >
        {summaries.map((s) => {
          const focused = s.block.id === focusBlockId;
          const soldOut = s.seats > 0 && s.available === 0;
          return (
            <rect
              key={s.block.id}
              x={s.bounds.x * scale + offsetX}
              y={s.bounds.y * scale + offsetY}
              // A three-pixel floor: a narrow side block would otherwise be a
              // hairline nobody can hit.
              width={Math.max(3, s.bounds.width * scale)}
              height={Math.max(3, s.bounds.height * scale)}
              rx={2}
              className="cursor-pointer transition-opacity hover:opacity-100"
              fill={
                focused
                  ? "var(--pick-picked, #3fb37f)"
                  : soldOut
                    ? "var(--pick-blocked, #23272e)"
                    : "var(--pick-free, #5b7089)"
              }
              opacity={focused ? 0.95 : 0.55}
              stroke={focused ? "var(--pick-picked-ring, #eafff5)" : "transparent"}
              strokeWidth={focused ? 1.5 : 0}
              onClick={() => onFocus(s.block.id)}
            >
              <title>
                {s.block.name} — {soldOut ? "sold out" : `${s.available} of ${s.seats} left`}
              </title>
            </rect>
          );
        })}
        {/* Where the buyer is looking. Moved by the frame loop, never by React. */}
        <rect
          ref={viewportRef}
          x={0}
          y={0}
          width={0}
          height={0}
          fill="none"
          stroke="var(--pick-focus, #e4e9f0)"
          strokeWidth={1}
          pointerEvents="none"
        />
      </svg>
    </div>
  );
}
