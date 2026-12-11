import { Layers, Plus, Trash2 } from "lucide-react";
import { useBundle, useEditorStore } from "../hooks/useEditor";
import { sortedFloors } from "../editor/models/venue";
import { Button } from "./ui/button";
import { FloorSwitcher } from "./FloorSwitcher";

/**
 * The venue above the block.
 *
 * Floors hold sections, sections hold blocks, and blocks go on holding their
 * own seats exactly as before — nothing here touches geometry or membership of
 * nodes. What it buys is the ability to say "the balcony" or "the west stand"
 * once, and have a price, a house style or a filter follow from it.
 *
 * Deleting is deliberately gentle: removing a section leaves its blocks on the
 * map, and removing a floor leaves its sections. A block is real seating; a
 * section is a label over it.
 */
export function StructurePanel(): JSX.Element {
  const bundle = useBundle();
  const api = () => bundle.store.getState();
  const doc = useEditorStore((s) => s.doc);
  const rev = useEditorStore((s) => s.rev);
  const activeFloorId = useEditorStore((s) => s.activeFloorId);
  void rev; // re-render on any document change; the doc object is mutated in place

  const floors = sortedFloors(doc);
  const sections = doc.sections ?? [];
  const blockName = (id: string): string =>
    doc.blocks.find((b) => b.id === id)?.name || "Untitled block";

  const unplaced = doc.blocks.filter((b) => !sections.some((s) => s.blockIds.includes(b.id)));

  return (
    <>
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
          Structure
        </span>
        <div className="flex gap-1">
          <Button
            size="xs"
            variant="outline"
            onClick={() => api().addFloor(`Floor ${floors.length + 1}`, floors.length)}
          >
            <Plus size={11} /> Floor
          </Button>
          <Button
            size="xs"
            variant="outline"
            onClick={() =>
              api().addSection(`Section ${sections.length + 1}`, activeFloorId ?? undefined)
            }
          >
            <Plus size={11} /> Section
          </Button>
        </div>
      </div>

      {floors.length > 0 && (
        <FloorSwitcher
          floors={floors}
          activeFloorId={activeFloorId}
          onSelect={(id) => api().setActiveFloor(id)}
          className="mb-2 flex-wrap"
        />
      )}

      {floors.length === 0 && sections.length === 0 && (
        <p className="text-[11px] leading-relaxed text-muted-foreground">
          A venue with one hall needs none of this. Add a floor when the balcony and the stalls need
          telling apart, or a section to price a group of blocks together.
        </p>
      )}

      {floors.map((floor) => (
        <div key={floor.id} className="mb-2 rounded-md border border-border bg-background p-1.5">
          <div className="flex items-center gap-1">
            <Layers size={12} className="shrink-0 text-muted-foreground" />
            <input
              value={floor.name}
              aria-label="Floor name"
              onChange={(e) => api().renameFloor(floor.id, e.target.value)}
              className="min-w-0 flex-1 bg-transparent text-xs text-foreground outline-none"
            />
            <span className="font-mono text-[10px] text-muted-foreground">L{floor.level}</span>
            <button
              type="button"
              aria-label={`Delete floor ${floor.name}`}
              title="Delete floor — its sections stay, unplaced"
              onClick={() => api().deleteFloor(floor.id)}
              className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-destructive"
            >
              <Trash2 size={11} />
            </button>
          </div>
          <SectionList
            sections={sections.filter((s) => s.floorId === floor.id)}
            blockName={blockName}
          />
        </div>
      ))}

      <SectionList sections={sections.filter((s) => !s.floorId)} blockName={blockName} unplaced />

      {unplaced.length > 0 && sections.length > 0 && (
        <p className="mt-1.5 text-[11px] text-muted-foreground">
          {unplaced.length} block{unplaced.length === 1 ? "" : "s"} in no section. Select one and
          use its properties panel to assign it.
        </p>
      )}
    </>
  );
}

function SectionList({
  sections,
  blockName,
  unplaced,
}: {
  sections: { id: string; name: string; blockIds: string[] }[];
  blockName: (id: string) => string;
  unplaced?: boolean;
}): JSX.Element | null {
  const bundle = useBundle();
  const api = () => bundle.store.getState();
  if (!sections.length) return null;

  return (
    <ul className={unplaced ? "space-y-1" : "mt-1 space-y-1 pl-4"}>
      {sections.map((s) => (
        <li key={s.id} className="rounded border border-border/60 px-1.5 py-1">
          <div className="flex items-center gap-1">
            <input
              value={s.name}
              aria-label="Section name"
              onChange={(e) => api().renameSection(s.id, e.target.value)}
              className="min-w-0 flex-1 bg-transparent text-xs text-foreground outline-none"
            />
            <span className="font-mono text-[10px] text-muted-foreground">{s.blockIds.length}</span>
            <button
              type="button"
              aria-label={`Delete section ${s.name}`}
              title="Delete section — its blocks stay on the map"
              onClick={() => api().deleteSection(s.id)}
              className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-destructive"
            >
              <Trash2 size={11} />
            </button>
          </div>
          {s.blockIds.length > 0 && (
            <p className="truncate pt-0.5 text-[10px] text-muted-foreground">
              {s.blockIds.map(blockName).join(" · ")}
            </p>
          )}
        </li>
      ))}
    </ul>
  );
}
