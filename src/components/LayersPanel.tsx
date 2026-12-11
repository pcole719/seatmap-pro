import { useRef, useState } from "react";
import { Eye, EyeOff, GripVertical, Lock, Unlock } from "lucide-react";
import {
  downloadBlob,
  downloadCsv,
  downloadSvg,
  useBundle,
  useEditorStore,
} from "../hooks/useEditor";
import { capacityCsv, capacityOf } from "../editor/models/capacity";
import { FloorplanUpload } from "./SvgUpload";
import { toCsv, toPng, toSvg } from "../persistence/exporters";
import { Button } from "./ui/button";
import { SectionTitle } from "./ui/label";
import { cn } from "../lib/utils";
import { StructurePanel } from "./StructurePanel";

export function LayersPanel(): JSX.Element {
  const bundle = useBundle();
  useEditorStore((s) => s.rev);
  const selection = useEditorStore((s) => s.selection);
  // Counted once per structural change in the store, not per render.
  const stats = useEditorStore((s) => s.stats);
  const api = () => bundle.store.getState();
  const doc = api().doc;
  // Recomputed with the panel, which only re-renders on `rev` — not per frame.
  const capacity = capacityOf(doc);

  const draggingRef = useRef<string[]>([]);
  const [dragOver, setDragOver] = useState<{ id: string; before: boolean } | null>(null);
  // PNG rasterising can fail (a huge map, a blocked canvas); say so rather than
  // handing the user nothing and no reason.
  const [exportError, setExportError] = useState<string | null>(null);

  const clickBlock = (e: React.MouseEvent, id: string): void => {
    const additive = e.shiftKey || e.metaKey || e.ctrlKey;
    api().select([id], additive ? "toggle" : "replace");
  };

  const onDragStart = (e: React.DragEvent, id: string): void => {
    const sel = api().selection;
    const selectedBlockIds = doc.blocks.filter((b) => sel.has(b.id)).map((b) => b.id);
    const ids = sel.has(id) && selectedBlockIds.length > 1 ? selectedBlockIds : [id];
    if (ids.length === 1 && !sel.has(id)) api().select([id], "replace");
    draggingRef.current = ids;
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", id);
  };
  const onDragOver = (e: React.DragEvent, id: string): void => {
    if (draggingRef.current.includes(id)) return;
    e.preventDefault();
    const r = e.currentTarget.getBoundingClientRect();
    setDragOver({ id, before: e.clientY - r.top < r.height / 2 });
  };
  const onDrop = (e: React.DragEvent, id: string): void => {
    e.preventDefault();
    const dragging = draggingRef.current;
    const before = dragOver && dragOver.id === id ? dragOver.before : true;
    if (dragging.length) api().reorderBlocks(dragging, id, before);
    setDragOver(null);
    draggingRef.current = [];
  };
  const onDragEnd = (): void => {
    setDragOver(null);
    draggingRef.current = [];
  };

  return (
    <aside className="flex w-[264px] flex-col border-r border-border bg-surface">
      <div className="border-b border-border px-3.5 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
        Layers
      </div>
      <div className="panel-scroll flex-1 overflow-y-auto px-3.5 py-3">
        <StructurePanel />

        <SectionTitle>Blocks ({doc.blocks.length})</SectionTitle>
        {doc.blocks.length === 0 && (
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            No blocks yet. Select seats then “Create block”, or use the block tool.
          </p>
        )}
        {doc.blocks.length > 1 && (
          <p className="mb-1.5 text-[11px] text-muted-foreground">
            Drag to reorder · shift-click to multi-select. Top = back.
          </p>
        )}
        <ul>
          {doc.blocks.map((b) => (
            <li
              key={b.id}
              className={cn(
                "layer-row group flex items-center gap-0.5 rounded-md py-0.5 pr-0.5",
                selection.has(b.id) && "bg-surface-2",
                dragOver &&
                  dragOver.id === b.id &&
                  (dragOver.before ? "drop-before" : "drop-after"),
              )}
              draggable
              onDragStart={(e) => onDragStart(e, b.id)}
              onDragOver={(e) => onDragOver(e, b.id)}
              onDrop={(e) => onDrop(e, b.id)}
              onDragEnd={onDragEnd}
            >
              <GripVertical className="h-3.5 w-3.5 shrink-0 cursor-grab text-muted-foreground/60" />
              <button
                className={cn(
                  "min-w-0 flex-1 truncate rounded px-1 py-1 text-left text-xs hover:text-foreground",
                  selection.has(b.id) ? "text-primary" : "text-foreground",
                )}
                onClick={(e) => clickBlock(e, b.id)}
                title={b.name}
              >
                {b.name} <span className="text-muted-foreground">· {b.nodeIds.length}</span>
              </button>
              <Button
                variant="ghost"
                size="icon-sm"
                className="opacity-40 group-hover:opacity-100"
                title={b.visible ? "Hide" : "Show"}
                onClick={() => api().patchBlock(b.id, { visible: !b.visible })}
              >
                {b.visible ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                className="opacity-40 group-hover:opacity-100"
                title={b.locked ? "Unlock" : "Lock"}
                onClick={() => api().patchBlock(b.id, { locked: !b.locked })}
              >
                {b.locked ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
              </Button>
            </li>
          ))}
        </ul>

        <SectionTitle>Content</SectionTitle>
        <div className="space-y-1 text-xs text-muted-foreground">
          <div className="flex justify-between">
            <span>Seats</span>
            <span className="font-mono text-foreground">{stats.seats}</span>
          </div>
          <div className="flex justify-between">
            <span>Nodes total</span>
            <span className="font-mono text-foreground">{stats.nodes}</span>
          </div>
          <div className="flex justify-between">
            <span>Selected</span>
            <span className="font-mono text-foreground">{selection.size}</span>
          </div>
        </div>

        <SectionTitle>Venue</SectionTitle>
        <div className="mb-1.5 flex flex-wrap gap-1.5">
          {(
            ["stage", "aisle", "stairs", "entrance", "exit", "bar", "restroom", "barrier"] as const
          ).map((kind) => (
            <Button key={kind} size="sm" onClick={() => api().addFurniture(kind, 0, 0)}>
              {kind}
            </Button>
          ))}
        </div>
        <Button className="w-full" size="sm" onClick={() => api().addZone(0, 260, 250, "Standing")}>
          + Standing area (250)
        </Button>
        <FloorplanUpload onImage={(src, w, h) => api().addUnderlay(src, w, h)} />

        <SectionTitle>Capacity</SectionTitle>
        <div className="space-y-1 text-xs text-muted-foreground">
          <div className="flex justify-between">
            <span>Total capacity</span>
            <span className="font-mono text-foreground">{capacity.totalCapacity}</span>
          </div>
          {capacity.standing > 0 && (
            <div className="flex justify-between">
              <span>Standing</span>
              <span className="font-mono text-foreground">{capacity.standing}</span>
            </div>
          )}
          <div className="flex justify-between">
            <span>Sellable</span>
            <span className="font-mono text-foreground">{capacity.sellable}</span>
          </div>
          <div className="flex justify-between">
            <span>Accessible</span>
            <span className="font-mono text-foreground">{capacity.accessible}</span>
          </div>
          {capacity.held > 0 && (
            <div className="flex justify-between">
              <span>Held</span>
              <span className="font-mono text-foreground">{capacity.held}</span>
            </div>
          )}
          {capacity.obstructed > 0 && (
            <div className="flex justify-between">
              <span>Obstructed view</span>
              <span className="font-mono text-foreground">{capacity.obstructed}</span>
            </div>
          )}
        </div>
        {capacity.byCategory.length > 1 && (
          <div className="mt-2 space-y-1 text-xs">
            {capacity.byCategory.map((t) => (
              <div key={t.category?.id ?? "none"} className="flex items-center gap-2">
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-sm border border-border"
                  style={{ background: t.category?.color ?? "transparent" }}
                />
                <span className="min-w-0 flex-1 truncate text-muted-foreground">
                  {t.category?.name ?? "Uncategorised"}
                </span>
                <span className="font-mono text-foreground">{t.seats}</span>
              </div>
            ))}
          </div>
        )}
        <Button
          className="mt-2 w-full"
          size="sm"
          onClick={() =>
            downloadCsv(capacityCsv(api().doc), `${api().doc.name || "venue"}-capacity.csv`)
          }
        >
          Export capacity CSV
        </Button>

        <SectionTitle>Export</SectionTitle>
        <div className="grid grid-cols-2 gap-1.5">
          <Button
            size="sm"
            onClick={() => downloadSvg(toSvg(api().doc), `${api().doc.name || "venue"}.svg`)}
          >
            SVG
          </Button>
          <Button
            size="sm"
            onClick={() => {
              void toPng(toSvg(api().doc))
                .then((blob) => downloadBlob(blob, `${api().doc.name || "venue"}.png`))
                .catch(() => setExportError("Could not render a PNG"));
            }}
          >
            PNG
          </Button>
          <Button
            className="col-span-2"
            size="sm"
            onClick={() => downloadCsv(toCsv(api().doc), `${api().doc.name || "venue"}-seats.csv`)}
          >
            Seat manifest (CSV)
          </Button>
        </div>
        {exportError && <div className="mt-1.5 text-[11px] text-destructive">{exportError}</div>}

        <SectionTitle>Generate</SectionTitle>
        <div className="space-y-1.5">
          <Button
            className="w-full"
            size="sm"
            onClick={() => api().generateGrid(12, 20, 24, 0, 0, "Section")}
          >
            + Grid section (240)
          </Button>
          <Button
            className="w-full"
            size="sm"
            onClick={() => api().generateGrid(80, 130, 20, 0, 0, "Stress test")}
          >
            + Stress test (10,400)
          </Button>
          <Button
            className="w-full"
            size="sm"
            onClick={() =>
              api().generateRows({
                rows: 8,
                seatsPerRow: 16,
                x: 0,
                y: 0,
                seatSpacing: 26,
                rowSpacing: 30,
                sagitta: 90,
                stagger: true,
                faceCentre: true,
                name: "Curved bank",
              })
            }
          >
            + Curved bank (128)
          </Button>
        </div>
      </div>
    </aside>
  );
}
