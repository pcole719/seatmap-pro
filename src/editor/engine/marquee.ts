/**
 * What a marquee drag currently covers.
 *
 * Kept pure and separate from the engine so the rule is testable without a
 * canvas — the engine holds this as *pending* state during the drag and commits
 * it to the store once, on pointerup. Calling `select()` per pointermove is what
 * made a marquee across a 10k venue re-render every React panel every frame.
 */
export function marqueeSelection(
  preSelection: ReadonlySet<string>,
  hits: readonly string[],
  additive: boolean,
): Set<string> {
  const out = additive ? new Set(preSelection) : new Set<string>();
  for (const id of hits) out.add(id);
  return out;
}

/** True when the two sets hold the same ids — lets the engine skip a repaint
 *  when a pointermove has not actually changed what the marquee covers. */
export function sameSelection(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  if (a.size !== b.size) return false;
  for (const id of a) if (!b.has(id)) return false;
  return true;
}
