import { useEffect, useRef, useState } from "react";
import type { Block } from "../editor/models";
import { useBundle, useEditorStore } from "../hooks/useEditor";

/**
 * Row and seat counts, on the block itself.
 *
 * Resizing a bank is a spatial decision — "one more row at the back" — and
 * driving it from a sidebar means looking away from the thing being changed.
 * This sits under the selected block and edits its recipe directly.
 *
 * **Positioned by direct DOM write**, never React state: the same rule as the
 * preview's block cards. React renders it once per selection change, and a
 * camera subscription writes its transform on every movement after that, so
 * panning with a block selected costs no renders at all.
 *
 * It writes on commit rather than per keystroke — a reconcile per digit typed
 * would rebuild the bank three times on the way to "14" — and each commit is
 * one undoable step.
 */
export function BlockHud(): JSX.Element | null {
  const bundle = useBundle();
  const api = () => bundle.store.getState();
  const rev = useEditorStore((s) => s.rev);
  const selection = useEditorStore((s) => s.selection);
  const hostRef = useRef<HTMLDivElement>(null);

  // Exactly one block, and only a generated one: a bank of hand-placed seats
  // has no recipe to change, and offering counts for it would promise
  // something the reconcile cannot deliver.
  const ids = [...selection];
  const block: Block | undefined =
    ids.length === 1 ? api().doc.blocks.find((b) => b.id === ids[0]) : undefined;
  const spec = block?.generation;

  const blockId = block?.id;
  useEffect(() => {
    if (!blockId) return;
    const camera = bundle.camera;
    const place = (): void => {
      const el = hostRef.current;
      const target = bundle.store.getState().doc.blocks.find((b) => b.id === blockId);
      if (!el || !target) return;
      const p = camera.worldToScreen(target.x, target.y + target.height / 2);
      el.style.transform = `translate3d(${p.x}px, ${p.y}px, 0) translate(-50%, 12px)`;
      el.style.visibility = "visible";
    };
    // Once now — the element only exists after this commit — and then on every
    // camera movement. A drag of the block itself bumps `rev`, which re-runs
    // this effect, so both kinds of movement are covered without React
    // re-rendering on either.
    place();
    return camera.subscribe(place);
  }, [bundle, blockId, rev, selection]);

  if (!block || !spec) return null;

  return (
    <div
      ref={hostRef}
      style={{ left: 0, top: 0, visibility: "hidden" }}
      className="pointer-events-auto absolute z-[700] flex items-center gap-2 rounded-lg border border-border bg-surface/95 px-2 py-1.5 shadow-xl backdrop-blur"
    >
      <Counter
        label="Rows"
        value={spec.rows}
        onCommit={(v) => api().setBlockRows(block.id, { rows: v })}
      />
      <Counter
        label="Seats"
        value={spec.seatsPerRow}
        onCommit={(v) => api().setBlockRows(block.id, { seatsPerRow: v })}
      />
      <Counter
        label="Gap"
        value={spec.seatSpacing}
        min={4}
        onCommit={(v) => api().setBlockRows(block.id, { seatSpacing: v })}
      />
      <Counter
        label="Bow"
        value={spec.sagitta}
        min={-400}
        onCommit={(v) => api().setBlockRows(block.id, { sagitta: v })}
      />
    </div>
  );
}

/**
 * One number, committed on blur or Enter.
 *
 * Resyncs when the value changes upstream — the same rule as the properties
 * panel's fields, or an undo leaves a stale number sitting in the box.
 */
function Counter({
  label,
  value,
  min = 1,
  onCommit,
}: {
  label: string;
  value: number;
  min?: number;
  onCommit: (value: number) => void;
}): JSX.Element {
  const [text, setText] = useState(String(value));
  const [editing, setEditing] = useState(false);
  // Resync when the value moves upstream — an undo, or the other field's
  // reconcile — using the same render-time compare as the properties panel's
  // fields rather than an effect that would render twice.
  const [base, setBase] = useState(value);
  if (base !== value) {
    setBase(value);
    if (!editing) setText(String(value));
  }

  const commit = (): void => {
    setEditing(false);
    const next = Math.round(Number(text));
    if (!Number.isFinite(next) || next < min || next === value) {
      setText(String(value));
      return;
    }
    onCommit(next);
  };

  return (
    <label className="flex items-center gap-1 text-[11px] text-muted-foreground">
      {label}
      <input
        value={text}
        aria-label={label}
        inputMode="numeric"
        onFocus={() => setEditing(true)}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") {
            setText(String(value));
            e.currentTarget.blur();
          }
        }}
        className="w-12 rounded border border-border bg-background px-1 py-0.5 text-center font-mono text-xs text-foreground outline-none focus-visible:border-ring"
      />
    </label>
  );
}
