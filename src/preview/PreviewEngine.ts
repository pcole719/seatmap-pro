import type { Block, Point, Rect, SeatNode, SeatmapDocument } from "../editor/models";
import { isSeat } from "../editor/models";
import { Camera, MIN_ZOOM } from "../editor/engine/Camera";
import { SpatialIndex } from "../editor/engine/SpatialIndex";
import { blockAABB, documentBounds, hitNode, hitTolerance } from "../editor/models/geometry";
import { invalidatePalette } from "../editor/engine/palette";
import { PreviewRenderer } from "./PreviewRenderer";
import { invalidatePreviewPalette } from "./palette";
import type { SeatAvailability } from "./availability";
import { hiddenBlockIds, hiddenNodeIds, visibleBlocks } from "../editor/models/venue";
import {
  blockNear,
  clampToBounds,
  fitZoom,
  levelForZoom,
  typicalSeatSize,
  zoomForLevel,
  type LevelContext,
  type ZoomLevel,
} from "./levels";
import {
  SEAT_STEP_MS,
  TRANSITION_MS,
  easeInOutCubic,
  interpolatePose,
  prefersReducedMotion,
  progress,
  samePose,
  type CameraPose,
} from "./transition";

/**
 * The picker's canvas: pan, zoom, hover, click. No editing of any kind.
 *
 * Same shape as `EditorEngine` — it owns the canvas, all pointer input and a
 * requestAnimationFrame loop that repaints only when dirty — but it is a
 * separate class rather than a mode on the editor's. Sharing one engine would
 * mean every drag, gizmo and tool branch in that file carrying an "am I in the
 * preview?" test, which is exactly how a read-only view ends up writing.
 *
 * The engine owns the zoom level too, because the level *is* the zoom: it is
 * derived from where the camera sits, not stored beside it where the two could
 * disagree.
 */
export interface PreviewState {
  document: SeatmapDocument;
  /** Which floor the buyer is looking at, or null for the whole venue. */
  activeFloorId: string | null;
  availability: ReadonlyMap<string, SeatAvailability>;
  picked: ReadonlySet<string>;
  labelsVisible: boolean;
}

export interface PreviewView {
  level: ZoomLevel;
  /** The block being worked in. Only ever set at level 3. */
  focusBlockId: string | null;
}

export interface PreviewCallbacks {
  /** Read the current state at paint time. */
  getState: () => PreviewState;
  /**
   * The hovered seat changed.
   *
   * Fires on *change of seat*, never on every pointer move — the tooltip is
   * anchored to the seat rather than to the cursor, so React re-renders once
   * per seat entered instead of once per frame of movement. Putting this on the
   * raw move path is the documented way to make a canvas app stutter.
   */
  onHover: (seat: SeatNode | null, anchor: Point | null) => void;
  /** A seat was clicked at the seat level. The page decides if it can be held. */
  onPick: (seat: SeatNode) => void;
  /** The level or the focused block changed. Also change-only. */
  onView: (view: PreviewView) => void;
  /**
   * Called at the end of every painted frame.
   *
   * This is how the DOM overlays — the block cards and the mini-map's viewport
   * box — follow the camera without a React render per frame. The handler
   * writes transforms and nothing else; it must never read layout back.
   */
  onFrame?: (camera: Camera) => void;
}

/** Movement beyond this many screen pixels is a pan, not a click. */
const DRAG_SLOP = 4;

export class PreviewEngine {
  readonly camera: Camera;
  readonly index = new SpatialIndex();
  private readonly renderer: PreviewRenderer;
  private raf = 0;
  private dirty = true;
  private dpr = Math.min(window.devicePixelRatio || 1, 2);

  private seatSize = 24;
  private venueBounds: Rect | null = null;
  /**
   * The section the levels are measured against.
   *
   * Set when the buyer selects one, so that fitting it lands exactly on the
   * hall level; otherwise it is whichever section the camera is over, so free
   * zooming still crosses the boundary where the section stops fitting.
   */
  private hallBlockId: string | null = null;
  private level: ZoomLevel = 1;
  private focusBlockId: string | null = null;
  private focusMembers: Set<string> | null = null;

  private hoverId: string | null = null;
  private cursorSeatId: string | null = null;
  private panning: { camX: number; camY: number } | null = null;
  private downAt: Point | null = null;
  private moved = false;
  private pointers = new Map<number, Point>();
  private pinch: { d: number; cx: number; cy: number } | null = null;
  private themeWatch: (() => void) | null = null;

  /**
   * A camera move in flight.
   *
   * `view` is the destination's level and focus, and it is adopted the moment
   * the flight starts rather than when it lands: the buyer should see where
   * they are going while they are going there, and re-deriving the level from
   * the camera each frame would flicker through the intermediate one on the way
   * from the venue view to a seat.
   */
  private tween: {
    from: CameraPose;
    to: CameraPose;
    start: number;
    duration: number;
  } | null = null;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly callbacks: PreviewCallbacks,
  ) {
    const doc = callbacks.getState().document;
    // Its own camera, starting from the document's. The buyer panning around
    // must not move the editor's viewport underneath them.
    this.camera = new Camera({ ...doc.camera });
    this.renderer = new PreviewRenderer(canvas, () => this.markDirty());
    this.syncDocument(doc);
    this.setCursor("grab");
    this.bind();
    this.watchTheme();
    this.raf = requestAnimationFrame(this.loop);
  }

  /** Rebuild the index, the category colours and the seat scale. */
  syncDocument(doc: SeatmapDocument): void {
    this.index.build(doc.nodes);
    this.renderer.categoryColours = new Map(
      (doc.categories ?? []).map((c) => [c.id, c.color] as const),
    );
    this.seatSize = typicalSeatSize(doc);
    this.venueBounds = documentBounds(doc.nodes, doc.blocks);
    if (this.focusBlockId) this.setFocus(this.focusBlockId, doc);
    this.afterCameraChange();
  }

  private watchTheme(): void {
    const repaint = (): void => {
      invalidatePalette();
      invalidatePreviewPalette();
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
    this.afterCameraChange();
  }

  /* ------------------------------ levels ------------------------------ */

  get view(): PreviewView {
    return { level: this.level, focusBlockId: this.focusBlockId };
  }

  private doc(): SeatmapDocument {
    return this.callbacks.getState().document;
  }

  /** The blocks the active floor shows. Everything that navigates or measures
   *  goes through this, so a hidden floor is hidden from all of it. */
  private blocks(): Block[] {
    const state = this.callbacks.getState();
    return visibleBlocks(state.document, state.activeFloorId);
  }

  /** What the level rule reads. Rebuilt per call: the viewport changes with
   *  the window, and the venue only with the document. */
  private levelContext(block: Rect | null = this.hallBounds()): LevelContext {
    return {
      seatSize: this.seatSize,
      venue: this.venueBounds,
      block,
      viewportW: this.camera.viewportW,
      viewportH: this.camera.viewportH,
    };
  }

  /** Bounds of the section the levels are measured against. */
  private hallBounds(): Rect | null {
    const doc = this.doc();
    const chosen = this.hallBlockId ? doc.blocks.find((b) => b.id === this.hallBlockId) : undefined;
    const block =
      chosen ??
      blockNear(this.blocks(), { x: this.camera.state.x, y: this.camera.state.y }) ??
      null;
    return block ? blockAABB(block) : null;
  }

  private setFocus(blockId: string | null, doc = this.doc()): void {
    this.focusBlockId = blockId;
    if (!blockId) {
      this.focusMembers = null;
      return;
    }
    const block = doc.blocks.find((b) => b.id === blockId);
    this.focusMembers = block ? new Set(block.nodeIds) : null;
    if (!block) this.focusBlockId = null;
  }

  /**
   * Reconcile level, focus and camera after anything moved the view.
   *
   * Called explicitly from each camera path rather than from a camera
   * subscription: this method moves the camera itself when it clamps, and a
   * subscriber that re-enters on its own writes is a loop waiting to happen.
   */
  private afterCameraChange(): void {
    // Silent while a transition is in the air: the destination's level is
    // already in force, and clamping mid-flight would drag the camera off its
    // path. `settle` calls this again on arrival.
    if (this.tween) {
      this.markDirty();
      return;
    }
    const doc = this.doc();
    const nextLevel = levelForZoom(this.camera.state.zoom, this.levelContext());
    const before = this.focusBlockId;

    if (nextLevel === 3) {
      if (!this.focusBlockId) {
        const near = blockNear(this.blocks(), { x: this.camera.state.x, y: this.camera.state.y });
        this.setFocus(near?.id ?? null, doc);
      }
      // The section being worked in is the one the levels are measured
      // against, so zooming back out crosses the same boundary it came in by.
      this.hallBlockId = this.focusBlockId;
      this.clampToFocus(doc);
    } else if (this.focusBlockId) {
      this.setFocus(null, doc);
    }

    const changed = nextLevel !== this.level || this.focusBlockId !== before;
    this.level = nextLevel;
    this.markDirty();
    // Change-only, like hover: the level is stable across a whole gesture, and
    // announcing it per frame would put React back on the pointer path.
    if (changed) this.callbacks.onView(this.view);
  }

  /* --------------------------- transitions --------------------------- */

  private pose(): CameraPose {
    return { x: this.camera.state.x, y: this.camera.state.y, zoom: this.camera.state.zoom };
  }

  private applyPose(pose: CameraPose): void {
    this.camera.state.x = pose.x;
    this.camera.state.y = pose.y;
    this.camera.state.zoom = pose.zoom;
    this.camera.notify();
  }

  /**
   * Fly the camera to a pose, adopting the destination's level immediately.
   *
   * Reconciliation is suspended for the flight — `afterCameraChange` would
   * fight the tween by clamping it into the focused block half-way there — and
   * runs once on arrival, which is also what settles the camera inside the
   * block.
   */
  private animateTo(
    to: CameraPose,
    level: ZoomLevel,
    focusBlockId: string | null,
    duration = TRANSITION_MS,
  ): void {
    const target: CameraPose = {
      x: to.x,
      y: to.y,
      zoom: Math.min(Math.max(to.zoom, MIN_ZOOM), this.camera.maxZoom),
    };
    const before = this.focusBlockId;
    this.setFocus(focusBlockId);
    const changed = level !== this.level || this.focusBlockId !== before;
    this.level = level;

    const from = this.pose();
    if (duration <= 0 || prefersReducedMotion() || samePose(from, target)) {
      this.tween = null;
      this.applyPose(target);
      this.settle();
      if (changed) this.callbacks.onView(this.view);
      return;
    }

    this.tween = { from, to: target, start: performance.now(), duration };
    this.markDirty();
    if (changed) this.callbacks.onView(this.view);
  }

  /** Any deliberate gesture wins: a transition that fights the pointer is
   *  worse than no transition at all. */
  private cancelTween(): void {
    if (!this.tween) return;
    this.tween = null;
    this.settle();
  }

  /** Advance the flight. Returns true while one is still in the air. */
  private stepTween(now: number): boolean {
    const t = this.tween;
    if (!t) return false;
    const p = progress(now - t.start, t.duration);
    this.applyPose(interpolatePose(t.from, t.to, easeInOutCubic(p)));
    if (p < 1) return true;
    this.tween = null;
    this.settle();
    return false;
  }

  /** Reconcile once the camera has stopped moving. */
  private settle(): void {
    this.afterCameraChange();
  }

  /** The pose `Camera.fit` would adopt, without moving the camera to find it. */
  private fitPose(): CameraPose {
    const doc = this.doc();
    const bounds = this.venueBounds ?? documentBounds(doc.nodes, doc.blocks);
    if (!bounds || bounds.width <= 0 || bounds.height <= 0) return { x: 0, y: 0, zoom: 1 };
    const zoom = fitZoom(bounds, this.camera.viewportW, this.camera.viewportH) ?? 1;
    return {
      x: bounds.x + bounds.width / 2,
      y: bounds.y + bounds.height / 2,
      zoom: Math.max(zoom, MIN_ZOOM),
    };
  }

  /** Hold the camera inside the focused block. Writes `state` directly rather
   *  than through `moveTo`, which would notify and re-enter. */
  private clampToFocus(doc: SeatmapDocument): void {
    if (!this.focusBlockId) return;
    const block = doc.blocks.find((b) => b.id === this.focusBlockId);
    if (!block) {
      this.setFocus(null, doc);
      return;
    }
    const zoom = this.camera.state.zoom;
    const next = clampToBounds(
      blockAABB(block),
      { x: this.camera.state.x, y: this.camera.state.y },
      this.camera.viewportW / 2 / zoom,
      this.camera.viewportH / 2 / zoom,
    );
    this.camera.state.x = next.x;
    this.camera.state.y = next.y;
  }

  /** `animate: false` for the opening view — there is nothing to fly from. */
  fit(animate = true): void {
    this.clearHover();
    // Level 1 is about the venue; a section selected earlier should not keep
    // defining where the boundaries sit once the buyer has zoomed back out.
    this.hallBlockId = null;
    this.animateTo(this.fitPose(), 1, null, animate ? TRANSITION_MS : 0);
  }

  zoomBy(factor: number): void {
    // A step of the zoom buttons is small enough to read on its own; animating
    // it would only add latency to a repeated click.
    this.cancelTween();
    this.camera.zoomBy(factor);
    this.clearHover();
    this.afterCameraChange();
  }

  /**
   * Jump to a level.
   *
   * Level 1 fits the venue rather than taking a computed zoom: "show me the
   * whole house" is the actual intent, and a fit says it exactly whatever the
   * venue's size.
   */
  goToLevel(level: ZoomLevel, blockId?: string): void {
    this.clearHover();
    if (level === 1) {
      this.fit();
      return;
    }
    const doc = this.doc();
    const target = blockId
      ? (doc.blocks.find((b) => b.id === blockId) ?? null)
      : level === 3
        ? (doc.blocks.find((b) => b.id === this.focusBlockId) ??
          blockNear(this.blocks(), { x: this.camera.state.x, y: this.camera.state.y }))
        : null;

    // Measured against the section being opened, so "fit the hall" is exact
    // for *that* hall rather than for whichever one the camera was over.
    const bounds = target ? blockAABB(target) : this.hallBounds();
    const zoom = zoomForLevel(level, this.levelContext(bounds));
    if (target) this.hallBlockId = target.id;
    const to: CameraPose = target
      ? { x: target.x, y: target.y, zoom }
      : { x: this.camera.state.x, y: this.camera.state.y, zoom };
    this.animateTo(to, level, level === 3 ? (target?.id ?? this.focusBlockId) : null);
  }

  /** Move to another block without leaving the seat level — the mini-map's job. */
  focusBlock(blockId: string): void {
    this.goToLevel(3, blockId);
  }

  /** Centre on a seat and mark it as the keyboard cursor. */
  focusSeat(seat: SeatNode): void {
    this.cursorSeatId = seat.id;
    this.clearHover();
    this.animateTo(
      { x: seat.x, y: seat.y, zoom: this.camera.state.zoom },
      this.level,
      this.focusBlockId,
      SEAT_STEP_MS,
    );
  }

  /* ------------------------------ input ------------------------------ */

  private bind(): void {
    this.canvas.addEventListener("pointerdown", this.onDown);
    window.addEventListener("pointermove", this.onMove);
    window.addEventListener("pointerup", this.onUp);
    this.canvas.addEventListener("pointerleave", this.onLeave);
    this.canvas.addEventListener("wheel", this.onWheel, { passive: false });
  }

  private unbind(): void {
    this.canvas.removeEventListener("pointerdown", this.onDown);
    window.removeEventListener("pointermove", this.onMove);
    window.removeEventListener("pointerup", this.onUp);
    this.canvas.removeEventListener("pointerleave", this.onLeave);
    this.canvas.removeEventListener("wheel", this.onWheel);
  }

  private pos(e: PointerEvent): Point {
    const r = this.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  /**
   * Topmost seat under a world point.
   *
   * Only seats, and at the seat level only seats in the focused block: a seat
   * that cannot be picked must not light up as though it could.
   */
  private seatAt(world: Point): SeatNode | null {
    if (this.level < 3) return null;
    const slack = hitTolerance(this.camera.state.zoom);
    let best: SeatNode | null = null;
    const state = this.callbacks.getState();
    const hidden = hiddenNodeIds(state.document, state.activeFloorId);
    for (const n of this.index.queryPoint(world)) {
      if (!n.visible || !isSeat(n) || hidden.has(n.id)) continue;
      if (this.focusMembers && !this.focusMembers.has(n.id)) continue;
      if (hitNode(n, world, slack) && (!best || n.zIndex >= best.zIndex)) best = n;
    }
    return best;
  }

  private blockAt(world: Point): Block | null {
    const blocks = this.blocks();
    for (let i = blocks.length - 1; i >= 0; i--) {
      const b = blocks[i];
      if (!b.visible) continue;
      const r = blockAABB(b);
      if (world.x >= r.x && world.x <= r.x + r.width && world.y >= r.y && world.y <= r.y + r.height)
        return b;
    }
    return null;
  }

  /** The pointer says what a click would do: pick a seat, or drag the map.
   *  Set on the element rather than through React — it changes on hover, and
   *  hover must not reach the component tree. */
  private setCursor(value: "grab" | "grabbing" | "pointer" | "zoom-in"): void {
    this.canvas.style.cursor = value;
  }

  private clearHover(): void {
    if (this.hoverId === null) return;
    this.hoverId = null;
    this.setCursor("grab");
    this.callbacks.onHover(null, null);
    this.markDirty();
  }

  private onLeave = (): void => {
    this.clearHover();
  };

  private onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    this.cancelTween();
    const r = this.canvas.getBoundingClientRect();
    this.camera.zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * 0.0015));
    // The tooltip is anchored in screen space, so a zoom would leave it beside
    // the wrong seat. Dropping it is honest; chasing it would re-render React
    // on every wheel tick.
    this.clearHover();
    this.afterCameraChange();
  };

  private onDown = (e: PointerEvent): void => {
    this.cancelTween();
    this.canvas.setPointerCapture?.(e.pointerId);
    const p = this.pos(e);
    this.pointers.set(e.pointerId, p);
    if (this.pointers.size === 2) {
      this.startPinch();
      return;
    }
    this.downAt = p;
    this.moved = false;
    this.panning = { camX: this.camera.state.x, camY: this.camera.state.y };
  };

  private onMove = (e: PointerEvent): void => {
    const p = this.pos(e);
    if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, p);
    if (this.pointers.size === 2) {
      this.updatePinch();
      return;
    }

    if (this.panning && this.downAt) {
      const dx = p.x - this.downAt.x;
      const dy = p.y - this.downAt.y;
      if (!this.moved && Math.hypot(dx, dy) > DRAG_SLOP) {
        this.moved = true;
        this.clearHover();
        this.setCursor("grabbing");
      }
      if (this.moved) {
        this.camera.state.x = this.panning.camX - dx / this.camera.state.zoom;
        this.camera.state.y = this.panning.camY - dy / this.camera.state.zoom;
        this.camera.notify();
        this.afterCameraChange();
        return;
      }
    }

    const world = this.camera.screenToWorld(p.x, p.y);
    const seat = this.seatAt(world);
    const id = seat?.id ?? null;

    // Below the seat level there is nothing to describe, but there is still
    // somewhere to go: the pointer says "click to zoom in" over a section.
    if (this.level < 3) {
      this.setCursor(this.blockAt(world) ? "zoom-in" : "grab");
    }

    if (id === this.hoverId) return; // the whole point: no work while inside one seat
    this.hoverId = id;
    this.markDirty();
    if (!seat) {
      if (this.level >= 3) this.setCursor("grab");
      this.callbacks.onHover(null, null);
      return;
    }
    this.setCursor("pointer");
    const r = this.canvas.getBoundingClientRect();
    const c = this.camera.worldToScreen(seat.x, seat.y);
    this.callbacks.onHover(seat, {
      x: r.left + c.x,
      y: r.top + c.y - (seat.height * this.camera.state.zoom) / 2,
    });
  };

  private onUp = (e: PointerEvent): void => {
    this.pointers.delete(e.pointerId);
    if (this.pointers.size < 2) this.pinch = null;
    const wasPanning = this.moved;
    const start = this.downAt;
    this.panning = null;
    this.downAt = null;
    this.moved = false;
    this.setCursor("grab");
    if (wasPanning || !start) return;

    const p = this.pos(e);
    const world = this.camera.screenToWorld(p.x, p.y);

    // Below the seat level a click is navigation, not selection: it takes you
    // one step closer to the seats, which is the only thing there is to do.
    if (this.level < 3) {
      const block = this.blockAt(world);
      if (!block) return;
      this.goToLevel(this.level === 1 ? 2 : 3, block.id);
      return;
    }

    const seat = this.seatAt(world);
    if (!seat) return;
    this.cursorSeatId = seat.id;
    this.callbacks.onPick(seat);
    this.markDirty();
  };

  private startPinch(): void {
    const pts = [...this.pointers.values()];
    this.pinch = {
      d: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y),
      cx: (pts[0].x + pts[1].x) / 2,
      cy: (pts[0].y + pts[1].y) / 2,
    };
    this.panning = null;
    this.downAt = null;
    this.clearHover();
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
    this.afterCameraChange();
  }

  /* ------------------------------ loop ------------------------------ */

  private loop = (): void => {
    // A flight repaints every frame by definition; everything else still waits
    // for something to actually change.
    if (this.stepTween(performance.now())) this.dirty = true;
    if (this.dirty) {
      this.paint();
      this.dirty = false;
    }
    this.raf = requestAnimationFrame(this.loop);
  };

  private paint(): void {
    const state = this.callbacks.getState();
    this.renderer.render({
      document: state.document,
      camera: this.camera,
      index: this.index,
      availability: state.availability,
      picked: state.picked,
      hoverId: this.hoverId,
      focusId: this.level === 3 ? this.cursorSeatId : null,
      labelsVisible: state.labelsVisible,
      // The picker never raises or lowers anything, so the draw-order sort is
      // pure cost here.
      hasCustomZ: false,
      level: this.level,
      focusMembers: this.focusMembers,
      hiddenNodes: hiddenNodeIds(state.document, state.activeFloorId),
      hiddenBlocks: hiddenBlockIds(state.document, state.activeFloorId),
    });
    this.callbacks.onFrame?.(this.camera);
  }
}
