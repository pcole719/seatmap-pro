import type { ChangeScope } from "../editor/models";

/** Property-only edits: no geometry, no membership, nothing to reindex. */
export const NO_REBUILD: ChangeScope = {};

/** Positions changed for a known id set. */
export const movedIds = (touched: readonly string[]): ChangeScope => ({
  geometry: true,
  touched,
});

/**
 * Above this share of the document, a full index rebuild beats updating nodes
 * one at a time. Measured at 10k: a whole-document move costs ~9.8 ms
 * incrementally against ~2 ms rebuilt.
 */
export const INCREMENTAL_INDEX_RATIO = 3;
