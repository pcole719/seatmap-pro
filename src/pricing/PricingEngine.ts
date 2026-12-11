import type { Block, Point, SeatmapDocument } from "../editor/models";
import { isSeat } from "../editor/models";
import { Camera } from "../editor/engine/Camera";
import { SpatialIndex } from "../editor/engine/SpatialIndex";
import { documentBounds, hitNode, hitTolerance } from "../editor/models/geometry";
import { invalidatePalette } from "../editor/engine/palette";
import { priceContext, resolvePrice, type ResolvedPrice } from "../editor/models/pricing";
import { hiddenBlockIds, hiddenNodeIds } from "../editor/models/venue";
import { PricingRenderer } from "./PricingRenderer";
import {
  applyGesture,
  handleAt,
  laneHandles,
  seatScale,
  seatsAlong,
  seatsInBlock,
  seatsInColumn,
  seatsInRow,
  type LaneHandle,
} from "./selection";

/**
 * The pricing view's canvas.
 *
 * A third engine, not a mode. The preview taught the rule: sharing one class
 * puts an "am I pricing?" branch into every drag, gizmo and tool path, and that
 * branch is how a special-purpose view slowly becomes the editor again. This
 * one shares the camera, the spatial index, the hit test and the palette;
 * everything else is its own.
 *
 * **The paint set lives here, not in the store.** Dragging across two thousand
 * seats writes nothing and re-renders no React — the same rule as the editor's
 * marquee `pendingSelection`. The store is written once, on Apply, as a single
 * command.
 */
export interface PricingState {
  document: SeatmapDocument;
  activeFloorId: string | null;
}

export interface PricingCallbacks {
  getState: () => PricingState;
  /**
   * The paint set changed size mid-gesture.
   *
   * A raw number, expected to be written straight to the DOM. Routing it
   * through React state would put a render on the pointer path, which is
   * exactly what the acceptance criterion forbids.
   */
  onCount: (count: number) => void;
  /** A gesture finished. Safe to re-render React on this. */
  onCommit: (ids: string[]) => void;
}

const DRAG_SLOP = 3;

export class PricingEngine {
  readonly camera: Camera;
  readonly index = new SpatialIndex();
  private readonly renderer: PricingRenderer;
  private raf = 0;
  private dirty = true;
  private dpr = Math.min(window.devicePixelRatio || 1, 2);

  private selected = new Set<string>();
  private prices = new Map<string, ResolvedPrice>();
  private tierColours = new Map<string, string>();
  private seatSize = 24;
  private rev = -1;

  private painting: { mode: "add" | "remove"; last: Point } | null = null;
  private panning: { camX: number; camY: number } | null = null;
  private downAt: Point | null = null;
  private moved = false;
  private pointers = new Map<number, Point>();
  private pinch: { d: number; cx: number; cy: number } | null = null;
  private themeWatch: (() => void) | null = null;
  /** Handles for the block the pointer is over. Recomputed on hover change
   *  only, never per frame: they walk the block's seats. */
  private handles: readonly LaneHandle[] = [];
  private handleBlockId: string | null = null;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly callbacks: PricingCallbacks,
  ) {
    const doc = callbacks.getState().document;
    this.camera = new Camera({ ...doc.camera });
    this.renderer = new PricingRenderer(canvas);
    this.syncDocument(doc);
    this.canvas.style.cursor = "crosshair";
    this.bind();
    this.watchTheme();
    this.raf = requestAnimationFrame(this.loop);
  }

  /** Rebuild the index, the resolved prices and the tier colours. */
  syncDocument(doc: SeatmapDocument): void {
    this.index.build(doc.nodes);
    this.seatSize = seatScale(doc);
    this.tierColours = new Map((doc.categories ?? []).map((c) => [c.id, c.color] as const));

    // Resolved once per document, never per frame: the chain walks sections and
    // blocks, and at 10k seats doing it in the draw loop would cost more than
    // the drawing.
    const ctx = priceContext(doc);
    this.prices = new Map();
    for (const n of doc.nodes) if (isSeat(n)) this.prices.set(n.id, resolvePrice(n, ctx));
    // The handles describe seats that may have just moved or been renumbered.
    this.handleBlockId = null;
    this.handles = [];
    this.markDirty();
  }

  private watchTheme(): void {
    const repaint = (): void => {
      invalidatePalette();
      this.markDirty();
    };
    const media = window.matchMedia?.("(prefers-color-scheme: dark)");
    media?.addEventListener("change", repaint);
    const observer = new MutationObserver(repaint);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "data-theme", "style"],
    });
    this.themeWatch = () => {
      media?.removeEventListener("change", repaint);
      observer.disconnect();
    };
  }

  dispose(): void {
    cancelAnimationFrame(this.raf);
    this.unbind();
    this.themeWatch?.();
    this.themeWatch = null;
  }

  markDirty(): void {
    this.dirty = true;
  }

  resize(): void {
    const r = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.camera.setViewport(r.width, r.height);
    this.renderer.resize(r.width, r.height, this.dpr);
    this.markDirty();
  }

  fit(): void {
    const doc = this.doc();
    this.camera.fit(documentBounds(doc.nodes, doc.blocks));
    this.markDirty();
  }

  zoomBy(factor: number): void {
    this.camera.zoomBy(factor);
    this.markDirty();
  }

  /* --------------------------- the paint set --------------------------- */

  get selection(): string[] {
    return [...this.selected];
  }

  /** Replace the paint set outright — Clear, or a Select all. */
  setSelection(ids: readonly string[]): void {
    this.selected = new Set(ids);
    this.callbacks.onCount(this.selected.size);
    this.callbacks.onCommit([...this.selected]);
    this.markDirty();
  }

  /** Fold a gesture's result in, additively across gestures. */
  addGesture(ids: readonly string[], mode: "add" | "remove" = "add"): void {
    this.selected = applyGesture(this.selected, ids, mode);
    this.callbacks.onCount(this.selected.size);
    this.markDirty();
  }

  private doc(): SeatmapDocument {
    return this.callbacks.getState().document;
  }

  private hidden(): { nodes: ReadonlySet<string>; blocks: ReadonlySet<string> } {
    const state = this.callbacks.getState();
    return {
      nodes: hiddenNodeIds(state.document, state.activeFloorId),
      blocks: hiddenBlockIds(state.document, state.activeFloorId),
    };
  }

  private seatAt(world: Point): string | null {
    const slack = hitTolerance(this.camera.state.zoom);
    const hidden = this.hidden().nodes;
    for (const n of this.index.queryPoint(world)) {
      if (!n.visible || !isSeat(n) || hidden.has(n.id)) continue;
      if (hitNode(n, world, slack)) return n.id;
    }
    return null;
  }

  private blockAt(world: Point): Block | null {
    const doc = this.doc();
    const hidden = this.hidden().blocks;
    for (let i = doc.blocks.length - 1; i >= 0; i--) {
      const b = doc.blocks[i];
      if (!b.visible || hidden.has(b.id)) continue;
      const left = b.x - b.width / 2;
      const top = b.y - b.height / 2;
      if (
        world.x >= left &&
        world.x <= left + b.width &&
        world.y >= top &&
        world.y <= top + b.height
      )
        return b;
    }
    return null;
  }

  /* ------------------------------ input ------------------------------ */

  private bind(): void {
    this.canvas.addEventListener("pointerdown", this.onDown);
    window.addEventListener("pointermove", this.onMove);
    window.addEventListener("pointerup", this.onUp);
    this.canvas.addEventListener("wheel", this.onWheel, { passive: false });
  }

  private unbind(): void {
    this.canvas.removeEventListener("pointerdown", this.onDown);
    window.removeEventListener("pointermove", this.onMove);
    window.removeEventListener("pointerup", this.onUp);
    this.canvas.removeEventListener("wheel", this.onWheel);
  }

  private pos(e: PointerEvent): Point {
    const r = this.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  private onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    const r = this.canvas.getBoundingClientRect();
    this.camera.zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * 0.0015));
    this.markDirty();
  };

  private onDown = (e: PointerEvent): void => {
    this.canvas.setPointerCapture?.(e.pointerId);
    const p = this.pos(e);
    this.pointers.set(e.pointerId, p);
    if (this.pointers.size === 2) {
      this.startPinch();
      return;
    }
    this.downAt = p;
    this.moved = false;

    // The middle button and space-free right-drag pan; the left button paints.
    if (e.button === 1) {
      this.panning = { camX: this.camera.state.x, camY: this.camera.state.y };
      return;
    }
    const world = this.camera.screenToWorld(p.x, p.y);
    const mode = e.altKey ? "remove" : "add";

    // A handle takes the whole lane and ends the gesture there — it is a
    // click target, not something to drag across.
    const handle = handleAt(this.handles, world);
    if (handle) {
      const doc = this.doc();
      const hidden = this.hidden().nodes;
      const ids = (
        handle.kind === "row" ? seatsInRow(doc, handle.id) : seatsInColumn(doc, handle.id)
      ).filter((id) => !hidden.has(id));
      this.addGesture(ids, mode);
      this.callbacks.onCommit([...this.selected]);
      this.downAt = null;
      return;
    }

    this.painting = { mode, last: world };
    const seat = this.seatAt(world);
    if (seat) this.addGesture([seat], this.painting.mode);
  };

  private onMove = (e: PointerEvent): void => {
    const p = this.pos(e);
    if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, p);
    if (this.pointers.size === 2) {
      this.updatePinch();
      return;
    }
    if (!this.downAt) {
      this.updateHandles(this.camera.screenToWorld(p.x, p.y));
      return;
    }

    const dx = p.x - this.downAt.x;
    const dy = p.y - this.downAt.y;
    if (!this.moved && Math.hypot(dx, dy) > DRAG_SLOP) this.moved = true;
    if (!this.moved) return;

    if (this.panning) {
      this.camera.state.x = this.panning.camX - dx / this.camera.state.zoom;
      this.camera.state.y = this.panning.camY - dy / this.camera.state.zoom;
      this.camera.notify();
      this.markDirty();
      return;
    }

    if (!this.painting) return;
    const world = this.camera.screenToWorld(p.x, p.y);
    // Sampled along the segment, not at the pointer: a fast drag covers a
    // hundred pixels a frame and would otherwise leave a dotted line of misses.
    const ids = seatsAlong(
      this.index,
      this.painting.last,
      world,
      this.camera.state.zoom,
      this.seatSize,
    );
    this.painting.last = world;
    if (ids.length) {
      const hidden = this.hidden().nodes;
      this.addGesture(hidden.size ? ids.filter((id) => !hidden.has(id)) : ids, this.painting.mode);
    }
  };

  private onUp = (e: PointerEvent): void => {
    this.pointers.delete(e.pointerId);
    if (this.pointers.size < 2) this.pinch = null;
    const wasPainting = this.painting;
    const dragged = this.moved;
    const start = this.downAt;
    this.painting = null;
    this.panning = null;
    this.downAt = null;
    this.moved = false;
    if (!start) return;

    // A click that never moved and landed on no seat selects the whole block:
    // the commonest pricing gesture there is.
    if (wasPainting && !dragged) {
      const world = this.camera.screenToWorld(this.pos(e).x, this.pos(e).y);
      if (!this.seatAt(world)) {
        const block = this.blockAt(world);
        if (block) {
          const hidden = this.hidden().nodes;
          const ids = seatsInBlock(this.doc(), block.id).filter((id) => !hidden.has(id));
          this.addGesture(ids, wasPainting.mode);
        }
      }
    }
    // One React render per gesture, never per frame of one.
    if (wasPainting) this.callbacks.onCommit([...this.selected]);
  };

  /**
   * Show the handles of whichever block the pointer is over.
   *
   * Recomputed only when that block changes — the same change-only rule as the
   * preview's hover card, for the same reason: walking a block's seats once per
   * pointer move would be a full pass per frame.
   */
  private updateHandles(world: Point): void {
    const block = this.blockAt(world);
    const id = block?.id ?? null;
    if (id === this.handleBlockId) return;
    this.handleBlockId = id;
    this.handles = id ? laneHandles(this.doc(), id) : [];
    this.markDirty();
  }

  private startPinch(): void {
    const pts = [...this.pointers.values()];
    this.pinch = {
      d: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y),
      cx: (pts[0].x + pts[1].x) / 2,
      cy: (pts[0].y + pts[1].y) / 2,
    };
    this.painting = null;
    this.panning = null;
    this.downAt = null;
  }

  private updatePinch(): void {
    if (!this.pinch) return;
    const pts = [...this.pointers.values()];
    const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    const cx = (pts[0].x + pts[1].x) / 2;
    const cy = (pts[0].y + pts[1].y) / 2;
    if (this.pinch.d > 0) this.camera.zoomAt(cx, cy, d / this.pinch.d);
    this.camera.state.x -= (cx - this.pinch.cx) / this.camera.state.zoom;
    this.camera.state.y -= (cy - this.pinch.cy) / this.camera.state.zoom;
    this.camera.notify();
    this.pinch = { d, cx, cy };
    this.markDirty();
  }

  /* ------------------------------ loop ------------------------------ */

  private loop = (): void => {
    if (this.dirty) {
      this.paint();
      this.dirty = false;
    }
    this.raf = requestAnimationFrame(this.loop);
  };

  /** Called by the page when the document revision moved. */
  syncIfStale(rev: number): void {
    if (rev === this.rev) return;
    this.rev = rev;
    this.syncDocument(this.doc());
  }

  private paint(): void {
    const state = this.callbacks.getState();
    const hidden = this.hidden();
    this.renderer.render({
      document: state.document,
      camera: this.camera,
      index: this.index,
      prices: this.prices,
      tierColours: this.tierColours,
      selected: this.selected,
      handles: this.handles,
      hiddenNodes: hidden.nodes,
      hiddenBlocks: hidden.blocks,
    });
  }
}
