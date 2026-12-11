import type { VenueFloor } from "../editor/models/venue";

/**
 * Which floor is on screen.
 *
 * **A floor is a filter, not a zoom level.** A balcony sits over the stalls in
 * world space, so no camera position can distinguish them — one floor is active
 * at a time instead, and everything on another floor leaves the draw pass and
 * the hit test together.
 *
 * "All floors" stays available because it is the honest default and the only
 * view of a venue whose sections have not been placed on a floor yet.
 */
export interface FloorSwitcherProps {
  floors: VenueFloor[];
  activeFloorId: string | null;
  onSelect: (floorId: string | null) => void;
  className?: string;
}

export function FloorSwitcher({
  floors,
  activeFloorId,
  onSelect,
  className,
}: FloorSwitcherProps): JSX.Element | null {
  // Nothing to switch between until a venue actually has floors. Showing a
  // one-button switcher would be chrome that never earns its space.
  if (!floors.length) return null;

  const chip = (active: boolean): string =>
    `rounded-md px-2.5 py-1 text-xs whitespace-nowrap transition-colors ${
      active
        ? "bg-primary text-primary-foreground"
        : "text-muted-foreground hover:bg-muted hover:text-foreground"
    }`;

  return (
    <div
      role="group"
      aria-label="Floor"
      className={`flex shrink-0 items-center gap-0.5 rounded-lg border border-border bg-background p-0.5 ${className ?? ""}`}
    >
      <button
        type="button"
        aria-pressed={activeFloorId === null}
        onClick={() => onSelect(null)}
        className={chip(activeFloorId === null)}
      >
        All floors
      </button>
      {floors.map((f) => (
        <button
          key={f.id}
          type="button"
          aria-pressed={activeFloorId === f.id}
          onClick={() => onSelect(f.id)}
          className={chip(activeFloorId === f.id)}
          title={`Level ${f.level}`}
        >
          {f.name}
        </button>
      ))}
    </div>
  );
}
