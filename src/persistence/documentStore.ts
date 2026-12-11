import type { SeatmapDocument } from "../editor/models";
import { decodeCompact, encodeCompact } from "./compact";
import { STORAGE_KEY } from "./localStorage";

/**
 * Where the working document lives between sessions.
 *
 * IndexedDB, because localStorage has a ~5 MB quota and a 10,000-seat venue was
 * 4.3 MB of pretty-printed JSON. It fit until it did not, and the failure was
 * silent — `setItem` threw, the catch swallowed it, and the next reload restored
 * an older document.
 *
 * localStorage remains the fallback for a browser or a private mode where
 * IndexedDB is unavailable. The compact codec makes that viable: the same venue
 * is 263 KB.
 */

const DB_NAME = "seatmap-pro";
const DB_VERSION = 1;
const STORE = "documents";
const KEY = "current";

export type SaveState = "idle" | "saving" | "saved" | "failed";

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    if (typeof indexedDB === "undefined") {
      resolve(null);
      return;
    }
    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open(DB_NAME, DB_VERSION);
    } catch {
      resolve(null);
      return;
    }
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) {
        request.result.createObjectStore(STORE);
      }
    };
    request.onsuccess = () => resolve(request.result);
    // Blocked or denied (private mode in some browsers): fall back, do not fail.
    request.onerror = () => resolve(null);
    request.onblocked = () => resolve(null);
  });
  return dbPromise;
}

function idbGet(db: IDBDatabase): Promise<string | null> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readonly");
    const request = tx.objectStore(STORE).get(KEY);
    request.onsuccess = () => resolve((request.result as string | undefined) ?? null);
    request.onerror = () => reject(request.error ?? new Error("read failed"));
  });
}

function idbPut(db: IDBDatabase, value: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(value, KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("write failed"));
    tx.onabort = () => reject(tx.error ?? new Error("write aborted"));
  });
}

function idbDelete(db: IDBDatabase): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).delete(KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("delete failed"));
  });
}

/* ------------------------------- fallback ------------------------------- */

function storage(): Storage | null {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    // Accessing it can itself throw when site data is blocked.
    return null;
  }
}

function localGet(): string | null {
  try {
    return storage()?.getItem(STORAGE_KEY) ?? null;
  } catch {
    return null;
  }
}

function localPut(value: string): void {
  const store = storage();
  // A clear message, not a TypeError from dereferencing undefined — this string
  // is what the user is shown when both backends refuse.
  if (!store) throw new Error("No browser storage is available");
  store.setItem(STORAGE_KEY, value); // throws on quota; the caller reports it
}

function localDelete(): void {
  try {
    storage()?.removeItem(STORAGE_KEY);
  } catch {
    /* nothing to do */
  }
}

/* --------------------------------- API ---------------------------------- */

/**
 * The saved document, or null.
 *
 * Reads IndexedDB first. If it holds nothing but localStorage does, that older
 * autosave is adopted and the localStorage copy cleared — a one-time migration
 * so nobody loses the venue they had open when this shipped.
 */
export async function loadDocument(): Promise<SeatmapDocument | null> {
  const db = await openDb();
  if (db) {
    try {
      const stored = await idbGet(db);
      if (stored) return decodeCompact(stored);
    } catch {
      /* fall through to localStorage */
    }
  }

  const legacy = localGet();
  if (!legacy) return null;
  try {
    const doc = decodeCompact(legacy);
    if (db) {
      try {
        await idbPut(db, encodeCompact(doc));
        localDelete();
      } catch {
        /* keep the localStorage copy if the migration write fails */
      }
    }
    return doc;
  } catch {
    return null;
  }
}

/**
 * Write the document, preferring IndexedDB.
 *
 * A present-but-broken IndexedDB is a real case — blocked by policy, a stubbed
 * implementation, a transaction that aborts — so a failure there falls through
 * to localStorage rather than being reported as lost. Only when *both* refuse
 * does this throw, and then the caller says so out loud.
 */
export async function saveDocument(doc: SeatmapDocument): Promise<void> {
  const encoded = encodeCompact(doc);
  const db = await openDb();
  if (db) {
    try {
      await idbPut(db, encoded);
      return;
    } catch {
      /* fall through */
    }
  }
  localPut(encoded);
}

export async function clearDocument(): Promise<void> {
  const db = await openDb();
  if (db) {
    try {
      await idbDelete(db);
    } catch {
      /* best effort */
    }
  }
  localDelete();
}

/* ------------------------------- autosave ------------------------------- */

export interface AutoSaver {
  /** Queue a save. Calls coalesce; only the newest document is written. */
  save(doc: SeatmapDocument): void;
  /** Write anything pending now. */
  flush(): Promise<void>;
  dispose(): void;
  /** Watch the save state. Returns an unsubscribe function. */
  subscribe(fn: (state: SaveState, error: string | null) => void): () => void;
}

/**
 * Debounced writer.
 *
 * `write` is injectable so the reporting contract can be tested without
 * standing up a browser storage backend.
 *
 * Failure is *reported*, not swallowed. That was the actual bug: work
 * disappeared because nothing above this layer ever heard that the write did
 * not happen.
 */
export function createAutoSaver(delay = 600, write = saveDocument): AutoSaver {
  // `ReturnType<typeof setTimeout>` rather than `number`: the browser and Node
  // disagree about what a timer handle is, and this module runs in both.
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pending: SeatmapDocument | null = null;
  let inFlight: Promise<void> = Promise.resolve();
  let disposed = false;
  const listeners = new Set<(state: SaveState, error: string | null) => void>();

  const announce = (state: SaveState, error: string | null = null): void => {
    for (const fn of [...listeners]) fn(state, error);
  };

  const run = async (): Promise<void> => {
    timer = null;
    const doc = pending;
    pending = null;
    if (!doc || disposed) return;
    announce("saving");
    try {
      await write(doc);
      if (!disposed) announce("saved");
    } catch (err) {
      if (!disposed) {
        announce("failed", err instanceof Error ? err.message : "Could not save");
      }
    }
  };

  return {
    save(doc) {
      if (disposed) return;
      pending = doc;
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(() => {
        inFlight = run();
      }, delay);
    },
    async flush() {
      if (timer !== null) {
        clearTimeout(timer);
        inFlight = run();
      }
      await inFlight;
    },
    dispose() {
      disposed = true;
      if (timer !== null) clearTimeout(timer);
      timer = null;
      listeners.clear();
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
  };
}
