import type { AnyNode, Block, SeatmapDocument } from "../editor/models";
import { isSeat } from "../editor/models";
import { Camera } from "../editor/engine/Camera";
import { SpatialIndex } from "../editor/engine/SpatialIndex";
import { blockAABB, rectsIntersect } from "../editor/models/geometry";
import { resolvePalette, type Palette } from "../editor/engine/palette";
import type { ResolvedPrice } from "../editor/models/pricing";
import type { LaneHandle } from "./selection";

/**
 * The map, painted by what each seat costs.
 *
 * A third draw pass rather than a mode on either of the others, for the reason
 * the preview taught: sharing one renderer puts an "am I pricing?" branch into
 * every seat, every decoration and every label, and the branch is what makes
 * the fast path stop being fast.
 *
 * What makes this one cheap is what it leaves out. No status decoration, no
 * accessibility rings, no gizmos, no hover card, no labels below the seat zoom.
 * Every seat is one `fillStyle` write and one fill — the fast path is not an
 * optimisation here, it is the only path.
 */
export interface PricingRenderInput {
  document: SeatmapDocument;
  camera: Camera;
  index: SpatialIndex;
  /** Resolved prices by seat id, rebuilt on document change. */
  prices: ReadonlyMap<string, ResolvedPrice>;
  /** Tier colour by category id. */
  tierColours: ReadonlyMap<string, string>;
  /** The in-flight paint set. Lives in the engine; never in the store. */
  selected: ReadonlySet<string>;
  hiddenNodes: ReadonlySet<string>;
  hiddenBlocks: ReadonlySet<string>;
  /** Row and column handles for the block under the pointer, if any. */
  handles: readonly LaneHandle[];
}

/** Seats nobody has priced. Grey rather than invisible: an unpriced corner of
 *  the map is exactly what this view exists to find. */
const UNPRICED = "#3a3f47";

export class PricingRenderer {
  private readonly ctx: CanvasRenderingContext2D;
  private cssW = 1;
  private cssH = 1;
  private dpr = 1;
  private palette: Palette = resolvePalette();

  constructor(private readonly canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("2D context unavailable");
    this.ctx = ctx;
  }

  resize(cssW: number, cssH: number, dpr: number): void {
    this.cssW = cssW;
    this.cssH = cssH;
    this.dpr = dpr;
    this.canvas.width = Math.max(1, Math.floor(cssW * dpr));
    this.canvas.height = Math.max(1, Math.floor(cssH * dpr));
  }

  render(input: PricingRenderInput): void {
    const ctx = this.ctx;
    const cam = input.camera;
    const z = cam.state.zoom;
    this.palette = resolvePalette();

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = this.palette.stage;
    ctx.fillRect(0, 0, this.cssW, this.cssH);

    ctx.save();
    ctx.translate(this.cssW / 2, this.cssH / 2);
    ctx.scale(z, z);
    ctx.translate(-cam.state.x, -cam.state.y);

    const vp = cam.worldViewport();
    for (const b of input.document.blocks) {
      if (!b.visible || input.hiddenBlocks.has(b.id)) continue;
      if (!rectsIntersect(blockAABB(b), vp)) continue;
      this.drawBlock(b, z);
    }

    const inView: AnyNode[] = input.index.queryRect(vp);
    // One pass, one fill each. Selected seats are stroked afterwards so the
    // common case never touches the stroke state at all.
    for (const n of inView) {
      if (!n.visible || !isSeat(n) || input.hiddenNodes.has(n.id)) continue;
      const price = input.prices.get(n.id);
      ctx.fillStyle = price?.category
        ? (input.tierColours.get(price.category.id) ?? UNPRICED)
        : price?.price !== null && price?.price !== undefined
          ? this.palette.accent
          : UNPRICED;
      const w = n.width;
      const h = n.height;
      if (n.shape === "circle") {
        ctx.beginPath();
        ctx.ellipse(n.x, n.y, w / 2, h / 2, 0, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillRect(n.x - w / 2, n.y - h / 2, w, h);
      }
    }

    if (input.selected.size) {
      ctx.strokeStyle = this.palette.accent;
      ctx.lineWidth = 2 / z;
      for (const n of inView) {
        if (!isSeat(n) || !input.selected.has(n.id)) continue;
        ctx.strokeRect(n.x - n.width * 0.7, n.y - n.height * 0.7, n.width * 1.4, n.height * 1.4);
      }
    }

    if (input.handles.length) this.drawHandles(input.handles, z);

    ctx.restore();
  }

  /**
   * The row and column handles: click targets, not decoration.
   *
   * Only drawn for the block under the pointer. Drawing them for every block in
   * a forty-section venue would bury the map they sit on.
   */
  private drawHandles(handles: readonly LaneHandle[], z: number): void {
    const ctx = this.ctx;
    const size = 11 / z;
    if (size > 40) return; // zoomed so far out the labels would be unreadable
    ctx.font = `${size}px ui-sans-serif, system-ui`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const h of handles) {
      ctx.fillStyle = this.palette.accentFill;
      ctx.fillRect(h.x - size * 0.7, h.y - size * 0.7, size * 1.4, size * 1.4);
      ctx.fillStyle = this.palette.labelText;
      ctx.fillText(h.text, h.x, h.y);
    }
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
  }

  private drawBlock(b: Block, z: number): void {
    const ctx = this.ctx;
    ctx.fillStyle = b.style.fill;
    ctx.strokeStyle = b.style.border;
    ctx.lineWidth = 1 / z;
    ctx.fillRect(b.x - b.width / 2, b.y - b.height / 2, b.width, b.height);
    ctx.strokeRect(b.x - b.width / 2, b.y - b.height / 2, b.width, b.height);
    if (z > 0.15 && b.name) {
      ctx.fillStyle = this.palette.blockLabel;
      ctx.font = `${13 / z}px ui-sans-serif, system-ui`;
      ctx.textBaseline = "bottom";
      ctx.fillText(b.name, b.x - b.width / 2 + 6 / z, b.y - b.height / 2 - 5 / z);
      ctx.textBaseline = "alphabetic";
    }
  }
}
