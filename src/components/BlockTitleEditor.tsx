import { useEffect, useRef, useState } from "react";
import { useBundle } from "../hooks/useEditor";

/**
 * Renaming a block where it sits.
 *
 * The panel can already rename a block, but a venue with twelve sections is
 * named on the map, not in a sidebar one selection at a time. This is an input
 * positioned over the block, opened by double-clicking its title.
 *
 * It commits through `renameBlock`, so undo works for free and the canvas and
 * the panel cannot disagree about what a block is called.
 */
interface Editing {
  blockId: string;
  x: number;
  y: number;
  value: string;
}

export function BlockTitleEditor(): JSX.Element | null {
  const bundle = useBundle();
  const [editing, setEditing] = useState<Editing | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(
    () =>
      bundle.events.on("edittitle", ({ blockId, x, y }) => {
        const block = bundle.store.getState().doc.blocks.find((b) => b.id === blockId);
        if (!block) return;
        setEditing({ blockId, x, y, value: block.name });
      }),
    [bundle],
  );

  // Select the whole name on open: the common case is replacing it, and a
  // caret at an arbitrary click position makes that two more actions.
  useEffect(() => {
    if (editing) inputRef.current?.select();
  }, [editing]);

  if (!editing) return null;

  const commit = (): void => {
    const trimmed = editing.value.trim();
    const current = bundle.store.getState().doc.blocks.find((b) => b.id === editing.blockId);
    // An empty name is allowed — it means "no title" — but writing an unchanged
    // name would still push an undo step nobody asked for.
    if (current && current.name !== trimmed) {
      bundle.store.getState().renameBlock(editing.blockId, trimmed);
    }
    setEditing(null);
  };

  return (
    <input
      ref={inputRef}
      aria-label="Block title"
      value={editing.value}
      onChange={(e) => setEditing({ ...editing, value: e.target.value })}
      onBlur={commit}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") commit();
        if (e.key === "Escape") setEditing(null);
      }}
      autoFocus
      style={{ left: editing.x, top: editing.y }}
      className="fixed z-[800] w-44 -translate-x-1/2 -translate-y-1/2 rounded-md border border-ring bg-surface px-2 py-1 text-sm text-foreground shadow-xl outline-none"
      placeholder="Untitled block"
    />
  );
}
