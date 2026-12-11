import type { Block, Point, Rect } from "../models";
import { DEFAULT_NUMBERING, type NumberingRule } from "../rows/numbering";

/**
 * How a block presents itself: where its title sits, and whether it has one.
 *
 * The renderer used to hard-code all of this — a 13px label, always drawn,
 * always above the top-left corner — which meant a block's title was not
 * addressable. A venue with twelve sections could not put their names anywhere
 * but one corner, and a block with no name drew an empty string in a space it
 * had already reserved.
 *
 * `BlockLayout` is the one place block presentation lives. T6.1 defines the
 * title; the rest of the layout (padding, row and column labels, outline) grows
 * into this same object rather than into a second parallel field, because two
 * places to look for "how does this block draw" is one too many.
 */

/**
 * Nine anchors, three vertical by three horizontal — not free coordinates.
 *
 * A title that can be anywhere is a title nobody can align across twelve
 * blocks. Top and bottom sit just outside the block's edge, the way the
 * original hard-coded label did; middle sits inside it.
 */
export type TitlePosition =
  | "top-left"
  | "top-center"
  | "top-right"
  | "middle-left"
  | "middle-center"
  | "middle-right"
  | "bottom-left"
  | "bottom-center"
  | "bottom-right";

export const TITLE_POSITIONS: TitlePosition[] = [
  "top-left",
  "top-center",
  "top-right",
  "middle-left",
  "middle-center",
  "middle-right",
  "bottom-left",
  "bottom-center",
  "bottom-right",
];

export interface BlockTitleStyle {
  visible: boolean;
  position: TitlePosition;
  fontSize: number;
  /** Extra distance from the block's frame, on top of the standard gap. */
  offset: number;
}

export interface BlockPadding {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export type RowLabelSide = "left" | "right" | "both";
export type ColumnLabelSide = "top" | "bottom" | "both";

/**
 * How a run of labels is formatted.
 *
 * Reuses the numbering engine rather than growing a second formatter: it
 * already knows letters, odd/even, right-to-left, skip letters, prefixes and
 * suffixes, and a parallel one drifts from it inside a month.
 */
export type LabelFormat = NumberingRule;

export interface BlockLabelStyle {
  visible: boolean;
  format: LabelFormat;
  fontSize: number;
}

export interface RowLabelStyle extends BlockLabelStyle {
  side: RowLabelSide;
}

export interface ColumnLabelStyle extends BlockLabelStyle {
  side: ColumnLabelSide;
}

export interface BlockOutlineStyle {
  visible: boolean;
  width: number;
  dashed: boolean;
}

export interface BlockLayout {
  /**
   * Inner margin between the block's frame and its seating, per side.
   *
   * **Padding is layout, not geometry.** It changes where the frame and the
   * labels sit relative to the seats; it never moves a seat. Seats move only
   * through the row reconcile and the block transforms, so padding stays out of
   * the spatial index and out of undo-heavy geometry commands.
   */
  padding: BlockPadding;
  title: BlockTitleStyle;
  rowLabels: RowLabelStyle;
  columnLabels: ColumnLabelStyle;
  outline: BlockOutlineStyle;
}

/** What the renderer drew before any of this was configurable. */
export const DEFAULT_TITLE_FONT_SIZE = 13;

/** Screen-space gap between the block's edge and its title. */
export const TITLE_GAP = 5;

/**
 * What a block, or the document, actually stores.
 *
 * A **partial** of the full layout, group by group: a block records only what
 * it overrides, so changing the document's default still moves every block that
 * never disagreed with it. Storing a resolved copy on each block would freeze
 * them all against the first change.
 */
export interface BlockLayoutOverride {
  padding?: Partial<BlockPadding>;
  title?: Partial<BlockTitleStyle>;
  rowLabels?: Partial<RowLabelStyle>;
  columnLabels?: Partial<ColumnLabelStyle>;
  outline?: Partial<BlockOutlineStyle>;
}

/** Everything here reproduces what the renderer drew before it was
 *  configurable, so an existing venue looks identical until someone changes
 *  something on purpose. */
export const DEFAULT_BLOCK_LAYOUT: BlockLayout = {
  padding: { top: 0, right: 0, bottom: 0, left: 0 },
  title: { visible: true, position: "top-left", fontSize: DEFAULT_TITLE_FONT_SIZE, offset: 0 },
  rowLabels: { visible: false, side: "left", format: { ...DEFAULT_NUMBERING }, fontSize: 12 },
  columnLabels: { visible: false, side: "top", format: { ...DEFAULT_NUMBERING }, fontSize: 12 },
  outline: { visible: true, width: 1.5, dashed: false },
};

/**
 * The layout in force for one block.
 *
 * First user of the precedence chain the milestone is built on:
 * `block → document default → built-in`. Stated once, here, so the renderer,
 * the properties panel and the exporter cannot each invent their own order.
 */
export function resolveBlockLayout(
  block: Pick<Block, "layout">,
  documentDefault?: BlockLayoutOverride,
): BlockLayout {
  const base = documentDefault
    ? {
        ...DEFAULT_BLOCK_LAYOUT,
        ...documentDefault,
        padding: { ...DEFAULT_BLOCK_LAYOUT.padding, ...documentDefault.padding },
        title: { ...DEFAULT_BLOCK_LAYOUT.title, ...documentDefault.title },
        rowLabels: { ...DEFAULT_BLOCK_LAYOUT.rowLabels, ...documentDefault.rowLabels },
        columnLabels: { ...DEFAULT_BLOCK_LAYOUT.columnLabels, ...documentDefault.columnLabels },
        outline: { ...DEFAULT_BLOCK_LAYOUT.outline, ...documentDefault.outline },
      }
    : DEFAULT_BLOCK_LAYOUT;
  const own = block.layout;
  if (!own) return base;
  // Merged group by group, so overriding one field of one group leaves the
  // rest inherited rather than reset to the built-in defaults.
  return {
    padding: { ...base.padding, ...own.padding },
    title: { ...base.title, ...own.title },
    rowLabels: { ...base.rowLabels, ...own.rowLabels },
    columnLabels: { ...base.columnLabels, ...own.columnLabels },
    outline: { ...base.outline, ...own.outline },
  };
}

/**
 * The block's frame: its seating box, grown by the padding.
 *
 * Everything drawn *about* a block — its outline, its title, its row and column
 * labels — is placed against this rather than against the raw box, so padding
 * moves them all together and none of it touches a seat.
 */
export function frameBox(
  block: Pick<Block, "x" | "y" | "width" | "height">,
  layout: BlockLayout,
): Rect {
  const p = layout.padding;
  return {
    x: block.x - block.width / 2 - p.left,
    y: block.y - block.height / 2 - p.top,
    width: block.width + p.left + p.right,
    height: block.height + p.top + p.bottom,
  };
}

/**
 * Whether there is a title to draw at all.
 *
 * **An empty name means no title** — not an empty string drawn in a space that
 * was still reserved for it. The renderer branches on this before it measures
 * anything, so a nameless block costs nothing.
 */
export function hasTitle(name: string, layout: BlockLayout): boolean {
  return layout.title.visible && name.trim().length > 0;
}

export interface TitleAnchor {
  x: number;
  y: number;
  align: CanvasTextAlign;
  baseline: CanvasTextBaseline;
}

/**
 * Where the title's text origin sits, in world space.
 *
 * `gap` is in world units; the caller divides its screen-space gap by the zoom,
 * so the title keeps a constant distance from the block on screen however far
 * out the camera is.
 */
export function titleAnchor(box: Rect, position: TitlePosition, gap = TITLE_GAP): TitleAnchor {
  const [vertical, horizontal] = position.split("-") as [
    "top" | "middle" | "bottom",
    "left" | "center" | "right",
  ];

  const x =
    horizontal === "left"
      ? box.x + gap
      : horizontal === "right"
        ? box.x + box.width - gap
        : box.x + box.width / 2;
  const align: CanvasTextAlign =
    horizontal === "left" ? "left" : horizontal === "right" ? "right" : "center";

  // Top and bottom sit outside the block; middle sits inside it.
  const y =
    vertical === "top"
      ? box.y - gap
      : vertical === "bottom"
        ? box.y + box.height + gap
        : box.y + box.height / 2;
  const baseline: CanvasTextBaseline =
    vertical === "top" ? "bottom" : vertical === "bottom" ? "top" : "middle";

  return { x, y, align, baseline };
}

/** Rough width of a run of text, without a canvas to measure it with. */
const textWidth = (text: string, fontSize: number): number => text.length * fontSize * 0.55;

/**
 * The title's approximate box in world space, for hit testing.
 *
 * Approximate on purpose: measuring exactly needs a 2D context, and this has to
 * stay pure so it can be tested in Node and reused by the preview. The box is
 * generous rather than tight — a double-click that lands slightly wide of the
 * text should still open the editor.
 */
export function titleBox(
  box: Rect,
  name: string,
  position: TitlePosition,
  fontSize = DEFAULT_TITLE_FONT_SIZE,
  gap = TITLE_GAP,
): Rect {
  const anchor = titleAnchor(box, position, gap);
  const w = Math.max(textWidth(name, fontSize), fontSize);
  const h = fontSize * 1.4;
  const x =
    anchor.align === "left" ? anchor.x : anchor.align === "right" ? anchor.x - w : anchor.x - w / 2;
  const y =
    anchor.baseline === "bottom"
      ? anchor.y - h
      : anchor.baseline === "top"
        ? anchor.y
        : anchor.y - h / 2;
  return { x, y, width: w, height: h };
}

/**
 * Does this world point open the block's title editor?
 *
 * A block with a title is edited by double-clicking the title. A block *without*
 * one has nothing to aim at, so anywhere on the block will do — otherwise a
 * blank block could never be given a name from the canvas at all.
 */
export function hitTitle(
  block: Pick<Block, "name" | "x" | "y" | "width" | "height">,
  layout: BlockLayout,
  point: Point,
  fontSize = layout.title.fontSize,
  gap = TITLE_GAP,
): boolean {
  const box = frameBox(block, layout);
  const target = hasTitle(block.name, layout)
    ? titleBox(box, block.name, layout.title.position, fontSize, gap + layout.title.offset)
    : box;
  return (
    point.x >= target.x &&
    point.x <= target.x + target.width &&
    point.y >= target.y &&
    point.y <= target.y + target.height
  );
}
