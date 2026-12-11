/**
 * The editor's cross-component signals.
 *
 * These were three `window.dispatchEvent(new CustomEvent("seatmap:..."))` calls,
 * which worked but were invisible to the type system and to anyone reading
 * either end. A payload typo failed silently; finding the listener meant
 * grepping a string.
 */
export interface EditorEventMap {
  /** Ctrl+O, or the Import button: open the file picker. */
  open: void;
  /** Ctrl+Shift+Del, or the Clear button: ask before wiping the document. */
  clear: void;
  /** Right-click that did not land on a node, in client coordinates. */
  contextmenu: { x: number; y: number };
  /** Double-click on a block's title: edit it in place, in client coordinates. */
  edittitle: { blockId: string; x: number; y: number };
}

type Listener<K extends keyof EditorEventMap> = (payload: EditorEventMap[K]) => void;

export interface EditorEvents {
  /** Returns an unsubscribe function. */
  on<K extends keyof EditorEventMap>(event: K, fn: Listener<K>): () => void;
  emit<K extends keyof EditorEventMap>(
    event: K,
    ...payload: EditorEventMap[K] extends void ? [] : [EditorEventMap[K]]
  ): void;
}

export function createEmitter(): EditorEvents {
  const listeners = new Map<keyof EditorEventMap, Set<(payload: never) => void>>();
  return {
    on(event, fn) {
      let set = listeners.get(event);
      if (!set) {
        set = new Set();
        listeners.set(event, set);
      }
      set.add(fn as (payload: never) => void);
      return () => {
        set?.delete(fn as (payload: never) => void);
      };
    },
    emit(event, ...payload) {
      const set = listeners.get(event);
      if (!set) return;
      // Copy first: a listener that unsubscribes itself must not disturb the walk.
      for (const fn of [...set]) (fn as (p: unknown) => void)(payload[0]);
    },
  };
}
