import { useCallback, useRef, useState } from "react";
import { BringToFront, ClipboardPaste, Copy, CopyPlus, SendToBack, Trash2 } from "lucide-react";
import { useBundle, useEditorStore, useMountEngine } from "../hooks/useEditor";
import { isSeat } from "../editor/models";
import { RadialMenu } from "./ui/radial-context-menu";
import { BlockHud } from "./BlockHud";

/**
 * Radial node menu. Six fixed wedges, clockwise from the top — the positions
 * never move between right-clicks, which is the whole point of a radial menu.
 * Ids are positional, so the order of this array is the order on the ring.
 */
const NODE_ACTIONS = [
  { id: 0, label: "Duplicate", icon: CopyPlus },
  { id: 1, label: "Copy", icon: Copy },
  { id: 2, label: "Paste", icon: ClipboardPaste },
  { id: 3, label: "Bring to front", icon: BringToFront },
  { id: 4, label: "Send to back", icon: SendToBack },
  { id: 5, label: "Delete", icon: Trash2 },
] as const;

export function CanvasHost(): JSX.Element {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fps = useMountEngine(canvasRef, wrapRef);
  const bundle = useBundle();
  const tool = useEditorStore((s) => s.activeTool);
  const hasClipboard = useEditorStore(
    (s) => (s.clipboard?.nodes.length ?? 0) + (s.clipboard?.blocks.length ?? 0) > 0,
  );

  const items = NODE_ACTIONS.map((a) =>
    a.id === 2 ? { ...a, disabled: !hasClipboard } : { ...a },
  );

  const stats = useEditorStore((s) => s.stats);
  const [cursor, setCursor] = useState(0);
  const [spoken, setSpoken] = useState("");

  /**
   * Keyboard traversal of the seats.
   *
   * Deliberately walks `doc.nodes` in document order rather than by geometry:
   * that is the order rows were created in, which is how someone describing the
   * venue would read it out.
   */
  const onKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      const api = bundle.store.getState();
      const seats = api.doc.nodes.filter(isSeat);
      if (!seats.length) return;

      // Declared without an initialiser: every branch below either assigns it
      // or returns, so a default would be dead.
      let next: number;
      if (e.key === "ArrowRight" || e.key === "ArrowDown") next = (cursor + 1) % seats.length;
      else if (e.key === "ArrowLeft" || e.key === "ArrowUp")
        next = (cursor - 1 + seats.length) % seats.length;
      else if (e.key === "Home") next = 0;
      else if (e.key === "End") next = seats.length - 1;
      else if (e.key === "Enter" || e.key === " ") {
        const seat = seats[Math.min(cursor, seats.length - 1)];
        api.select([seat.id], e.shiftKey ? "add" : "replace");
        setSpoken(`Selected seat ${seat.label}`);
        e.preventDefault();
        return;
      } else return;

      e.preventDefault();
      setCursor(next);
      const seat = seats[next];
      // Bring it into view, so a sighted keyboard user is not left behind.
      bundle.camera.moveTo(seat.x, seat.y);
      bundle.onDirty?.();
      setSpoken(
        `Seat ${seat.label}, row ${seat.row}, ${seat.status}` +
          (seat.metadata.accessible ? ", accessible" : ""),
      );
    },
    [bundle, cursor],
  );

  const run = useCallback(
    (item: { id: number }) => {
      const api = bundle.store.getState();
      switch (item.id) {
        case 0:
          return api.duplicateSelected();
        case 1:
          return api.copySelected();
        case 2:
          return api.paste();
        case 3:
          return api.reorderSelection("front");
        case 4:
          return api.reorderSelection("back");
        case 5:
          return api.deleteSelected();
        default:
          return undefined;
      }
    },
    [bundle],
  );

  /** The engine resolves the right-click before this runs and records what it
   *  landed on; blocks and empty canvas fall through to the list menu. */
  const canOpen = useCallback(() => bundle.contextHit?.kind === "node", [bundle]);

  /** Centre the ring on the node it acts upon rather than on the pointer.
   *  Radix anchors the content 2px right of the pointer, so the shift is the
   *  distance from there to the ring's top-left when centred on the node. */
  const getOffset = useCallback(
    (size: number) => {
      const a = bundle.contextAnchor;
      if (!a) return null;
      return {
        x: a.x - size / 2 - (a.pointerX + 2),
        y: a.y - size / 2 - a.pointerY,
      };
    },
    [bundle],
  );

  return (
    <div
      className="relative min-w-0 flex-1 bg-background"
      ref={wrapRef}
      // Radix preventDefaults when the radial opens; this covers the vetoed
      // case so the native menu never appears over the canvas.
      onContextMenu={(e) => e.preventDefault()}
    >
      {/*
        The canvas is a picture to a screen reader, so the map needs a described
        alternative and a way through it that is not a mouse. This region is the
        keyboard's entry point: arrow keys walk the seats in document order,
        Enter selects, and the live text says what is focused. It is not a full
        substitute for the visual editor, but it is the difference between
        "unusable without a mouse" and "navigable".
      */}
      <div
        role="application"
        aria-label={`Seatmap: ${stats.seats} seats, ${stats.blocks} blocks`}
        aria-describedby="seatmap-a11y-help"
        tabIndex={0}
        onKeyDown={onKeyDown}
        className="absolute inset-0 outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
      <p id="seatmap-a11y-help" className="sr-only">
        Use the left and right arrow keys to move between seats, Home and End for the first and
        last, and Enter to select the focused seat.
      </p>
      <p aria-live="polite" className="sr-only">
        {spoken}
      </p>

      <RadialMenu
        menuItems={items}
        onSelect={run}
        canOpen={canOpen}
        getOffset={getOffset}
        triggerClassName="absolute inset-0"
        size={236}
        bandWidth={46}
      >
        <canvas ref={canvasRef} className={`stage tool-${tool}`} />
      </RadialMenu>
      <BlockHud />
      <div className="pointer-events-none absolute bottom-3 left-3 flex items-center gap-2 rounded-md border border-border bg-surface/85 px-2.5 py-1 text-[11px] backdrop-blur">
        <span className="font-mono">{fps} fps</span>
        <span className="text-muted-foreground">·</span>
        <span className="text-muted-foreground">{tool}</span>
      </div>
    </div>
  );
}
