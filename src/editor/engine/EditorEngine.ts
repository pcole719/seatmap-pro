import type { Point, Rect } from "../models";
import type { EditorBundle, TransformContext } from "../../store/seatmap.store";
import { CanvasRenderer } from "./CanvasRenderer";
import { blockAABB, documentBounds, nodeAABB, unionRects } from "../models/geometry";
import { anchorFor, handleAxes, selectionHandles, type HandleId } from "./gizmo";
import { computeSnap, type Guide } from "./snapping";
import { marqueeSelection, sameSelection } from "./marquee";
import { invalidatePalette } from "./palette";
import { hitTitle, resolveBlockLayout } from "../blocks/layout";

/** Default gap between seats drawn with the row tool. */
export const ROW_SEAT_SPACING = 26;

type Mode = "pan" | "marquee" | "move" | "blockdraw" | "rowdraw" | "transform" | null;

interface MoveTargets {
  nodeIds: string[];
  blockIds: string[];
  before: Record<string, { x: number; y: number }>;
}

interface TransformState {
  handle: HandleId;
  ctx: TransformContext;
  bounds0: Rect;
  pivot: Point;
  cornerStart: Point;
  startAngle: number;
}

/**
 * Owns the <canvas>, all pointer/wheel/touch input, and a requestAnimationFrame
 * loop that only repaints when dirty. React never drives painting. Reads doc /
 * selection / tool from the store each frame; writes back through store actions.
 */
export class EditorEngine {
  private readonly renderer: CanvasRenderer;
  private raf = 0;
  private dirty = true;
  private dpr = Math.min(window.devicePixelRatio || 1, 2);

  private mode: Mode = null;
  private startWorld: Point | null = null;
  private moveTargets: MoveTargets | null = null;
  private moveBounds0: Rect | null = null;
  private movingIds = new Set<string>();
  private guides: Guide[] = [];
  private transform: TransformState | null = null;
  private marqueeStartScreen: Point | null = null;
  private marquee: Rect | null = null;
  private marqueeAdd = false;
  private preSelection = new Set<string>();
  /** What the in-flight marquee covers. Painted directly; committed to the
   *  store once on pointerup, never per move. Null when not marqueeing. */
  private pendingSelection: Set<string> | null = null;
  /** Live end of a row being drawn, so the preview follows the pointer. */
  private rowEnd: Point | null = null;
  private hoverId: string | null = null;
  private panStart: { sx: number; sy: number; camX: number; camY: number } | null = null;

  private pointers = new Map<number, Point>();
  private pinch: { d: number; cx: number; cy: number } | null = null;
  /** Watches for a theme change, so the cached canvas palette is dropped. */
  private themeWatch: (() => void) | null = null;

  fps = 0;
  private last = performance.now();
  private acc = 0;
  private frames = 0;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly bundle: EditorBundle,
  ) {
    this.renderer = new CanvasRenderer(canvas, () => this.markDirty());
    bundle.onDirty = () => this.markDirty();
    bundle.requestFit = () => this.fit();
    this.bind();
    this.watchTheme();
    this.raf = requestAnimationFrame(this.loop);
  }

  /**
   * The palette is cached because `getComputedStyle` forces style recalc and
   * must not run per frame. That cache has to be dropped when the theme moves —
   * either the OS preference, or a `data-theme` / `class` swap on the root.
   */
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
    this.bundle.onDirty = null;
    this.bundle.requestFit = null;
  }

  markDirty(): void {
    this.dirty = true;
  }

  get camera() {
    return this.bundle.camera;
  }

  resize(): void {
    const r = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.camera.setViewport(r.width, r.height);
    this.renderer.resize(r.width, r.height, this.dpr);
    this.markDirty();
  }

  zoomBy(factor: number): void {
    this.camera.zoomBy(factor);
    this.markDirty();
  }

  fit(): void {
    const doc = this.bundle.store.getState().doc;
    this.camera.fit(documentBounds(doc.nodes, doc.blocks));
    this.markDirty();
  }

  /* --------------------------- gizmo helpers -------------------------- */

  private selectionBounds(): Rect | null {
    const { doc, selection } = this.bundle.store.getState();
    const rects: Rect[] = [];
    for (const n of doc.nodes) if (selection.has(n.id)) rects.push(nodeAABB(n));
    for (const b of doc.blocks) if (selection.has(b.id)) rects.push(blockAABB(b));
    return unionRects(rects);
  }

  private hitHandle(screen: Point): HandleId | null {
    const b = this.selectionBounds();
    if (!b) return null;
    for (const h of selectionHandles(b, this.camera.state.zoom)) {
      const s = this.camera.worldToScreen(h.x, h.y);
      if (Math.hypot(screen.x - s.x, screen.y - s.y) <= 9) return h.id;
    }
    return null;
  }

  /* ------------------------------ input ------------------------------ */

  private bind(): void {
    this.canvas.addEventListener("pointerdown", this.onDown);
    window.addEventListener("pointermove", this.onMove);
    window.addEventListener("pointerup", this.onUp);
    this.canvas.addEventListener("wheel", this.onWheel, { passive: false });
    this.canvas.addEventListener("contextmenu", this.onContextMenu);
    this.canvas.addEventListener("dblclick", this.onDoubleClick);
  }
  private unbind(): void {
    this.canvas.removeEventListener("pointerdown", this.onDown);
    window.removeEventListener("pointermove", this.onMove);
    window.removeEventListener("pointerup", this.onUp);
    this.canvas.removeEventListener("wheel", this.onWheel);
    this.canvas.removeEventListener("contextmenu", this.onContextMenu);
    this.canvas.removeEventListener("dblclick", this.onDoubleClick);
  }

  /**
   * Resolves what was right-clicked and selects it, then hands the click on:
   * a node opens the radial menu (Radix drives that from this same event, via
   * the trigger wrapping the canvas), anything else opens the list menu.
   *
   * Deliberately does NOT preventDefault — Radix composes its trigger handler
   * with `checkForDefaultPrevented`, so cancelling here would silently stop the
   * radial from ever opening. `CanvasHost` suppresses the native menu on the
   * wrapper instead, which runs after Radix either way.
   */
  /**
   * Double-click a block's title to rename it where it sits.
   *
   * A block that has no title has nothing to aim at, so anywhere inside it
   * opens the editor — otherwise a nameless block could never be given a name
   * from the canvas at all. Nodes are checked first: double-clicking a seat is
   * not a request to rename the section it belongs to.
   */
  private onDoubleClick = (e: MouseEvent): void => {
    const r = this.canvas.getBoundingClientRect();
    const world = this.camera.screenToWorld(e.clientX - r.left, e.clientY - r.top);
    const api = this.bundle.store.getState();
    const doc = api.doc;

    for (const n of this.bundle.index.queryPoint(world)) {
      if (n.visible && !n.locked) return;
    }
    for (let i = doc.blocks.length - 1; i >= 0; i--) {
      const b = doc.blocks[i];
      if (!b.visible || b.locked) continue;
      if (!hitTitle(b, resolveBlockLayout(b, doc.blockLayout), world)) continue;
      e.preventDefault();
      const c = this.camera.worldToScreen(b.x, b.y);
      this.bundle.events.emit("edittitle", {
        blockId: b.id,
        x: r.left + c.x,
        y: r.top + c.y,
      });
      return;
    }
  };

  private onContextMenu = (e: MouseEvent): void => {
    const r = this.canvas.getBoundingClientRect();
    const world = this.camera.screenToWorld(e.clientX - r.left, e.clientY - r.top);
    const api = this.bundle.store.getState();
    const hit = this.bundle.selection.hitTest(api.doc, world, this.camera.state.zoom);
    if (hit && !api.selection.has(hit.id)) api.select([hit.id], "replace");
    this.bundle.contextHit = hit;
    this.bundle.contextAnchor = null;
    if (hit?.kind === "node") {
      // Re-query the index rather than scanning doc.nodes: the bucket under the
      // pointer already holds the hit, so this stays O(1) at 10k nodes.
      const node = this.bundle.index.queryPoint(world).find((n) => n.id === hit.id);
      if (node) {
        const c = this.camera.worldToScreen(node.x, node.y);
        this.bundle.contextAnchor = {
          x: r.left + c.x,
          y: r.top + c.y,
          pointerX: e.clientX,
          pointerY: e.clientY,
        };
      }
    } else {
      this.bundle.events.emit("contextmenu", { x: e.clientX, y: e.clientY });
    }
  };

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
    const api = this.bundle.store.getState();
    const world = this.camera.screenToWorld(p.x, p.y);
    const panning = api.activeTool === "pan" || e.button === 1;

    if (panning) {
      this.mode = "pan";
      this.panStart = { sx: p.x, sy: p.y, camX: this.camera.state.x, camY: this.camera.state.y };
      return;
    }
    if (api.activeTool === "seat") {
      api.addSeatAt(world.x, world.y);
      return;
    }
    if (api.activeTool === "block") {
      this.mode = "blockdraw";
      this.startWorld = world;
      this.marqueeStartScreen = p;
      return;
    }
    if (api.activeTool === "row") {
      this.mode = "rowdraw";
      this.startWorld = world;
      this.rowEnd = world;
      return;
    }

    // select — check transform handles first
    const handle = this.hitHandle(p);
    if (handle) {
      const b = this.selectionBounds();
      if (b) {
        const center = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
        const hpos = selectionHandles(b, this.camera.state.zoom).find((h) => h.id === handle)!;
        this.mode = "transform";
        this.transform = {
          handle,
          ctx: api.getTransformContext(),
          bounds0: b,
          pivot: handle === "rotate" ? center : anchorFor(handle, b),
          cornerStart: { x: hpos.x, y: hpos.y },
          startAngle: Math.atan2(world.y - center.y, world.x - center.x),
        };
        return;
      }
    }

    const hit = this.bundle.selection.hitTest(api.doc, world, this.camera.state.zoom);
    if (hit) {
      if (e.shiftKey) api.select([hit.id], "toggle");
      else if (!api.selection.has(hit.id)) api.select([hit.id], "replace");
      this.mode = "move";
      this.startWorld = world;
      this.moveTargets = api.getMoveContext();
      this.moveBounds0 = this.selectionBounds();
      this.movingIds = new Set(Object.keys(this.moveTargets.before));
    } else {
      if (!e.shiftKey) api.clearSelection();
      this.mode = "marquee";
      this.marqueeAdd = e.shiftKey;
      this.preSelection = new Set(api.selection);
      this.pendingSelection = new Set(this.preSelection);
      this.startWorld = world;
      this.marqueeStartScreen = p;
      this.marquee = { x: p.x, y: p.y, width: 0, height: 0 };
    }
  };

  private onMove = (e: PointerEvent): void => {
    if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, this.pos(e));
    if (this.pinch && this.pointers.size >= 2) {
      this.updatePinch();
      return;
    }
    const api = this.bundle.store.getState();
    const p = this.pos(e);
    const world = this.camera.screenToWorld(p.x, p.y);
    // One reference assignment per move — `world` is already allocated above.
    // Lets paste land under the cursor without React ever seeing the pointer.
    this.bundle.pointerWorld = world;

    if (!this.mode) {
      if (api.activeTool === "select") {
        const hit = this.bundle.selection.hitTest(api.doc, world, this.camera.state.zoom);
        const id = hit ? hit.id : null;
        if (id !== this.hoverId) {
          this.hoverId = id;
          this.markDirty();
        }
      }
      return;
    }

    if (this.mode === "pan" && this.panStart) {
      this.camera.moveTo(
        this.panStart.camX - (p.x - this.panStart.sx) / this.camera.state.zoom,
        this.panStart.camY - (p.y - this.panStart.sy) / this.camera.state.zoom,
      );
      this.markDirty();
    } else if (this.mode === "move" && this.startWorld && this.moveTargets) {
      let ox = world.x - this.startWorld.x;
      let oy = world.y - this.startWorld.y;
      this.guides = [];
      if (this.moveBounds0 && !e.altKey) {
        const b0 = this.moveBounds0;
        const moving: Rect = { x: b0.x + ox, y: b0.y + oy, width: b0.width, height: b0.height };
        const threshold = 6 / this.camera.state.zoom;
        const query: Rect = {
          x: moving.x - threshold,
          y: moving.y - threshold,
          width: moving.width + threshold * 2,
          height: moving.height + threshold * 2,
        };
        const statics: Rect[] = [];
        for (const n of this.bundle.index.queryRect(query)) {
          if (n.visible && !this.movingIds.has(n.id)) statics.push(nodeAABB(n));
        }
        for (const blk of api.doc.blocks) {
          if (blk.visible && !this.movingIds.has(blk.id)) statics.push(blockAABB(blk));
        }
        const snap = computeSnap(moving, statics, threshold);
        ox += snap.dx;
        oy += snap.dy;
        this.guides = snap.guides;
      }
      api.moveBy(this.moveTargets.before, ox, oy);
      this.markDirty();
    } else if (this.mode === "marquee" && this.marqueeStartScreen && this.startWorld) {
      this.marquee = {
        x: Math.min(this.marqueeStartScreen.x, p.x),
        y: Math.min(this.marqueeStartScreen.y, p.y),
        width: Math.abs(p.x - this.marqueeStartScreen.x),
        height: Math.abs(p.y - this.marqueeStartScreen.y),
      };
      const wr = this.worldRect(this.startWorld, world);
      const ids = [
        ...this.bundle.selection.nodesInRect(wr),
        ...this.bundle.selection.blocksInRect(api.doc, wr),
      ];
      // Held on the engine, not pushed into the store: a store write here bumps
      // `rev`, which re-renders every React panel on every frame of the drag.
      const next = marqueeSelection(this.preSelection, ids, this.marqueeAdd);
      if (!this.pendingSelection || !sameSelection(this.pendingSelection, next)) {
        this.pendingSelection = next;
        this.markDirty();
      }
    } else if (this.mode === "transform" && this.transform) {
      const tr = this.transform;
      if (tr.handle === "rotate") {
        const c = {
          x: tr.bounds0.x + tr.bounds0.width / 2,
          y: tr.bounds0.y + tr.bounds0.height / 2,
        };
        const theta = Math.atan2(world.y - c.y, world.x - c.x) - tr.startAngle;
        api.applyTransform(tr.ctx, c, 1, 1, theta);
      } else {
        const axes = handleAxes(tr.handle);
        const clamp = (v: number): number => (Math.abs(v) < 0.05 ? 0.05 : v);
        let sx = 1;
        let sy = 1;
        if (axes.sx) {
          const denom = tr.cornerStart.x - tr.pivot.x;
          sx = denom !== 0 ? clamp((world.x - tr.pivot.x) / denom) : 1;
        }
        if (axes.sy) {
          const denom = tr.cornerStart.y - tr.pivot.y;
          sy = denom !== 0 ? clamp((world.y - tr.pivot.y) / denom) : 1;
        }
        api.applyTransform(tr.ctx, tr.pivot, sx, sy, 0);
      }
    } else if (this.mode === "rowdraw" && this.startWorld) {
      this.rowEnd = world;
      this.markDirty();
    } else if (this.mode === "blockdraw" && this.marqueeStartScreen) {
      this.marquee = {
        x: Math.min(this.marqueeStartScreen.x, p.x),
        y: Math.min(this.marqueeStartScreen.y, p.y),
        width: Math.abs(p.x - this.marqueeStartScreen.x),
        height: Math.abs(p.y - this.marqueeStartScreen.y),
      };
      this.markDirty();
    }
  };

  private onUp = (e: PointerEvent): void => {
    this.pointers.delete(e.pointerId);
    if (this.pointers.size < 2) this.pinch = null;
    if (!this.mode) return;
    const api = this.bundle.store.getState();
    const p = this.pos(e);
    const world = this.camera.screenToWorld(p.x, p.y);

    if (this.mode === "move" && this.moveTargets) {
      api.commitMove(this.moveTargets.before);
    } else if (this.mode === "transform" && this.transform) {
      api.commitTransform(this.transform.ctx.before);
    } else if (this.mode === "marquee") {
      // One store write for the whole gesture.
      if (this.pendingSelection) api.select([...this.pendingSelection], "replace");
      this.marquee = null;
      this.markDirty();
    } else if (this.mode === "rowdraw" && this.startWorld) {
      const from = this.startWorld;
      const spacing = ROW_SEAT_SPACING;
      // Below one spacing there is no row to speak of, only a stray click.
      if (Math.hypot(world.x - from.x, world.y - from.y) >= spacing) {
        api.addRowAlong(from, world, spacing);
      }
      this.rowEnd = null;
      this.markDirty();
    } else if (this.mode === "blockdraw" && this.startWorld) {
      const x = (this.startWorld.x + world.x) / 2;
      const y = (this.startWorld.y + world.y) / 2;
      const w = Math.abs(world.x - this.startWorld.x);
      const h = Math.abs(world.y - this.startWorld.y);
      this.marquee = null;
      if (w > 8 && h > 8) api.createBlockRect(x, y, w, h);
      this.markDirty();
    }
    this.mode = null;
    this.startWorld = null;
    this.moveTargets = null;
    this.moveBounds0 = null;
    this.guides = [];
    this.transform = null;
    this.marqueeStartScreen = null;
    this.pendingSelection = null;
    this.rowEnd = null;
  };

  private worldRect(a: Point, b: Point): Rect {
    return {
      x: Math.min(a.x, b.x),
      y: Math.min(a.y, b.y),
      width: Math.abs(b.x - a.x),
      height: Math.abs(b.y - a.y),
    };
  }

  private startPinch(): void {
    const pts = [...this.pointers.values()];
    this.pinch = {
      d: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y),
      cx: (pts[0].x + pts[1].x) / 2,
      cy: (pts[0].y + pts[1].y) / 2,
    };
    this.mode = null;
  }
  private updatePinch(): void {
    if (!this.pinch) return;
    const pts = [...this.pointers.values()];
    const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    const cx = (pts[0].x + pts[1].x) / 2;
    const cy = (pts[0].y + pts[1].y) / 2;
    if (this.pinch.d > 0) this.camera.zoomAt(cx, cy, d / this.pinch.d);
    this.camera.moveTo(
      this.camera.state.x - (cx - this.pinch.cx) / this.camera.state.zoom,
      this.camera.state.y - (cy - this.pinch.cy) / this.camera.state.zoom,
    );
    this.pinch = { d, cx, cy };
    this.markDirty();
  }

  /* ------------------------------ loop ------------------------------ */

  private loop = (): void => {
    const now = performance.now();
    this.acc += now - this.last;
    this.last = now;
    this.frames += 1;
    if (this.acc >= 400) {
      this.fps = Math.round((1000 * this.frames) / this.acc);
      this.acc = 0;
      this.frames = 0;
    }
    if (this.dirty) {
      this.paint();
      this.dirty = false;
    }
    this.raf = requestAnimationFrame(this.loop);
  };

  private paint(): void {
    const api = this.bundle.store.getState();
    this.renderer.render({
      document: api.doc,
      camera: this.camera,
      selection: api.selection,
      hoverId: this.hoverId,
      marquee: this.marquee,
      pendingSelection: this.pendingSelection,
      rowPreview:
        this.startWorld && this.rowEnd ? { from: this.startWorld, to: this.rowEnd } : null,
      index: this.bundle.index,
      labelsVisible: api.labelsVisible,
      guides: this.guides,
      hasCustomZ: this.bundle.hasCustomZ,
      rev: api.rev,
      hiddenNodes: this.bundle.selection.hiddenNodes,
      hiddenBlocks: this.bundle.selection.hiddenBlocks,
    });
  }
}
