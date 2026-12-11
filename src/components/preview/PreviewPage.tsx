import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Maximize, ZoomIn, ZoomOut } from "lucide-react";
import type { Point, SeatNode } from "../../editor/models";
import { isSeat } from "../../editor/models";
import { unionRects } from "../../editor/models/geometry";
import { sortedFloors } from "../../editor/models/venue";
import type { Camera } from "../../editor/engine/Camera";
import { useEditorStore } from "../../hooks/useEditor";
import { navigate } from "../../routes";
import { PreviewEngine, type PreviewState, type PreviewView } from "../../preview/PreviewEngine";
import { buildAvailability, tallyAvailability } from "../../preview/availability";
import { buildLookup, describeSeat, summarise, togglePick } from "../../preview/basket";
import {
  blockSummaries,
  fitProjection,
  type BlockSummary,
  type Projection,
  type ZoomLevel,
} from "../../preview/levels";
import { Button } from "../ui/button";
import { SeatCard } from "./SeatCard";
import { BasketPanel } from "./BasketPanel";
import { BlockOverlay } from "./BlockOverlay";
import { FloorSwitcher } from "../FloorSwitcher";
import { MINIMAP_HEIGHT, MINIMAP_WIDTH, MiniMap } from "./MiniMap";

/**
 * The public face of a venue: the map, and nothing you can break.
 *
 * Same document as the editor, read-only. Nothing on this page dispatches a
 * store action, which is why it can share the document without a copy — the
 * only state it owns is which seats this buyer has picked, and where they are
 * looking.
 */

interface Hover {
  seat: SeatNode;
  anchor: Point;
}

const LEGEND = [
  { key: "available", label: "Available", token: "var(--pick-free, #5b7089)" },
  { key: "picked", label: "Your seats", token: "var(--pick-picked, #3fb37f)" },
  { key: "reserved", label: "Taken", token: "var(--pick-taken, #7a5a3c)" },
  { key: "unavailable", label: "Not for sale", token: "var(--pick-blocked, #23272e)" },
] as const;

const LEVELS: { level: ZoomLevel; label: string; hint: string }[] = [
  { level: 1, label: "Venue", hint: "Every section, and what is left in it" },
  { level: 2, label: "Hall", hint: "Seats and their status, without numbers" },
  { level: 3, label: "Seats", hint: "Choosing seats in one section" },
];

/** How far off-screen a block card may sit before it is hidden. */
const CARD_MARGIN = 220;

export function PreviewPage(): JSX.Element {
  const doc = useEditorStore((s) => s.doc);
  const labelsVisible = useEditorStore((s) => s.labelsVisible);

  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<PreviewEngine | null>(null);

  const [picked, setPicked] = useState<string[]>([]);
  const [hover, setHover] = useState<Hover | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [spoken, setSpoken] = useState("");
  const [cursor, setCursor] = useState(0);
  const [view, setView] = useState<PreviewView>({ level: 1, focusBlockId: null });
  // The buyer's own floor choice. Kept here rather than read from the editor's
  // store: the preview is read-only, and switching floors while browsing must
  // not move the editor's view underneath whoever is working in it.
  const [activeFloorId, setActiveFloorId] = useState<string | null>(null);
  const floors = useMemo(() => sortedFloors(doc), [doc]);

  // The 15% is derived from the document, not written into it. Recomputed only
  // when the document changes, so it is stable while someone is choosing.
  const availability = useMemo(() => buildAvailability(doc), [doc]);
  const lookup = useMemo(() => buildLookup(doc), [doc]);
  const tally = useMemo(() => tallyAvailability(availability), [availability]);
  const pickedSet = useMemo(() => new Set(picked), [picked]);
  const summary = useMemo(
    () => summarise(doc, picked, availability, lookup),
    [doc, picked, availability, lookup],
  );
  const summaries = useMemo(
    () => blockSummaries(doc, availability, pickedSet, activeFloorId),
    [doc, availability, pickedSet, activeFloorId],
  );
  const projection = useMemo<Projection | null>(
    () => fitProjection(unionRects(summaries.map((s) => s.bounds)), MINIMAP_WIDTH, MINIMAP_HEIGHT),
    [summaries],
  );
  const focusBlock = useMemo(
    () => summaries.find((s) => s.block.id === view.focusBlockId) ?? null,
    [summaries, view.focusBlockId],
  );

  const allSeats = useMemo(() => doc.nodes.filter(isSeat), [doc]);
  /** What the arrow keys walk at the seat level: only the section in play. */
  const traversable = useMemo(() => {
    if (view.level < 3 || !focusBlock) return allSeats;
    const members = new Set(focusBlock.block.nodeIds);
    return allSeats.filter((s) => members.has(s.id));
  }, [allSeats, view.level, focusBlock]);

  /**
   * The engine reads through this ref every frame.
   *
   * A ref rather than a dependency: the engine is mounted once and must not be
   * torn down and rebuilt every time a seat is picked, which would reset the
   * camera under the buyer's hands. Written in an effect rather than during
   * render — a render can be discarded, and a ref written from one that was
   * would leave the canvas painting state React threw away.
   */
  const stateRef = useRef<PreviewState>({
    document: doc,
    availability,
    picked: pickedSet,
    labelsVisible,
    activeFloorId,
  });
  useEffect(() => {
    stateRef.current = {
      document: doc,
      availability,
      picked: pickedSet,
      labelsVisible,
      activeFloorId,
    };
    engineRef.current?.markDirty();
  }, [doc, availability, pickedSet, labelsVisible, activeFloorId]);

  /* ------------------------------------------------------------------ *
   * Overlays that follow the camera without a React render per frame.
   *
   * React renders the cards and the mini-map once per document or basket
   * change and hands their elements back here; the engine's frame callback
   * then writes transforms straight onto them. Positioning them through state
   * would put a render on the pan path, which is the one thing this
   * architecture exists to avoid. The callback only ever writes — reading
   * layout back from it would force a reflow every frame.
   * ------------------------------------------------------------------ */
  const cardRefs = useRef(new Map<string, HTMLDivElement>());
  const viewportRectRef = useRef<SVGRectElement | null>(null);
  const summariesRef = useRef<BlockSummary[]>(summaries);
  const projectionRef = useRef<Projection | null>(projection);
  useEffect(() => {
    summariesRef.current = summaries;
    projectionRef.current = projection;
    // Also keyed on the view: a level change mounts or unmounts the overlays,
    // and their elements only exist after this commit. Without a frame
    // requested here the cards would stay hidden — the engine marked itself
    // dirty before React had rendered them — until the camera next moved.
    engineRef.current?.markDirty();
  }, [summaries, projection, view.level, view.focusBlockId]);

  const registerCard = useCallback((blockId: string, el: HTMLDivElement | null) => {
    if (el) cardRefs.current.set(blockId, el);
    else cardRefs.current.delete(blockId);
  }, []);

  const onFrame = useCallback((camera: Camera) => {
    const cards = cardRefs.current;
    if (cards.size) {
      for (const s of summariesRef.current) {
        const el = cards.get(s.block.id);
        if (!el) continue;
        const p = camera.worldToScreen(s.block.x, s.block.y);
        const off =
          p.x < -CARD_MARGIN ||
          p.y < -CARD_MARGIN ||
          p.x > camera.viewportW + CARD_MARGIN ||
          p.y > camera.viewportH + CARD_MARGIN;
        el.style.visibility = off ? "hidden" : "visible";
        el.style.opacity = off ? "0" : "1";
        // The centring is part of the inline transform rather than a utility
        // class, because writing `transform` here would override the class.
        if (!off) el.style.transform = `translate3d(${p.x}px, ${p.y}px, 0) translate(-50%, -50%)`;
      }
    }

    const rect = viewportRectRef.current;
    const proj = projectionRef.current;
    if (rect && proj) {
      const vp = camera.worldViewport();
      rect.setAttribute("x", String(vp.x * proj.scale + proj.offsetX));
      rect.setAttribute("y", String(vp.y * proj.scale + proj.offsetY));
      rect.setAttribute("width", String(Math.max(2, vp.width * proj.scale)));
      rect.setAttribute("height", String(Math.max(2, vp.height * proj.scale)));
    }
  }, []);

  const say = useCallback((message: string) => {
    setNotice(message);
    setSpoken(message);
    window.setTimeout(() => setNotice((current) => (current === message ? null : current)), 2200);
  }, []);

  // Read outside the state updater below: React invokes an updater twice under
  // StrictMode, and announcing "added seat A12" twice is the mild version of
  // what that does to a function with side effects. `pick` keeps this ahead of
  // the effect itself, so two fast clicks still see each other.
  const pickedRef = useRef(picked);
  useEffect(() => {
    pickedRef.current = picked;
  }, [picked]);

  /** Add or remove one seat. The only mutation this page performs. */
  const pick = useCallback(
    (seat: SeatNode) => {
      const state = availability.get(seat.id) ?? "available";
      const result = togglePick(pickedRef.current, seat.id, state);
      if (!result.ok) {
        say(
          result.reason === "full"
            ? "That is as many seats as one order can hold."
            : `Seat ${seat.label} is not available.`,
        );
        return;
      }
      pickedRef.current = result.picked;
      setPicked(result.picked);
      setSpoken(result.added ? `Added seat ${seat.label}` : `Removed seat ${seat.label}`);
    },
    [availability, say],
  );

  // Latest `pick` without remounting the engine, same reasoning as `stateRef`.
  const pickRef = useRef(pick);
  useEffect(() => {
    pickRef.current = pick;
  }, [pick]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;

    const engine = new PreviewEngine(canvas, {
      getState: () => stateRef.current,
      onHover: (seat, anchor) => setHover(seat && anchor ? { seat, anchor } : null),
      onPick: (seat) => pickRef.current(seat),
      onView: (next) => {
        setView(next);
        // The cursor indexes a list that changes with the level and the
        // section, so it restarts whenever the view does. Reset here rather
        // than in an effect watching `view`: this is the event that changed
        // it, and an effect would be a second render chasing the first.
        setCursor(0);
      },
      onFrame,
    });
    engineRef.current = engine;
    engine.resize();
    // Instant: the opening view has nothing to fly from, and animating it
    // would only delay the first thing the buyer sees.
    engine.fit(false);
    setView(engine.view);

    const ro = new ResizeObserver(() => engine.resize());
    ro.observe(wrap);
    return () => {
      ro.disconnect();
      engine.dispose();
      engineRef.current = null;
    };
  }, [onFrame]);

  // A document edited in the other tab, or restored from storage after mount.
  useEffect(() => {
    engineRef.current?.syncDocument(doc);
  }, [doc]);

  // Switching floor re-frames the venue. The camera was very likely sitting
  // over a block that has just been filtered away, and leaving it there would
  // show an empty stage with no way to tell why.
  useEffect(() => {
    engineRef.current?.fit();
  }, [activeFloorId]);

  /**
   * Keyboard traversal, mirroring the editor's: the canvas is a hole in the
   * accessibility tree, so without this the map is mouse-only — and a seat
   * picker that cannot be used without a mouse is the surface most likely to
   * carry a legal requirement.
   *
   * It follows the levels rather than ignoring them. Above the seat level the
   * arrows walk *sections* and Enter goes one level in, which is exactly what a
   * click does there; only at the seat level do they walk seats and hold one.
   */
  const onKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      const engine = engineRef.current;
      if (!engine) return;
      const sections = summariesRef.current;
      const length = view.level < 3 ? sections.length : traversable.length;
      if (!length) return;

      let next: number;
      if (e.key === "ArrowRight" || e.key === "ArrowDown") next = (cursor + 1) % length;
      else if (e.key === "ArrowLeft" || e.key === "ArrowUp") next = (cursor - 1 + length) % length;
      else if (e.key === "Home") next = 0;
      else if (e.key === "End") next = length - 1;
      else if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        const at = Math.min(cursor, length - 1);
        if (view.level < 3) {
          const section = sections[at];
          engine.goToLevel(view.level === 1 ? 2 : 3, section.block.id);
          setSpoken(`Opened ${section.block.name}`);
        } else {
          pick(traversable[at]);
        }
        return;
      } else if (e.key === "Escape" && view.level === 3) {
        e.preventDefault();
        engine.goToLevel(2);
        setSpoken("Back to the hall view");
        return;
      } else return;

      e.preventDefault();
      setCursor(next);

      if (view.level < 3) {
        const section = sections[next];
        engine.goToLevel(view.level, section.block.id);
        setSpoken(
          `${section.block.name}, ${section.available} of ${section.seats} seats available`,
        );
        return;
      }

      const seat = traversable[next];
      engine.focusSeat(seat);
      setHover(null);
      const info = describeSeat(seat, availability.get(seat.id) ?? "available", lookup);
      setSpoken(
        `Seat ${info.label}, row ${info.row}${info.block ? `, ${info.block}` : ""}, ` +
          `${info.availability}${info.price !== null ? `, ${info.price}` : ""}`,
      );
    },
    [view.level, traversable, cursor, availability, lookup, pick],
  );

  const hoverInfo = hover
    ? describeSeat(hover.seat, availability.get(hover.seat.id) ?? "available", lookup)
    : null;

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center gap-3 border-b border-border bg-surface px-4 py-2.5">
        <Button size="sm" variant="ghost" onClick={() => navigate("editor")}>
          <ArrowLeft size={14} />
          Editor
        </Button>
        <div className="mx-1 h-5 w-px bg-border" />
        <div className="min-w-0">
          <h1 className="truncate text-sm font-semibold text-foreground">
            {doc.name || "Untitled venue"}
          </h1>
          <p className="truncate text-[11px] text-muted-foreground">
            {focusBlock ? `${focusBlock.block.name} · ` : ""}
            {tally.available} of {tally.total} seats available
          </p>
        </div>

        {/* The three views as a control, rather than something to discover by
            scrolling a wheel at exactly the right speed. */}
        <div
          role="group"
          aria-label="Zoom level"
          className="ml-4 flex shrink-0 items-center rounded-lg border border-border bg-background p-0.5"
        >
          {LEVELS.map((l) => (
            <button
              key={l.level}
              type="button"
              title={l.hint}
              aria-pressed={view.level === l.level}
              onClick={() => engineRef.current?.goToLevel(l.level)}
              className={`rounded-md px-2.5 py-1 text-xs transition-colors ${
                view.level === l.level
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground"
              }`}
            >
              {l.label}
            </button>
          ))}
        </div>

        <div className="ml-auto flex items-center gap-3">
          <FloorSwitcher
            floors={floors}
            activeFloorId={activeFloorId}
            onSelect={setActiveFloorId}
          />
          <ul className="hidden items-center gap-3 text-[11px] text-muted-foreground lg:flex">
            {LEGEND.map((l) => (
              <li key={l.key} className="flex items-center gap-1.5">
                <span
                  className="inline-block size-2.5 rounded-sm border border-border"
                  style={{ background: l.token }}
                />
                {l.label}
              </li>
            ))}
          </ul>
          <div className="flex items-center gap-1">
            <Button
              size="icon-sm"
              variant="outline"
              aria-label="Zoom out"
              onClick={() => engineRef.current?.zoomBy(1 / 1.2)}
            >
              <ZoomOut size={14} />
            </Button>
            <Button
              size="icon-sm"
              variant="outline"
              aria-label="Zoom in"
              onClick={() => engineRef.current?.zoomBy(1.2)}
            >
              <ZoomIn size={14} />
            </Button>
            <Button
              size="icon-sm"
              variant="outline"
              aria-label="Fit venue"
              onClick={() => engineRef.current?.fit()}
            >
              <Maximize size={14} />
            </Button>
          </div>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        <div ref={wrapRef} className="relative min-w-0 flex-1 bg-background">
          {/*
            The keyboard entry point sits *under* the canvas, not over it.
            Both fill the wrapper, so a later sibling would take every pointer
            event and the map would look alive but never respond to a click.
          */}
          <div
            role="application"
            aria-label={`Seating plan for ${doc.name || "this venue"}: ${tally.available} of ${tally.total} seats available`}
            aria-describedby="preview-a11y-help"
            tabIndex={0}
            onKeyDown={onKeyDown}
            className="absolute inset-0 outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          <canvas ref={canvasRef} className="stage" />
          <p id="preview-a11y-help" className="sr-only">
            {view.level < 3
              ? "Use the arrow keys to move between sections and Enter to open one."
              : "Use the arrow keys to move between seats, Enter to add or remove the focused seat, and Escape to go back to the hall view."}
          </p>
          <p aria-live="polite" className="sr-only">
            {spoken}
          </p>

          {/* At the venue level the sections carry all the information there is,
              so each one states it. */}
          {view.level === 1 && <BlockOverlay summaries={summaries} register={registerCard} />}

          {view.level === 3 && projection && (
            <MiniMap
              summaries={summaries}
              projection={projection}
              focusBlockId={view.focusBlockId}
              onFocus={(id) => engineRef.current?.focusBlock(id)}
              viewportRef={(el) => {
                viewportRectRef.current = el;
              }}
            />
          )}

          {allSeats.length === 0 && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <p className="max-w-xs text-center text-xs leading-relaxed text-muted-foreground">
                This venue has no seats yet. Draw some in the editor and they will appear here.
              </p>
            </div>
          )}

          <div className="pointer-events-none absolute right-3 bottom-3 rounded-md border border-border bg-surface/85 px-2.5 py-1 text-[11px] text-muted-foreground backdrop-blur">
            {LEVELS[view.level - 1].hint}
          </div>

          {notice && (
            <div
              role="status"
              className="pointer-events-none absolute bottom-4 left-1/2 -translate-x-1/2 rounded-md border border-border bg-surface/95 px-3 py-1.5 text-xs shadow-lg backdrop-blur"
            >
              {notice}
            </div>
          )}
        </div>

        <BasketPanel
          summary={summary}
          onRemove={(id) => setPicked(pickedRef.current.filter((s) => s !== id))}
          onClear={() => setPicked([])}
        />
      </div>

      {hover && hoverInfo && (
        <SeatCard info={hoverInfo} anchor={hover.anchor} picked={pickedSet.has(hover.seat.id)} />
      )}
    </div>
  );
}
