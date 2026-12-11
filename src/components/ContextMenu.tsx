import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { useBundle, useEditorStore } from "../hooks/useEditor";
import { cn } from "../lib/utils";

interface Pos {
  x: number;
  y: number;
}

interface Item {
  label: string;
  hint?: string;
  danger?: boolean;
  run: () => void;
}

const MENU_W = 210;

export function ContextMenu(): JSX.Element {
  const bundle = useBundle();
  useEditorStore((s) => s.rev);
  const sel = useEditorStore((s) => s.selectionSummary);
  const clipboard = useEditorStore((s) => s.clipboard);
  const [pos, setPos] = useState<Pos | null>(null);
  const api = () => bundle.store.getState();

  useEffect(() => {
    return bundle.events.on("contextmenu", (at) => setPos({ x: at.x, y: at.y }));
  }, [bundle]);

  useEffect(() => {
    if (!pos) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape") setPos(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pos]);

  const singleBlock = sel.singleBlock;
  const hasSelection = sel.total > 0;

  const wrap = (fn: () => void) => () => {
    fn();
    setPos(null);
  };

  const groups: Item[][] = [];
  if (sel.nodes >= 1) {
    groups.push([
      { label: "Create block from selection", run: wrap(() => api().createBlockFromSelection()) },
    ]);
  }
  if (singleBlock) {
    groups.push([
      {
        label: "Generate row / column labels",
        run: wrap(() => api().generateLabelsForBlock(singleBlock.id)),
      },
      {
        label: "Ungroup block",
        hint: "keeps seats",
        run: wrap(() => api().ungroupBlock(singleBlock.id)),
      },
      {
        label: singleBlock.locked ? "Unlock block" : "Lock block",
        run: wrap(() => api().patchBlock(singleBlock.id, { locked: !singleBlock.locked })),
      },
      {
        label: singleBlock.visible ? "Hide block" : "Show block",
        run: wrap(() => api().patchBlock(singleBlock.id, { visible: !singleBlock.visible })),
      },
    ]);
  }
  if (hasSelection) {
    groups.push([
      { label: "Duplicate", hint: "Ctrl+D", run: wrap(() => api().duplicateSelected()) },
      { label: "Copy", hint: "Ctrl+C", run: wrap(() => api().copySelected()) },
      { label: "Bring to front", run: wrap(() => api().reorderSelection("front")) },
      { label: "Send to back", run: wrap(() => api().reorderSelection("back")) },
    ]);
  }
  const tail: Item[] = [];
  if (clipboard && clipboard.nodes.length + clipboard.blocks.length > 0) {
    tail.push({ label: "Paste", hint: "Ctrl+V", run: wrap(() => api().paste()) });
  }
  tail.push({ label: "Select all", hint: "Ctrl+A", run: wrap(() => api().selectAll()) });
  if (hasSelection) {
    tail.push({
      label: sel.blocks ? "Delete block & seats" : "Delete",
      hint: "Del",
      danger: true,
      run: wrap(() => api().deleteSelected()),
    });
  }
  groups.push(tail);

  const rows = groups.reduce((a, g) => a + g.length, 0);
  const estH = rows * 30 + groups.length * 6 + 8;
  const left = pos ? Math.min(pos.x, window.innerWidth - MENU_W - 8) : 0;
  const top = pos ? Math.min(pos.y, window.innerHeight - estH - 8) : 0;

  return (
    <AnimatePresence>
      {pos && (
        <div
          className="fixed inset-0 z-[1000]"
          onPointerDown={() => setPos(null)}
          onContextMenu={(e) => e.preventDefault()}
        >
          <motion.div
            className="fixed rounded-lg border border-border bg-surface p-1 shadow-2xl shadow-black/50"
            style={{ left, top, width: MENU_W, transformOrigin: "top left" }}
            initial={{ opacity: 0, scale: 0.92 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.96 }}
            transition={{ type: "spring", stiffness: 550, damping: 34 }}
            onPointerDown={(e) => e.stopPropagation()}
          >
            {groups.map((g, gi) => (
              <div
                key={gi}
                className={cn("py-0.5", gi > 0 && "mt-0.5 border-t border-border pt-1")}
              >
                {g.map((it, i) => (
                  <button
                    key={i}
                    className={cn(
                      "flex w-full items-center justify-between gap-4 rounded-md px-2.5 py-1.5 text-left text-xs text-foreground",
                      it.danger
                        ? "hover:bg-destructive hover:text-white"
                        : "hover:bg-primary hover:text-primary-foreground",
                    )}
                    onClick={it.run}
                  >
                    <span>{it.label}</span>
                    {it.hint && <span className="text-[11px] opacity-60">{it.hint}</span>}
                  </button>
                ))}
              </div>
            ))}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
