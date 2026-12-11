import type {
  AnyNode,
  Block,
  FurnitureNode,
  ImageNode,
  SeatNode,
  SeatmapDocument,
  ZoneNode,
} from "../editor/models";
import { isFurniture, isImage, isLabel, isSeat, isText, isZone } from "../editor/models";
import { Camera } from "../editor/engine/Camera";
import { SpatialIndex } from "../editor/engine/SpatialIndex";
import { blockAABB, rectsIntersect } from "../editor/models/geometry";
import { orderForDraw } from "../editor/engine/drawOrder";
import { resolvePreviewPalette, type PreviewPalette } from "./palette";
import type { SeatAvailability } from "./availability";
import type { ZoomLevel } from "./levels";
import {
  DEFAULT_TITLE_FONT_SIZE,
  TITLE_GAP,
  hasTitle,
  resolveBlockLayout,
  titleAnchor,
  type BlockLayoutOverride,
} from "../editor/blocks/layout";

/**
 * The buyer's view of the venue.
 *
 * A separate renderer from the editor's, deliberately. The editor's draws
 * gizmo handles, marquees, snap guides and a selection overlay — none of which
 * mean anything to someone buying a ticket — and its seat fast path is a
 * measured hot path that should not grow a second set of states. The two share
 * the camera, the spatial index and the palette; they do not share a draw pass.
 */
export interface PreviewRenderInput {
  document: SeatmapDocument;
  camera: Camera;
  index: SpatialIndex;
  availability: ReadonlyMap<string, SeatAvailability>;
  picked: ReadonlySet<string>;
  hoverId: string | null;
  /** Keyboard cursor, drawn as a ring so tabbing through is visible. */
  focusId: string | null;
  labelsVisible: boolean;
  hasCustomZ: boolean;
  /** Which of the three views to draw. */
  level: ZoomLevel;
  /**
   * Node ids belonging to the block being worked in, at level 3.
   *
   * Null at every other level. Everything outside it is dimmed rather than
   * hidden: a section that vanished would leave the buyer unable to see where
   * they are in the house.
   */
  focusMembers: ReadonlySet<string> | null;
  /** Nodes the active floor filters out. Empty when no floor is selected. */
  hiddenNodes: ReadonlySet<string>;
  hiddenBlocks: ReadonlySet<string>;
}

/** How far back out-of-focus seating is pushed at the seat level. */
const OUT_OF_FOCUS_ALPHA = 0.22;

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

export class PreviewRenderer {
  private readonly ctx: CanvasRenderingContext2D;
  private cssW = 1;
  private cssH = 1;
  private dpr = 1;
  private images = new Map<string, HTMLImageElement>();
  /** Category id to colour. The engine refreshes it when the document changes,
   *  so a seat's tier costs a map lookup rather than a scan of the categories. */
  categoryColours = new Map<string, string>();
  private palette: PreviewPalette = resolvePreviewPalette();
  private blockLayout: BlockLayoutOverride | undefined;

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

  render(input: PreviewRenderInput): void {
    const ctx = this.ctx;
    const cam = input.camera;
    const z = cam.state.zoom;
    this.palette = resolvePreviewPalette();
    this.blockLayout = input.document.blockLayout;
    const pal = this.palette;

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = pal.stage;
    ctx.fillRect(0, 0, this.cssW, this.cssH);

    ctx.save();
    ctx.translate(this.cssW / 2, this.cssH / 2);
    ctx.scale(z, z);
    ctx.translate(-cam.state.x, -cam.state.y);

    const vp = cam.worldViewport();

    // Level 1 is a map of the house, not of its seats: ten thousand two-pixel
    // dots say nothing that the section outlines do not say better, and the
    // React overlay carries the counts.
    const showSeats = input.level >= 2;
    const showNumbers = input.level === 3;
    const focus = input.focusMembers;

    for (const b of input.document.blocks) {
      if (!b.visible || input.hiddenBlocks.has(b.id)) continue;
      if (!rectsIntersect(blockAABB(b), vp)) continue;
      this.drawBlock(b, z, input.level, focus !== null && b.nodeIds.some((id) => focus.has(id)));
    }

    const inView = input.index.queryRect(vp);
    const onFloor = input.hiddenNodes.size
      ? inView.filter((n) => !input.hiddenNodes.has(n.id))
      : inView;
    const visible: AnyNode[] = orderForDraw(onFloor, input.hasCustomZ);
    for (const n of visible) if (n.visible && isImage(n)) this.drawImage(n);
    for (const n of visible) {
      if (!n.visible) continue;
      if (isFurniture(n)) this.drawFurniture(n, z);
      else if (isZone(n)) this.drawZone(n, z);
    }
    if (showSeats) {
      for (const n of visible) {
        if (!n.visible || !isSeat(n)) continue;
        const dimmed = focus !== null && !focus.has(n.id);
        if (dimmed) ctx.globalAlpha = OUT_OF_FOCUS_ALPHA;
        this.drawSeat(
          n,
          z,
          input.availability.get(n.id) ?? "available",
          input.picked.has(n.id),
          !dimmed && input.hoverId === n.id,
          !dimmed && input.focusId === n.id,
          showNumbers,
        );
        if (dimmed) ctx.globalAlpha = 1;
      }
    }
    // Row and column labels belong to the seat level. Before that they are
    // numbering for seats the buyer cannot see yet.
    if (showNumbers) {
      for (const n of visible) {
        if (!n.visible) continue;
        if (isLabel(n) && !input.labelsVisible) continue;
        if (!isLabel(n) && !isText(n)) continue;
        const dimmed = focus !== null && !focus.has(n.id);
        if (dimmed) ctx.globalAlpha = OUT_OF_FOCUS_ALPHA;
        this.drawTextish(n, z);
        if (dimmed) ctx.globalAlpha = 1;
      }
    }

    ctx.restore();
  }

  /**
   * Blocks read as sections here: a name and a soft edge, no selection state.
   *
   * At the venue level they carry the whole map, so they are drawn heavier; at
   * the seat level the one being worked in is outlined and the rest recede.
   */
  private drawBlock(b: Block, z: number, level: ZoomLevel, focused: boolean): void {
    const ctx = this.ctx;
    const x = b.x - b.width / 2;
    const y = b.y - b.height / 2;
    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.rotate(b.rotation);
    ctx.translate(-b.x, -b.y);
    ctx.fillStyle = b.style.fill;
    ctx.strokeStyle = focused ? this.palette.picked : b.style.border;
    ctx.lineWidth = (focused ? 2.4 : level === 1 ? 1.8 : 1.2) / z;
    if (b.shape === "circle") {
      ctx.beginPath();
      ctx.ellipse(b.x, b.y, b.width / 2, b.height / 2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (b.shape === "roundedRectangle") {
      roundRectPath(ctx, x, y, b.width, b.height, 10 / z + 6);
      ctx.fill();
      ctx.stroke();
    } else {
      ctx.fillRect(x, y, b.width, b.height);
      ctx.strokeRect(x, y, b.width, b.height);
    }
    // Not at level 1: the overlay card names the block there, and two labels
    // for one section is one too many.
    const layout = resolveBlockLayout(b, this.blockLayout);
    if (level > 1 && z > 0.15 && hasTitle(b.name, layout)) {
      const anchor = titleAnchor(
        { x, y, width: b.width, height: b.height },
        layout.title.position,
        TITLE_GAP / z,
      );
      ctx.fillStyle = this.palette.blockLabel;
      ctx.font = `${DEFAULT_TITLE_FONT_SIZE / z}px ui-sans-serif, system-ui`;
      ctx.textAlign = anchor.align;
      ctx.textBaseline = anchor.baseline;
      ctx.fillText(b.name, anchor.x, anchor.y);
      ctx.textAlign = "left";
      ctx.textBaseline = "alphabetic";
    }
    ctx.restore();
  }

  private bitmap(src: string): HTMLImageElement | null {
    const cached = this.images.get(src);
    if (cached) return cached.complete && cached.naturalWidth > 0 ? cached : null;
    const img = new Image();
    img.onload = () => this.onAssetLoad();
    img.src = src;
    this.images.set(src, img);
    return null;
  }

  private drawImage(node: ImageNode): void {
    const ctx = this.ctx;
    const img = this.bitmap(node.src);
    if (!img) return;
    ctx.save();
    ctx.translate(node.x, node.y);
    if (node.rotation) ctx.rotate(node.rotation);
    ctx.globalAlpha = node.opacity ?? 1;
    ctx.drawImage(img, -node.width / 2, -node.height / 2, node.width, node.height);
    ctx.restore();
  }

  private drawZone(zone: ZoneNode, z: number): void {
    const ctx = this.ctx;
    const w = zone.width;
    const h = zone.height;
    ctx.save();
    ctx.translate(zone.x, zone.y);
    if (zone.rotation) ctx.rotate(zone.rotation);
    ctx.fillStyle = this.palette.accentFill;
    ctx.strokeStyle = this.palette.blockLabel;
    ctx.lineWidth = 1.4 / z;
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
      ctx.fillText(zone.name, 0, -2 / z);
      ctx.font = `${16 / z}px ui-monospace, monospace`;
      ctx.fillText(`${zone.capacity} standing`, 0, 18 / z);
      ctx.textAlign = "left";
    }
    ctx.restore();
  }

  private drawFurniture(node: FurnitureNode, z: number): void {
    const ctx = this.ctx;
    const w = node.width;
    const h = node.height;
    ctx.save();
    ctx.translate(node.x, node.y);
    if (node.rotation) ctx.rotate(node.rotation);
    const solid = node.kind === "stage" || node.kind === "bar" || node.kind === "restroom";
    ctx.strokeStyle = this.palette.blockLabel;
    ctx.lineWidth = 1.2 / z;
    if (solid) {
      ctx.fillStyle = this.palette.placeholder;
      ctx.fillRect(-w / 2, -h / 2, w, h);
    } else {
      ctx.setLineDash([6 / z, 4 / z]);
    }
    ctx.strokeRect(-w / 2, -h / 2, w, h);
    ctx.setLineDash([]);
    if (z > 0.3) {
      ctx.fillStyle = this.palette.blockLabel;
      ctx.font = `${Math.min(14, h * 0.5) / z}px ui-sans-serif, system-ui`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(node.label, 0, 0);
      ctx.textAlign = "left";
      ctx.textBaseline = "alphabetic";
    }
    ctx.restore();
  }

  /**
   * Availability decides the fill; the category only tints a seat you can
   * actually buy. Colouring a sold seat by its price tier would advertise a
   * tier the buyer cannot have.
   */
  private seatFill(availability: SeatAvailability, tier: string | null): string {
    if (availability === "unavailable") return this.palette.blocked;
    if (availability === "reserved") return this.palette.taken;
    return tier ?? this.palette.free;
  }

  private categoryColour(seat: SeatNode): string | null {
    const id = seat.metadata.categoryId;
    if (!id) return null;
    return this.categoryColours.get(id) ?? null;
  }

  private drawSeat(
    seat: SeatNode,
    z: number,
    availability: SeatAvailability,
    picked: boolean,
    hover: boolean,
    focused: boolean,
    numbers: boolean,
  ): void {
    const ctx = this.ctx;
    const w = seat.width;
    const h = seat.height;
    const ringed = picked || hover || focused || seat.metadata.accessible;
    // Seat numbers are the seat level's whole point, and illegible below it.
    const showText = numbers && w * z > 14;

    let fill = this.seatFill(availability, this.categoryColour(seat));
    if (picked) fill = this.palette.picked;
    else if (hover && availability === "available") fill = this.palette.focus;

    // Same trade as the editor's fast path: an undecorated seat is one fill and
    // no save/restore, which is most of the map when it is zoomed out.
    if (!seat.rotation && seat.shape !== "custom" && !ringed && !showText) {
      ctx.fillStyle = fill;
      this.seatPath(ctx, seat.x, seat.y, w, h, seat.shape);
      ctx.fill();
      return;
    }

    ctx.save();
    ctx.translate(seat.x, seat.y);
    if (seat.rotation) ctx.rotate(seat.rotation);

    ctx.fillStyle = fill;
    this.seatPath(ctx, 0, 0, w, h, seat.shape);
    ctx.fill();

    if (seat.metadata.accessible) {
      ctx.strokeStyle = this.palette.accessible;
      ctx.lineWidth = 1.5 / z;
      this.seatPath(ctx, 0, 0, w, h, seat.shape);
      ctx.stroke();
    }
    if (picked) {
      ctx.strokeStyle = this.palette.pickedRing;
      ctx.lineWidth = 2.2 / z;
      this.seatPath(ctx, 0, 0, w * 1.25, h * 1.25, seat.shape);
      ctx.stroke();
    } else if (hover || focused) {
      ctx.strokeStyle = this.palette.focus;
      ctx.lineWidth = (focused ? 2.2 : 1.6) / z;
      this.seatPath(ctx, 0, 0, w * 1.25, h * 1.25, seat.shape);
      ctx.stroke();
    }

    if (showText) {
      ctx.fillStyle = picked ? this.palette.stage : this.palette.onStage;
      ctx.font = `${Math.min(h * 0.5, 11) / z}px ui-monospace, monospace`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(seat.column, 0, 0);
      ctx.textAlign = "left";
      ctx.textBaseline = "alphabetic";
    }
    ctx.restore();
  }

  private seatPath(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    w: number,
    h: number,
    shape: SeatNode["shape"],
  ): void {
    if (shape === "circle") {
      ctx.beginPath();
      ctx.ellipse(cx, cy, w / 2, h / 2, 0, 0, Math.PI * 2);
      return;
    }
    if (shape === "rounded") {
      roundRectPath(ctx, cx - w / 2, cy - h / 2, w, h, Math.min(w, h) * 0.28);
      return;
    }
    ctx.beginPath();
    ctx.rect(cx - w / 2, cy - h / 2, w, h);
  }

  private drawTextish(node: AnyNode, z: number): void {
    if (!isLabel(node) && !isText(node)) return;
    const ctx = this.ctx;
    const size = isText(node) ? node.fontSize : 13;
    if (size * z < 5) return;
    ctx.save();
    ctx.translate(node.x, node.y);
    if (node.rotation) ctx.rotate(node.rotation);
    ctx.fillStyle = isText(node) ? node.color : this.palette.labelText;
    ctx.font = `${size}px ui-sans-serif, system-ui`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(node.text, 0, 0);
    ctx.restore();
  }
}
