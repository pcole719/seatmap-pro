import type { Point } from "../models";
import type {
  AnyNode,
  Block,
  FurnitureNode,
  ImageNode,
  Rect,
  SeatNode,
  SeatmapDocument,
  ZoneNode,
} from "../models";
import { isFurniture, isImage, isLabel, isSeat, isText, isZone } from "../models";
import { Camera } from "./Camera";
import { SpatialIndex } from "./SpatialIndex";
import { blockAABB, nodeAABB, rectsIntersect } from "../models/geometry";
import { selectionHandles } from "./gizmo";
import { orderForDraw } from "./drawOrder";
import { resolvePalette, type Palette } from "./palette";
import type { BlockLayoutOverride } from "../blocks/layout";
import { placeSeats } from "../rows/geometry";
import { ROW_SEAT_SPACING } from "./EditorEngine";
import type { Guide } from "./snapping";
import {
  TITLE_GAP,
  frameBox,
  hasTitle,
  resolveBlockLayout,
  titleAnchor,
  type BlockLayout,
} from "../blocks/layout";
import { columnLabels, rowLabels, type EdgeLabel } from "../blocks/labels";
import { buildSeatThemes, themedFill, type ResolvedTheme } from "./blockTheme";

export interface RenderInput {
  document: SeatmapDocument;
  camera: Camera;
  selection: Set<string>;
  hoverId: string | null;
  marquee: Rect | null; // screen-space
  /** Live marquee coverage, not yet committed to the store. When set it stands
   *  in for the selection: the drag will replace it on pointerup anyway. */
  pendingSelection: Set<string> | null;
  /** The row being drawn, in world space. */
  rowPreview: { from: Point; to: Point } | null;
  index: SpatialIndex;
  labelsVisible: boolean;
  guides: Guide[];
  /** Whether anything has been raised or lowered; gates the draw-order sort. */
  hasCustomZ: boolean;
  /** Document revision, so per-block derivations can be cached across frames. */
  rev: number;
  /** What the active floor filters out. Empty when no floor is selected. */
  hiddenNodes: ReadonlySet<string>;
  hiddenBlocks: ReadonlySet<string>;
}

const statusFill = (p: Palette, status: SeatNode["status"]): string =>
  status === "available"
    ? p.available
    : status === "locked"
      ? p.locked
      : status === "sold"
        ? p.sold
        : p.disabled;

const categoryColorCache = new Map<string, string>();
function categoryColor(category: string | undefined): string | null {
  if (!category) return null;
  const hit = categoryColorCache.get(category);
  if (hit) return hit;
  let h = 0;
  for (let i = 0; i < category.length; i++) h = (h * 31 + category.charCodeAt(i)) % 360;
  const c = `hsl(${h}, 55%, 55%)`;
  categoryColorCache.set(category, c);
  return c;
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/**
 * Layered Canvas2D renderer. Layers are drawn in order:
 * background -> blocks -> seats -> labels -> selection -> interaction.
 * Off-screen nodes are culled via the spatial index / AABB tests.
 */
export class CanvasRenderer {
  private readonly ctx: CanvasRenderingContext2D;
  private cssW = 1;
  private cssH = 1;
  private dpr = 1;
  private svgCache = new Map<string, HTMLImageElement>();
  private palette: Palette = resolvePalette();
  /** The document's default block presentation, refreshed each frame. */
  private blockLayout: BlockLayoutOverride | undefined;
  /** Document revision the caches below were built against. */
  private rev = -1;
  /** Resolved themes by seat id, or null when nothing is themed at all. */
  private themes: Map<string, ResolvedTheme> | null = null;
  private document: SeatmapDocument = { nodes: [], blocks: [] } as unknown as SeatmapDocument;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly onAssetLoad: () => void,
  ) {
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

  private svgImage(svg: string): HTMLImageElement | null {
    const cached = this.svgCache.get(svg);
    if (cached) return cached.complete && cached.naturalWidth > 0 ? cached : null;
    const img = new Image();
    img.onload = () => this.onAssetLoad();
    img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
    this.svgCache.set(svg, img);
    return null;
  }

  render(input: RenderInput): void {
    const { ctx } = this;
    const cam = input.camera;
    const z = cam.state.zoom;
    const shown = input.pendingSelection ?? input.selection;
    // Resolved once per frame from the cache, never per draw call.
    this.palette = resolvePalette();
    this.blockLayout = input.document.blockLayout;
    this.document = input.document;
    if (this.rev !== input.rev) {
      // Rebuilt only on a document change, and only when something is actually
      // themed. An unthemed venue never allocates the map and never looks in
      // it, so the feature costs it nothing.
      this.themes = buildSeatThemes(input.document);
      this.rev = input.rev;
    }
    const pal = this.palette;

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = pal.stage;
    ctx.fillRect(0, 0, this.cssW, this.cssH);

    ctx.save();
    ctx.translate(this.cssW / 2, this.cssH / 2);
    ctx.scale(z, z);
    ctx.translate(-cam.state.x, -cam.state.y);

    const vp = cam.worldViewport();

    // background layer
    this.drawGrid(z, vp);
    // block layer
    for (const b of input.document.blocks) {
      if (!b.visible || input.hiddenBlocks.has(b.id)) continue;
      if (!rectsIntersect(blockAABB(b), vp)) continue;
      this.drawBlock(b, z, shown.has(b.id));
    }
    // Images first: a floorplan underlay is traced over, so it belongs beneath
    // every seat regardless of document order.
    const all = input.index.queryRect(vp);
    const onFloor = input.hiddenNodes.size ? all.filter((n) => !input.hiddenNodes.has(n.id)) : all;
    const visible = orderForDraw(onFloor, input.hasCustomZ);
    for (const n of visible) {
      if (n.visible && isImage(n)) this.drawImage(n);
    }
    // Furniture and zones sit under the seating: they are the room, not the
    // inventory, and a seat must never be hidden behind a stage block.
    for (const n of visible) {
      if (!n.visible) continue;
      if (isFurniture(n)) this.drawFurniture(n, z, shown.has(n.id));
      else if (isZone(n)) this.drawZone(n, z, shown.has(n.id));
    }
    for (const n of visible) {
      if (!n.visible) continue;
      if (isSeat(n)) this.drawSeat(n, z, shown.has(n.id), input.hoverId === n.id);
    }
    for (const n of visible) {
      if (!n.visible) continue;
      if (isLabel(n) && !input.labelsVisible) continue;
      if (isLabel(n) || isText(n)) this.drawTextish(n, z);
    }
    // Selection layer. Suppressed mid-marquee: the rubber band is the
    // affordance, and gizmo handles for a selection about to be replaced are
    // noise the user cannot act on.
    if (!input.pendingSelection) this.drawSelectionOverlay(input, z);
    // snap guides
    if (input.guides.length) this.drawGuides(input.guides, z);
    if (input.rowPreview) this.drawRowPreview(input.rowPreview, z);

    ctx.restore();

    // interaction layer (screen space)
    if (input.marquee) this.drawMarquee(input.marquee);
  }

  private drawGrid(z: number, vp: Rect): void {
    const ctx = this.ctx;
    let step = 50;
    while (step * z < 26) step *= 2;
    while (step * z > 120) step /= 2;
    ctx.lineWidth = 1 / z;
    ctx.strokeStyle = this.palette.grid;
    ctx.beginPath();
    for (let x = Math.floor(vp.x / step) * step; x < vp.x + vp.width; x += step) {
      ctx.moveTo(x, vp.y);
      ctx.lineTo(x, vp.y + vp.height);
    }
    for (let y = Math.floor(vp.y / step) * step; y < vp.y + vp.height; y += step) {
      ctx.moveTo(vp.x, y);
      ctx.lineTo(vp.x + vp.width, y);
    }
    ctx.stroke();
  }

  private drawBlock(b: Block, z: number, selected: boolean): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.rotate(b.rotation);
    ctx.translate(-b.x, -b.y);
    // The frame is the seating box grown by the padding, so padding moves the
    // outline, the title and the edge labels together and never a seat.
    const layout = resolveBlockLayout(b, this.blockLayout);
    const frame = frameBox(b, layout);
    const outline = layout.outline;

    ctx.fillStyle = b.style.fill;
    ctx.strokeStyle = selected ? this.palette.accent : b.style.border;
    ctx.lineWidth = (selected ? 2 : outline.width) / z;
    if (!selected && outline.dashed) ctx.setLineDash([6 / z, 4 / z]);
    const stroke = selected || outline.visible;
    if (b.shape === "circle") {
      ctx.beginPath();
      ctx.ellipse(
        frame.x + frame.width / 2,
        frame.y + frame.height / 2,
        frame.width / 2,
        frame.height / 2,
        0,
        0,
        Math.PI * 2,
      );
      ctx.fill();
      if (stroke) ctx.stroke();
    } else if (b.shape === "roundedRectangle") {
      roundRectPath(ctx, frame.x, frame.y, frame.width, frame.height, 10 / z + 6);
      ctx.fill();
      if (stroke) ctx.stroke();
    } else {
      ctx.fillRect(frame.x, frame.y, frame.width, frame.height);
      if (stroke) ctx.strokeRect(frame.x, frame.y, frame.width, frame.height);
    }
    ctx.setLineDash([]);

    this.drawBlockTitle(b, z, layout, frame);
    this.drawEdgeLabels(b, z, layout);
    ctx.restore();
  }

  /**
   * Row and column labels the block draws for itself.
   *
   * Cached per block against the document revision: deriving them walks the
   * block's seats, which at 10k in one block would be a full pass every frame.
   * Blocks that do not ask for labels never build a cache entry at all.
   */
  private edgeLabelCache = new Map<string, { rev: number; labels: EdgeLabel[] }>();

  private drawEdgeLabels(b: Block, z: number, layout: BlockLayout): void {
    if (!layout.rowLabels.visible && !layout.columnLabels.visible) return;
    const size = Math.max(layout.rowLabels.fontSize, layout.columnLabels.fontSize);
    if (size * z < 5) return;

    const cached = this.edgeLabelCache.get(b.id);
    let labels: EdgeLabel[];
    if (cached && cached.rev === this.rev) {
      labels = cached.labels;
    } else {
      const members = new Set(b.nodeIds);
      const seats = this.seatsOf(members);
      labels = [...rowLabels(b, seats, layout), ...columnLabels(b, seats, layout)];
      this.edgeLabelCache.set(b.id, { rev: this.rev, labels });
    }
    if (!labels.length) return;

    const ctx = this.ctx;
    ctx.fillStyle = this.palette.labelText;
    ctx.font = `${size / z}px ui-sans-serif, system-ui`;
    for (const l of labels) {
      ctx.textAlign = l.align;
      ctx.textBaseline = l.baseline;
      ctx.fillText(l.text, l.x, l.y);
    }
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
  }

  private seatsOf(members: ReadonlySet<string>): SeatNode[] {
    const out: SeatNode[] = [];
    for (const n of this.document.nodes) if (isSeat(n) && members.has(n.id)) out.push(n);
    return out;
  }

  /**
   * The block's name, where its layout says to put it.
   *
   * Returns before measuring anything when there is nothing to draw: a block
   * with an empty name has no title, and must not reserve the space for one.
   */
  private drawBlockTitle(b: Block, z: number, layout: BlockLayout, frame: Rect): void {
    if (z <= 0.15) return;
    if (!hasTitle(b.name, layout)) return;

    const ctx = this.ctx;
    // The gap is constant on screen, so it shrinks in world units as the
    // camera pulls back; the configured offset is in world units and does not.
    const anchor = titleAnchor(frame, layout.title.position, TITLE_GAP / z + layout.title.offset);
    ctx.fillStyle = this.palette.blockLabel;
    ctx.font = `${layout.title.fontSize / z}px ui-sans-serif, system-ui`;
    ctx.textAlign = anchor.align;
    ctx.textBaseline = anchor.baseline;
    ctx.fillText(b.name, anchor.x, anchor.y);
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
  }

  /**
   * A placed image — a floorplan underlay, or any reference art.
   *
   * `opacity` lets it sit behind the seating without competing with it, and a
   * frame is drawn while the bitmap is still decoding so the node does not
   * simply vanish on first paint.
   */
  private drawImage(node: ImageNode): void {
    const ctx = this.ctx;
    const img = this.bitmap(node.src);
    ctx.save();
    ctx.translate(node.x, node.y);
    if (node.rotation) ctx.rotate(node.rotation);
    ctx.globalAlpha = node.opacity ?? 1;
    if (img) {
      ctx.drawImage(img, -node.width / 2, -node.height / 2, node.width, node.height);
    } else {
      ctx.globalAlpha = 1;
      ctx.strokeStyle = this.palette.placeholder;
      ctx.setLineDash([6, 4]);
      ctx.strokeRect(-node.width / 2, -node.height / 2, node.width, node.height);
      ctx.setLineDash([]);
    }
    ctx.restore();
  }

  /** Decoded bitmaps, keyed by source; shares the SVG cache's load callback. */
  private bitmap(src: string): HTMLImageElement | null {
    const cached = this.svgCache.get(src);
    if (cached) return cached.complete && cached.naturalWidth > 0 ? cached : null;
    const img = new Image();
    img.onload = () => this.onAssetLoad();
    img.src = src;
    this.svgCache.set(src, img);
    return null;
  }

  /**
   * A general-admission area: the region, its name, and the headcount.
   *
   * Drawn hatched rather than solid so it reads as "an area holding people"
   * rather than as one enormous seat.
   */
  private drawZone(zone: ZoneNode, z: number, selected: boolean): void {
    const ctx = this.ctx;
    const w = zone.width;
    const h = zone.height;
    ctx.save();
    ctx.translate(zone.x, zone.y);
    if (zone.rotation) ctx.rotate(zone.rotation);

    ctx.fillStyle = this.palette.accentFill;
    ctx.strokeStyle = selected ? this.palette.accent : this.palette.blockLabel;
    ctx.lineWidth = (selected ? 2 : 1.5) / z;
    if (zone.shape === "circle") {
      ctx.beginPath();
      ctx.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (zone.shape === "roundedRectangle") {
      roundRectPath(ctx, -w / 2, -h / 2, w, h, 10 / z + 6);
      ctx.fill();
      ctx.stroke();
    } else {
      ctx.fillRect(-w / 2, -h / 2, w, h);
      ctx.strokeRect(-w / 2, -h / 2, w, h);
    }

    if (z > 0.25) {
      ctx.fillStyle = this.palette.blockLabel;
      ctx.textAlign = "center";
      ctx.font = `${13 / z}px ui-sans-serif, system-ui`;
      ctx.textBaseline = "alphabetic";
      ctx.fillText(zone.name, 0, -2 / z);
      ctx.font = `${16 / z}px ui-monospace, monospace`;
      ctx.fillText(`${zone.capacity}`, 0, 18 / z);
      ctx.textAlign = "left";
    }
    ctx.restore();
  }

  /** Stage, aisles, stairs and the rest — context, never inventory. */
  private drawFurniture(node: FurnitureNode, z: number, selected: boolean): void {
    const ctx = this.ctx;
    const w = node.width;
    const h = node.height;
    ctx.save();
    ctx.translate(node.x, node.y);
    if (node.rotation) ctx.rotate(node.rotation);

    const solid = node.kind === "stage" || node.kind === "bar" || node.kind === "restroom";
    ctx.fillStyle = solid ? this.palette.placeholder : "transparent";
    ctx.strokeStyle = selected ? this.palette.accent : this.palette.blockLabel;
    ctx.lineWidth = (selected ? 2 : 1.2) / z;
    if (!solid) ctx.setLineDash([6 / z, 4 / z]);
    if (solid) ctx.fillRect(-w / 2, -h / 2, w, h);
    ctx.strokeRect(-w / 2, -h / 2, w, h);
    ctx.setLineDash([]);

    if (z > 0.3) {
      ctx.fillStyle = this.palette.blockLabel;
      ctx.font = `${Math.min(14, h * 0.5) / z}px ui-sans-serif, system-ui`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(node.label, 0, 0);
      ctx.textAlign = "left";
    }
    ctx.restore();
  }

  private drawSeat(seat: SeatNode, z: number, selected: boolean, hover: boolean): void {
    const ctx = this.ctx;
    const w = seat.width;
    const h = seat.height;
    const theme = this.themes?.get(seat.id);
    const decorated =
      selected || seat.metadata.accessible || seat.status === "locked" || theme?.plain === false;
    const showText = z > 0.9 && w * z > 14;

    // Fast path: unrotated preset seat with no outlines/text — one fill, zero
    // context save/translate/restore. This is ~99% of seats when zoomed out on
    // a 10k-seat venue and roughly halves per-seat draw cost. A themed seat
    // keeps it as long as the theme is only a colour: `plain` is what decides.
    if (!seat.rotation && seat.shape !== "custom" && !decorated && !showText) {
      const cat = categoryColor(seat.metadata.category);
      ctx.fillStyle = hover
        ? this.palette.hover
        : themedFill(seat, theme, statusFill(this.palette, seat.status), cat);
      if (seat.shape === "circle") {
        ctx.beginPath();
        ctx.ellipse(seat.x, seat.y, w / 2, h / 2, 0, 0, Math.PI * 2);
        ctx.fill();
      } else if (seat.shape === "rounded") {
        roundRectPath(ctx, seat.x - w / 2, seat.y - h / 2, w, h, Math.min(w, h) * 0.28);
        ctx.fill();
      } else {
        ctx.fillRect(seat.x - w / 2, seat.y - h / 2, w, h);
      }
      return;
    }

    ctx.save();
    ctx.translate(seat.x, seat.y);
    if (seat.rotation) ctx.rotate(seat.rotation);

    if (seat.shape === "custom" && seat.svg) {
      const img = this.svgImage(seat.svg);
      if (img) ctx.drawImage(img, -w / 2, -h / 2, w, h);
      else {
        ctx.fillStyle = this.palette.placeholder;
        ctx.fillRect(-w / 2, -h / 2, w, h);
      }
    } else {
      const cat = categoryColor(seat.metadata.category);
      ctx.fillStyle = themedFill(seat, theme, statusFill(this.palette, seat.status), cat);
      if (hover && !selected) ctx.fillStyle = this.palette.hover;
      if (seat.shape === "circle") {
        ctx.beginPath();
        ctx.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2);
        ctx.fill();
      } else if (seat.shape === "rounded") {
        roundRectPath(ctx, -w / 2, -h / 2, w, h, Math.min(w, h) * 0.28);
        ctx.fill();
      } else {
        ctx.fillRect(-w / 2, -h / 2, w, h);
      }
    }

    if (theme?.border) {
      ctx.strokeStyle = theme.border;
      ctx.lineWidth = (theme.borderWidth ?? 1) / z;
      this.strokeSeatOutline(seat, w, h);
    }
    if (theme?.outline) {
      ctx.strokeStyle = theme.outline;
      ctx.lineWidth = (theme.borderWidth ?? 1.5) / z;
      this.strokeSeatOutline(seat, w * 1.2, h * 1.2);
    }
    if (seat.metadata.accessible) {
      ctx.strokeStyle = this.palette.accessible;
      ctx.lineWidth = 1.5 / z;
      this.strokeSeatOutline(seat, w, h);
    }
    if (seat.status === "locked") {
      ctx.strokeStyle = this.palette.lockedOutline;
      ctx.lineWidth = 1.5 / z;
      this.strokeSeatOutline(seat, w, h);
    }
    if (selected) {
      ctx.strokeStyle = this.palette.accent;
      ctx.lineWidth = 2.2 / z;
      this.strokeSeatOutline(seat, w * 1.15, h * 1.15);
    }

    if (showText) {
      ctx.fillStyle = theme?.textColor ?? this.palette.onStage;
      ctx.font = `${theme?.fontSize ?? Math.min(h * 0.5, 11)}px ui-monospace, monospace`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(seat.column, 0, 0.5);
      ctx.textAlign = "left";
    }
    ctx.restore();
  }

  private strokeSeatOutline(seat: SeatNode, w: number, h: number): void {
    const ctx = this.ctx;
    if (seat.shape === "circle") {
      ctx.beginPath();
      ctx.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2);
      ctx.stroke();
    } else if (seat.shape === "rounded") {
      roundRectPath(ctx, -w / 2, -h / 2, w, h, Math.min(w, h) * 0.28);
      ctx.stroke();
    } else {
      ctx.strokeRect(-w / 2, -h / 2, w, h);
    }
  }

  private drawTextish(n: AnyNode, z: number): void {
    if (!isLabel(n) && !isText(n)) return;
    const ctx = this.ctx;
    const size = isText(n) ? n.fontSize : 13;
    ctx.save();
    ctx.translate(n.x, n.y);
    if (n.rotation) ctx.rotate(n.rotation);
    ctx.fillStyle = isText(n) ? n.color : this.palette.labelText;
    ctx.font = `${size}px ui-sans-serif, system-ui`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(n.text, 0, 0);
    ctx.textAlign = "left";
    ctx.restore();
    void z;
  }

  private drawSelectionOverlay(input: RenderInput, z: number): void {
    const ctx = this.ctx;
    const nodes = input.document.nodes.filter((n) => input.selection.has(n.id));
    const selBlocks = input.document.blocks.filter((b) => input.selection.has(b.id));
    if (!nodes.length && !selBlocks.length) return;
    const rects: Rect[] = nodes.map(nodeAABB).concat(selBlocks.map(blockAABB));
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const r of rects) {
      minX = Math.min(minX, r.x);
      minY = Math.min(minY, r.y);
      maxX = Math.max(maxX, r.x + r.width);
      maxY = Math.max(maxY, r.y + r.height);
    }
    const bounds: Rect = { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
    ctx.strokeStyle = this.palette.accent;
    ctx.lineWidth = 1 / z;
    ctx.setLineDash([4 / z, 3 / z]);
    ctx.strokeRect(bounds.x, bounds.y, bounds.width, bounds.height);
    ctx.setLineDash([]);

    // transform handles (constant screen size)
    const hs = 8 / z;
    const handles = selectionHandles(bounds, z);
    const rotate = handles.find((h) => h.id === "rotate");
    if (rotate) {
      ctx.beginPath();
      ctx.moveTo(bounds.x + bounds.width / 2, bounds.y);
      ctx.lineTo(rotate.x, rotate.y);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(rotate.x, rotate.y, hs * 0.7, 0, Math.PI * 2);
      ctx.fillStyle = this.palette.onStage;
      ctx.fill();
      ctx.stroke();
    }
    ctx.fillStyle = this.palette.onStage;
    for (const h of handles) {
      if (h.id === "rotate") continue;
      ctx.fillRect(h.x - hs / 2, h.y - hs / 2, hs, hs);
      ctx.strokeRect(h.x - hs / 2, h.y - hs / 2, hs, hs);
    }
  }

  /** The row tool's rubber band, with the seats it would create. */
  private drawRowPreview(preview: { from: Point; to: Point }, z: number): void {
    const ctx = this.ctx;
    const path = { start: preview.from, end: preview.to, sagitta: 0 };
    const length = Math.hypot(preview.to.x - preview.from.x, preview.to.y - preview.from.y);
    const count = Math.max(1, Math.round(length / ROW_SEAT_SPACING) + 1);

    ctx.strokeStyle = this.palette.accent;
    ctx.lineWidth = 1 / z;
    ctx.setLineDash([5 / z, 4 / z]);
    ctx.beginPath();
    ctx.moveTo(preview.from.x, preview.from.y);
    ctx.lineTo(preview.to.x, preview.to.y);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = this.palette.accentFill;
    ctx.strokeStyle = this.palette.accent;
    for (const place of placeSeats(path, count)) {
      ctx.beginPath();
      ctx.ellipse(place.x, place.y, 9, 9, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  private drawGuides(guides: Guide[], z: number): void {
    const ctx = this.ctx;
    ctx.strokeStyle = this.palette.guide;
    ctx.lineWidth = 1 / z;
    ctx.setLineDash([5 / z, 3 / z]);
    ctx.beginPath();
    for (const g of guides) {
      if (g.orient === "v") {
        ctx.moveTo(g.pos, g.from);
        ctx.lineTo(g.pos, g.to);
      } else {
        ctx.moveTo(g.from, g.pos);
        ctx.lineTo(g.to, g.pos);
      }
    }
    ctx.stroke();
    ctx.setLineDash([]);
  }

  private drawMarquee(m: Rect): void {
    const ctx = this.ctx;
    ctx.fillStyle = this.palette.accentFill;
    ctx.strokeStyle = this.palette.accent;
    ctx.lineWidth = 1;
    ctx.fillRect(m.x, m.y, m.width, m.height);
    ctx.strokeRect(m.x + 0.5, m.y + 0.5, m.width, m.height);
  }
}
