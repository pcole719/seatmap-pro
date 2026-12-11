import { useState } from "react";
import type {
  Block,
  FurnitureNode,
  ImageNode,
  ZoneNode,
  BlockAlignOp,
  NodeAlignmentName,
  SeatNode,
  SeatShape,
  SeatStatus,
} from "../editor/models";
import { isFurniture, isImage, isSeat, isZone } from "../editor/models";
import { BANK_SHAPES, type BankShape } from "../editor/blocks/transform";
import type { SeatTheme } from "../editor/engine/blockTheme";
import {
  TITLE_POSITIONS,
  resolveBlockLayout,
  type BlockLayout,
  type BlockLayoutOverride,
  type ColumnLabelSide,
  type RowLabelSide,
  type TitlePosition,
} from "../editor/blocks/layout";
import { useBundle, useEditorStore } from "../hooks/useEditor";
import { SvgUpload } from "./SvgUpload";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Field, SectionTitle } from "./ui/label";
import { Select } from "./ui/select";

const SHAPES: SeatShape[] = ["circle", "square", "rounded", "rectangle", "custom"];
const STATUS: SeatStatus[] = ["available", "locked", "sold", "disabled"];
const LAYOUTS: NodeAlignmentName[] = ["grid", "roundedRectangle", "circle"];
// "polygon" is in the model and survives a round trip, but the renderer draws
// it as a plain rectangle and there is no vertex editor yet (roadmap T4.x).
// Offering it would promise something the app does not do.
const BLOCK_SHAPES: Block["shape"][] = ["rectangle", "roundedRectangle", "circle"];
const ALIGN: { op: BlockAlignOp; label: string }[] = [
  { op: "left", label: "⤒L" },
  { op: "centerH", label: "↔" },
  { op: "right", label: "R⤓" },
  { op: "top", label: "⤒T" },
  { op: "centerV", label: "↕" },
  { op: "bottom", label: "B⤓" },
  { op: "distributeH", label: "≡H" },
  { op: "distributeV", label: "≡V" },
];
const NODE_ALIGN: { op: BlockAlignOp; label: string; title: string }[] = [
  { op: "left", label: "⤒L", title: "Align left" },
  { op: "centerH", label: "↔", title: "Center horizontally" },
  { op: "right", label: "R⤓", title: "Align right" },
  { op: "top", label: "⤒T", title: "Align top" },
  { op: "centerV", label: "↕", title: "Center vertically" },
  { op: "bottom", label: "B⤓", title: "Align bottom" },
];

const opts = (vals: readonly string[]) => vals.map((v) => ({ value: v }));

function TextField({
  label,
  value,
  onCommit,
}: {
  label: string;
  value: string;
  onCommit: (v: string) => void;
}): JSX.Element {
  const [v, setV] = useState(value);
  const [base, setBase] = useState(value);
  if (base !== value) {
    setBase(value);
    setV(value);
  }
  return (
    <Field label={label}>
      <Input
        value={v}
        onChange={(e) => setV(e.target.value)}
        onBlur={() => v !== value && onCommit(v)}
        onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
      />
    </Field>
  );
}

function NumberField({
  label,
  value,
  onCommit,
}: {
  label: string;
  value: number;
  onCommit: (v: number) => void;
}): JSX.Element {
  const rounded = String(Math.round(value * 100) / 100);
  const [v, setV] = useState(rounded);
  const [base, setBase] = useState(rounded);
  if (base !== rounded) {
    setBase(rounded);
    setV(rounded);
  }
  return (
    <Field label={label}>
      <Input
        type="number"
        value={v}
        onChange={(e) => setV(e.target.value)}
        onBlur={() => {
          const n = parseFloat(v);
          if (!Number.isNaN(n) && n !== value) onCommit(n);
        }}
        onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
      />
    </Field>
  );
}

/** A labelled checkbox. Held, killed and obstructed all read better as words
 *  than as icons, and they change what the capacity report counts. */
function SeatFlag({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}): JSX.Element {
  return (
    <label className="flex items-center gap-2 text-xs">
      <input
        type="checkbox"
        className="h-3.5 w-3.5 accent-[--primary]"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      {label}
    </label>
  );
}

function ZoneEditor({ zone }: { zone: ZoneNode }): JSX.Element {
  const bundle = useBundle();
  const api = () => bundle.store.getState();
  return (
    <>
      <SectionTitle>Standing area</SectionTitle>
      <p className="mb-2 text-[11px] leading-relaxed text-muted-foreground">
        Sold by headcount, not by seat. The capacity here is added to the venue total.
      </p>
      <TextField
        label="Name"
        value={zone.name}
        onCommit={(v) => api().patchNode(zone.id, { name: v })}
      />
      <NumberField
        label="Capacity"
        value={zone.capacity}
        onCommit={(v) => api().patchNode(zone.id, { capacity: Math.max(0, Math.round(v)) })}
      />
      <div className="grid grid-cols-2 gap-2">
        <NumberField
          label="Width"
          value={zone.width}
          onCommit={(v) => api().patchNode(zone.id, { width: v })}
        />
        <NumberField
          label="Height"
          value={zone.height}
          onCommit={(v) => api().patchNode(zone.id, { height: v })}
        />
      </div>
    </>
  );
}

function FurnitureEditor({ node }: { node: FurnitureNode }): JSX.Element {
  const bundle = useBundle();
  const api = () => bundle.store.getState();
  return (
    <>
      <SectionTitle>{node.kind}</SectionTitle>
      <TextField
        label="Label"
        value={node.label}
        onCommit={(v) => api().patchNode(node.id, { label: v })}
      />
      <div className="grid grid-cols-2 gap-2">
        <NumberField
          label="Width"
          value={node.width}
          onCommit={(v) => api().patchNode(node.id, { width: v })}
        />
        <NumberField
          label="Height"
          value={node.height}
          onCommit={(v) => api().patchNode(node.id, { height: v })}
        />
      </div>
      <NumberField
        label="Rotation°"
        value={(node.rotation * 180) / Math.PI}
        onCommit={(v) => api().patchNode(node.id, { rotation: (v * Math.PI) / 180 })}
      />
    </>
  );
}

/** A placed floorplan: how strongly it shows, and what its scale means. */
function UnderlayEditor({ node }: { node: ImageNode }): JSX.Element {
  const bundle = useBundle();
  const api = () => bundle.store.getState();
  return (
    <>
      <SectionTitle>Floorplan</SectionTitle>
      <NumberField
        label="Opacity (0–1)"
        value={node.opacity ?? 1}
        onCommit={(v) => api().setUnderlayOpacity(node.id, v)}
      />
      <div className="grid grid-cols-2 gap-2">
        <NumberField
          label="Width"
          value={node.width}
          onCommit={(v) => api().patchNode(node.id, { width: v })}
        />
        <NumberField
          label="Height"
          value={node.height}
          onCommit={(v) => api().patchNode(node.id, { height: v })}
        />
      </div>
      <SectionTitle>Calibrate</SectionTitle>
      <p className="mb-2 text-[11px] leading-relaxed text-muted-foreground">
        Measure a span you know the real length of, then enter both. Everything drawn over an
        uncalibrated plan is at whatever size the file happened to be.
      </p>
      <Calibrator onApply={(measured, real) => api().calibrateUnderlay(node.id, measured, real)} />
    </>
  );
}

function Calibrator({
  onApply,
}: {
  onApply: (measured: number, real: number) => void;
}): JSX.Element {
  const [measured, setMeasured] = useState("100");
  const [real, setReal] = useState("100");
  return (
    <>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Measured">
          <Input value={measured} onChange={(e) => setMeasured(e.target.value)} />
        </Field>
        <Field label="Should be">
          <Input value={real} onChange={(e) => setReal(e.target.value)} />
        </Field>
      </div>
      <Button
        className="w-full"
        size="sm"
        onClick={() => onApply(parseFloat(measured), parseFloat(real))}
      >
        Rescale plan
      </Button>
    </>
  );
}

function SeatEditor({ seat }: { seat: SeatNode }): JSX.Element {
  const bundle = useBundle();
  const api = () => bundle.store.getState();
  return (
    <>
      <SectionTitle>Seat</SectionTitle>
      <div className="mb-2 truncate font-mono text-[11px] text-muted-foreground">{seat.id}</div>
      <TextField
        label="Label"
        value={seat.label}
        onCommit={(v) => api().patchSeat(seat.id, { label: v })}
      />
      <div className="grid grid-cols-2 gap-2">
        <TextField
          label="Row"
          value={seat.row}
          onCommit={(v) => api().patchSeat(seat.id, { row: v })}
        />
        <TextField
          label="Column"
          value={seat.column}
          onCommit={(v) => api().patchSeat(seat.id, { column: v })}
        />
      </div>
      <SectionTitle>Row / column</SectionTitle>
      <div className="grid grid-cols-2 gap-2">
        <TextField
          label="Rename entire row"
          value={seat.row}
          onCommit={(v) => api().renameRow(seat.rowId, v)}
        />
        <TextField
          label="Rename entire column"
          value={seat.column}
          onCommit={(v) => api().renameColumn(seat.columnId, v)}
        />
      </div>
      <div className="flex gap-1.5">
        <Button size="sm" onClick={() => api().selectRow(seat.rowId)}>
          Select row
        </Button>
        <Button size="sm" onClick={() => api().selectColumn(seat.columnId)}>
          Select column
        </Button>
      </div>
      <SectionTitle>Placement</SectionTitle>
      <div className="grid grid-cols-2 gap-2">
        <NumberField
          label="X"
          value={seat.x}
          onCommit={(v) => api().patchSeat(seat.id, { x: v })}
        />
        <NumberField
          label="Y"
          value={seat.y}
          onCommit={(v) => api().patchSeat(seat.id, { y: v })}
        />
      </div>
      <NumberField
        label="Rotation°"
        value={(seat.rotation * 180) / Math.PI}
        onCommit={(v) => api().patchSeat(seat.id, { rotation: (v * Math.PI) / 180 })}
      />
      <Field label="Shape">
        <Select
          ariaLabel="Seat shape"
          value={seat.shape}
          options={opts(SHAPES)}
          onValueChange={(v) => api().patchSeat(seat.id, { shape: v as SeatShape })}
        />
      </Field>
      <Field label="Status">
        <Select
          ariaLabel="Seat status"
          value={seat.status}
          options={opts(STATUS)}
          onValueChange={(v) => api().patchSeat(seat.id, { status: v as SeatStatus })}
        />
      </Field>
      <TextField
        label="Category"
        value={seat.metadata.category ?? ""}
        onCommit={(v) =>
          api().patchSeat(seat.id, { metadata: { ...seat.metadata, category: v || undefined } })
        }
      />
      <label className="my-1.5 flex items-center gap-2 text-xs">
        <input
          type="checkbox"
          className="h-3.5 w-3.5 accent-[--primary]"
          checked={seat.metadata.accessible}
          onChange={(e) =>
            api().patchSeat(seat.id, {
              metadata: { ...seat.metadata, accessible: e.target.checked },
            })
          }
        />
        Accessible
      </label>
      <SectionTitle>Attributes</SectionTitle>
      <div className="space-y-0.5">
        <SeatFlag
          label="Obstructed view"
          checked={seat.metadata.obstructed === true}
          onChange={(v) =>
            api().patchSeat(seat.id, { metadata: { ...seat.metadata, obstructed: v || undefined } })
          }
        />
        <SeatFlag
          label="Held back"
          checked={seat.metadata.held === true}
          onChange={(v) =>
            api().patchSeat(seat.id, { metadata: { ...seat.metadata, held: v || undefined } })
          }
        />
        <SeatFlag
          label="Killed (never sellable)"
          checked={seat.metadata.killed === true}
          onChange={(v) =>
            api().patchSeat(seat.id, { metadata: { ...seat.metadata, killed: v || undefined } })
          }
        />
      </div>

      <SvgUpload onSvg={(svg) => api().setSeatSvgForSelection(svg)} />
    </>
  );
}

/** Which section claims this block. Assigning detaches it from whichever
 *  section had it, the same single-parent rule blocks apply to their nodes. */
function BlockSectionField({ block }: { block: Block }): JSX.Element | null {
  const bundle = useBundle();
  const api = () => bundle.store.getState();
  const sections = api().doc.sections ?? [];
  if (!sections.length) return null;
  const current = sections.find((s) => s.blockIds.includes(block.id));
  return (
    <Field label="Section">
      <Select
        ariaLabel="Section"
        value={current?.id ?? ""}
        options={[
          { value: "", label: "None" },
          ...sections.map((s) => ({ value: s.id, label: s.name })),
        ]}
        onValueChange={(v) => api().assignBlockToSection(block.id, v || null)}
      />
    </Field>
  );
}

/**
 * The tier this whole block is priced at.
 *
 * One field rather than a bulk write across four thousand seats — which is the
 * entire point of pricing at the block level.
 */
function BlockPriceField({ block }: { block: Block }): JSX.Element | null {
  const bundle = useBundle();
  const api = () => bundle.store.getState();
  const categories = api().doc.categories ?? [];
  if (!categories.length) return null;
  return (
    <>
      <SectionTitle>Price</SectionTitle>
      <Field label="Tier">
        <Select
          ariaLabel="Block price tier"
          value={block.priceId ?? ""}
          options={[
            { value: "", label: "Inherit" },
            ...categories.map((c) => ({
              value: c.id,
              label: c.price === undefined ? c.name : `${c.name} · ${c.price}`,
            })),
          ]}
          onValueChange={(v) => api().setBlockPrice(block.id, v || null)}
        />
      </Field>
    </>
  );
}

/**
 * How this block's seats are drawn.
 *
 * Distinct from the price category, which answers a different question: what a
 * seat costs is not what it looks like, and a venue that colours its restricted
 * stand differently is not repricing it.
 */
function BlockThemeFields({ block }: { block: Block }): JSX.Element {
  const bundle = useBundle();
  const api = () => bundle.store.getState();
  const theme = block.seatTheme ?? {};
  const patch = (over: SeatTheme): void =>
    api().patchBlock(block.id, { seatTheme: { ...theme, ...over } });

  return (
    <>
      <SectionTitle>Seat style</SectionTitle>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Fill">
          <Input
            type="color"
            aria-label="Seat fill"
            value={theme.fill ?? "#5b7089"}
            onChange={(e) => patch({ fill: e.target.value })}
          />
        </Field>
        <Field label="Border">
          <Input
            type="color"
            aria-label="Seat border"
            value={theme.border ?? "#5b7089"}
            onChange={(e) => patch({ border: e.target.value })}
          />
        </Field>
      </div>
      <NumberField
        label="Border width"
        value={theme.borderWidth ?? 0}
        onCommit={(v) => patch({ borderWidth: v })}
      />
      <Button
        size="sm"
        variant="outline"
        className="mt-1.5 w-full"
        onClick={() => api().patchBlock(block.id, { seatTheme: undefined })}
      >
        Clear style
      </Button>
      <p className="mt-1.5 mb-2 text-[11px] leading-relaxed text-muted-foreground">
        Sold, held and killed seats keep their status colour whatever the style says — a house style
        must not be able to hide what is not for sale.
      </p>
    </>
  );
}

/**
 * Reshaping a generated bank: its preset, its bow, its spacing, its mirrors.
 *
 * Only offered for a block that was generated. A bank of hand-placed seats has
 * no rows to reshape, and showing the controls anyway would promise something
 * the reconcile cannot deliver.
 */
function BlockShapeFields({ block }: { block: Block }): JSX.Element {
  const bundle = useBundle();
  const api = () => bundle.store.getState();
  const spec = block.generation;

  if (!spec) {
    return (
      <>
        <SectionTitle>Shape</SectionTitle>
        <p className="mb-2 text-[11px] leading-relaxed text-muted-foreground">
          These seats were placed by hand, so there are no rows to reshape. Generate a bank to get
          curvature, stretch and the shape presets.
        </p>
      </>
    );
  }

  return (
    <>
      <SectionTitle>Shape</SectionTitle>
      <Field label="Preset">
        <Select
          ariaLabel="Bank shape"
          value={spec.shape ?? (spec.sagitta === 0 ? "straight" : "arc")}
          options={opts(BANK_SHAPES)}
          onValueChange={(v) => api().setBlockRows(block.id, { shape: v as BankShape })}
        />
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <NumberField
          label="Curve"
          value={spec.sagitta}
          onCommit={(v) => api().setBlockRows(block.id, { sagitta: v })}
        />
        <NumberField
          label="Row gap"
          value={spec.rowSpacing}
          onCommit={(v) => api().setBlockRows(block.id, { rowSpacing: v })}
        />
      </div>
      <div className="mt-1.5 grid grid-cols-2 gap-1.5">
        <Button size="sm" onClick={() => api().flipBlock(block.id, "horizontal")}>
          Flip across
        </Button>
        <Button size="sm" onClick={() => api().flipBlock(block.id, "vertical")}>
          Flip front-back
        </Button>
      </div>
      <p className="mt-1.5 mb-2 text-[11px] leading-relaxed text-muted-foreground">
        Stretching changes the space between seats, not their size — the aisle, not the chair.
        Flipping reverses the numbering with the seats, so the map still reads correctly.
      </p>
    </>
  );
}

/**
 * Padding, outline and the block's own row/column labels.
 *
 * Every field is an override: a block stores only what it disagrees with, so
 * changing the document's default still moves the blocks that never did.
 */
function BlockLayoutFields({ block }: { block: Block }): JSX.Element {
  const bundle = useBundle();
  const api = () => bundle.store.getState();
  const layout = resolveBlockLayout(block, api().doc.blockLayout);
  const patch = (over: BlockLayoutOverride): void =>
    api().patchBlock(block.id, { layout: { ...block.layout, ...over } });

  return (
    <>
      <SectionTitle>Padding</SectionTitle>
      <p className="mb-2 text-[11px] leading-relaxed text-muted-foreground">
        Space between the block&rsquo;s frame and its seating. It moves the frame and the labels; it
        never moves a seat.
      </p>
      <div className="grid grid-cols-2 gap-2">
        {(["top", "right", "bottom", "left"] as const).map((side) => (
          <NumberField
            key={side}
            label={side[0].toUpperCase() + side.slice(1)}
            value={layout.padding[side]}
            onCommit={(v) => patch({ padding: { ...layout.padding, [side]: v } })}
          />
        ))}
      </div>

      <SectionTitle>Outline</SectionTitle>
      <label className="mb-1.5 flex items-center gap-2 text-xs">
        <input
          type="checkbox"
          className="h-3.5 w-3.5 accent-[--primary]"
          checked={layout.outline.visible}
          onChange={(e) => patch({ outline: { ...layout.outline, visible: e.target.checked } })}
        />
        Draw the outline
      </label>
      <label className="mb-1.5 flex items-center gap-2 text-xs">
        <input
          type="checkbox"
          className="h-3.5 w-3.5 accent-[--primary]"
          checked={layout.outline.dashed}
          onChange={(e) => patch({ outline: { ...layout.outline, dashed: e.target.checked } })}
        />
        Dashed
      </label>
      <NumberField
        label="Width"
        value={layout.outline.width}
        onCommit={(v) => patch({ outline: { ...layout.outline, width: v } })}
      />

      <SectionTitle>Row labels</SectionTitle>
      <label className="mb-1.5 flex items-center gap-2 text-xs">
        <input
          type="checkbox"
          className="h-3.5 w-3.5 accent-[--primary]"
          checked={layout.rowLabels.visible}
          onChange={(e) => patch({ rowLabels: { ...layout.rowLabels, visible: e.target.checked } })}
        />
        Show row labels
      </label>
      {layout.rowLabels.visible && (
        <>
          <Field label="Side">
            <Select
              ariaLabel="Row label side"
              value={layout.rowLabels.side}
              options={opts(["left", "right", "both"])}
              onValueChange={(v) =>
                patch({ rowLabels: { ...layout.rowLabels, side: v as RowLabelSide } })
              }
            />
          </Field>
          <Field label="Format">
            <Select
              ariaLabel="Row label format"
              value={layout.rowLabels.format.mode}
              options={opts(["alpha", "numeric"])}
              onValueChange={(v) =>
                patch({
                  rowLabels: {
                    ...layout.rowLabels,
                    format: { ...layout.rowLabels.format, mode: v as "alpha" | "numeric" },
                  },
                })
              }
            />
          </Field>
        </>
      )}

      <SectionTitle>Column labels</SectionTitle>
      <label className="mb-1.5 flex items-center gap-2 text-xs">
        <input
          type="checkbox"
          className="h-3.5 w-3.5 accent-[--primary]"
          checked={layout.columnLabels.visible}
          onChange={(e) =>
            patch({ columnLabels: { ...layout.columnLabels, visible: e.target.checked } })
          }
        />
        Show column labels
      </label>
      {layout.columnLabels.visible && (
        <Field label="Side">
          <Select
            ariaLabel="Column label side"
            value={layout.columnLabels.side}
            options={opts(["top", "bottom", "both"])}
            onValueChange={(v) =>
              patch({ columnLabels: { ...layout.columnLabels, side: v as ColumnLabelSide } })
            }
          />
        </Field>
      )}

      <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
        Aligning blocks is a one-off arrangement, not a rule that keeps holding: moving a block
        afterwards will not pull the others with it.
      </p>
    </>
  );
}

/** Where the block's title sits, and whether it shows at all. */
function BlockTitleFields({ block }: { block: Block }): JSX.Element {
  const bundle = useBundle();
  const api = () => bundle.store.getState();
  const layout = resolveBlockLayout(block, api().doc.blockLayout);
  const setTitle = (patch: Partial<BlockLayout["title"]>): void =>
    api().patchBlock(block.id, { layout: { ...layout, title: { ...layout.title, ...patch } } });

  return (
    <>
      <label className="mb-1.5 flex items-center gap-2 text-xs">
        <input
          type="checkbox"
          className="h-3.5 w-3.5 accent-[--primary]"
          checked={layout.title.visible}
          onChange={(e) => setTitle({ visible: e.target.checked })}
        />
        Show title
      </label>
      <Field label="Title position">
        <Select
          ariaLabel="Title position"
          value={layout.title.position}
          options={opts(TITLE_POSITIONS)}
          onValueChange={(v) => setTitle({ position: v as TitlePosition })}
        />
      </Field>
    </>
  );
}

function BlockEditor({ block }: { block: Block }): JSX.Element {
  const bundle = useBundle();
  const api = () => bundle.store.getState();
  return (
    <>
      <SectionTitle>Block</SectionTitle>
      <TextField label="Name" value={block.name} onCommit={(v) => api().renameBlock(block.id, v)} />
      <p className="mb-2 text-[11px] leading-relaxed text-muted-foreground">
        Leave the name blank for no title. Double-click a block on the canvas to rename it there.
      </p>
      <BlockTitleFields block={block} />
      <BlockSectionField block={block} />
      <BlockPriceField block={block} />
      <BlockThemeFields block={block} />
      <BlockShapeFields block={block} />
      <BlockLayoutFields block={block} />
      <Field label="Shape">
        <Select
          ariaLabel="Block shape"
          value={block.shape}
          options={opts(BLOCK_SHAPES)}
          onValueChange={(v) => api().setBlockShape(block.id, v as Block["shape"])}
        />
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <NumberField
          label="X"
          value={block.x}
          onCommit={(v) => api().patchBlock(block.id, { x: v })}
        />
        <NumberField
          label="Y"
          value={block.y}
          onCommit={(v) => api().patchBlock(block.id, { y: v })}
        />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <NumberField
          label="Width"
          value={block.width}
          onCommit={(v) => api().patchBlock(block.id, { width: v })}
        />
        <NumberField
          label="Height"
          value={block.height}
          onCommit={(v) => api().patchBlock(block.id, { height: v })}
        />
      </div>
      <NumberField
        label="Rotation°"
        value={(block.rotation * 180) / Math.PI}
        onCommit={(v) => api().patchBlock(block.id, { rotation: (v * Math.PI) / 180 })}
      />
      <TextField
        label="Fill"
        value={block.style.fill}
        onCommit={(v) => api().patchBlock(block.id, { style: { ...block.style, fill: v } })}
      />
      <TextField
        label="Border"
        value={block.style.border}
        onCommit={(v) => api().patchBlock(block.id, { style: { ...block.style, border: v } })}
      />

      <SectionTitle>Node layout</SectionTitle>
      <div className="flex flex-wrap gap-1.5">
        {LAYOUTS.map((l) => (
          <Button key={l} size="sm" onClick={() => api().applyLayout(l)}>
            {l}
          </Button>
        ))}
      </div>

      <SectionTitle>Labels</SectionTitle>
      <Button className="w-full" size="sm" onClick={() => api().generateLabelsForBlock(block.id)}>
        Generate row / column labels
      </Button>
      <p className="mt-1.5 text-[11px] leading-relaxed text-muted-foreground">
        Reads each seat’s row/column names, places one label per row and column, and attaches them
        to this block so they move together.
      </p>
    </>
  );
}

export function PropertiesPanel(): JSX.Element {
  const bundle = useBundle();
  useEditorStore((s) => s.rev);
  // Derived in the store, so this panel no longer scans the document on every
  // render — it used to be O(nodes) per render at 10k.
  const sel = useEditorStore((s) => s.selectionSummary);
  const api = () => bundle.store.getState();

  const single = sel.singleNode;
  const singleBlock = sel.singleBlock;

  return (
    <aside className="flex w-[264px] flex-col border-l border-border bg-surface">
      <div className="border-b border-border px-3.5 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
        Properties
      </div>
      <div className="panel-scroll flex-1 overflow-y-auto px-3.5 py-3">
        {sel.total === 0 && (
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            Nothing selected. Click an object, or drag a marquee.
          </p>
        )}

        {single && isSeat(single) && <SeatEditor seat={single} />}
        {single && isZone(single) && <ZoneEditor zone={single} />}
        {single && isFurniture(single) && <FurnitureEditor node={single} />}
        {single && isImage(single) && <UnderlayEditor node={single} />}
        {singleBlock && <BlockEditor block={singleBlock} />}

        {sel.total > 1 && (
          <>
            <SectionTitle>
              {sel.nodes} nodes · {sel.blocks} blocks
            </SectionTitle>
            {sel.nodes >= 2 && (
              <>
                <SectionTitle>Arrange nodes</SectionTitle>
                <div className="grid grid-cols-3 gap-1">
                  {NODE_ALIGN.map((a) => (
                    <Button
                      key={a.op}
                      size="sm"
                      title={a.title}
                      onClick={() => api().alignSeats(a.op)}
                    >
                      {a.label}
                    </Button>
                  ))}
                </div>
                <div className="mt-1.5 flex gap-1.5">
                  <Button
                    size="sm"
                    disabled={sel.nodes < 3}
                    onClick={() => api().distributeSeats("h")}
                  >
                    Distribute H
                  </Button>
                  <Button
                    size="sm"
                    disabled={sel.nodes < 3}
                    onClick={() => api().distributeSeats("v")}
                  >
                    Distribute V
                  </Button>
                </div>
              </>
            )}
            {sel.seats > 0 && (
              <>
                <SectionTitle>Bulk seat edits</SectionTitle>
                <div className="flex flex-wrap gap-1.5">
                  {SHAPES.filter((s) => s !== "custom").map((s) => (
                    <Button key={s} size="sm" onClick={() => api().setSeatShapeForSelection(s)}>
                      {s}
                    </Button>
                  ))}
                </div>
                <Field label="Status" className="mt-2">
                  <Select
                    ariaLabel="Bulk status"
                    value=""
                    placeholder="set status…"
                    options={opts(STATUS)}
                    onValueChange={(v) => api().setSeatStatusForSelection(v as SeatStatus)}
                  />
                </Field>
                <Button
                  className="w-full"
                  size="sm"
                  onClick={() => api().createBlockFromSelection()}
                >
                  Create block from selection
                </Button>
              </>
            )}
            {sel.blocks > 1 && (
              <>
                <SectionTitle>Align blocks</SectionTitle>
                <div className="grid grid-cols-3 gap-1">
                  {ALIGN.map((a) => (
                    <Button
                      key={a.op}
                      size="sm"
                      title={a.op}
                      onClick={() => api().alignBlocks(a.op)}
                    >
                      {a.label}
                    </Button>
                  ))}
                </div>
              </>
            )}
          </>
        )}

        {sel.seats === 1 && sel.blocks === 0 && (
          <Button
            className="mt-3 w-full"
            size="sm"
            onClick={() => api().createBlockFromSelection()}
          >
            Create block from selection
          </Button>
        )}
      </div>
    </aside>
  );
}
