/**
 * The localStorage key, and nothing else.
 *
 * This module used to hold the whole autosave: `loadPersisted`, `createAutoSaver`
 * and a `safeSet` that swallowed quota errors. `documentStore.ts` replaced all
 * of it in T3.2 — IndexedDB first, this key as the fallback and as the one-time
 * migration source for documents saved by the old writer.
 *
 * The key stays here so that migration path has a single, obvious home.
 */
export const STORAGE_KEY = "seatmap-editor-state";
