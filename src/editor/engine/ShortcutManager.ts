import type { Shortcut, ShortcutAction } from "../models";

export const DEFAULT_SHORTCUTS: Shortcut[] = [
  { key: "a", ctrl: true, action: "selectAll" },
  { key: "Delete", action: "delete" },
  { key: "Backspace", action: "delete" },
  { key: "c", ctrl: true, action: "copy" },
  { key: "v", ctrl: true, action: "paste" },
  { key: "d", ctrl: true, action: "duplicate" },
  { key: "z", ctrl: true, action: "undo" },
  { key: "z", ctrl: true, shift: true, action: "redo" },
  { key: "s", ctrl: true, action: "save" },
  { key: "o", ctrl: true, action: "open" },
  { key: "Escape", action: "clearSelection" },
  { key: "Delete", ctrl: true, shift: true, action: "clearCanvas" },

  // Arrow nudge. `anyShift` because Shift changes the step size rather than
  // selecting a different action; the handler reads it off the event.
  { key: "ArrowLeft", action: "nudgeLeft", anyShift: true },
  { key: "ArrowRight", action: "nudgeRight", anyShift: true },
  { key: "ArrowUp", action: "nudgeUp", anyShift: true },
  { key: "ArrowDown", action: "nudgeDown", anyShift: true },

  // Hold space to pan; the tool is restored on release.
  { key: " ", action: "panHold", hold: true },
];

type Handler = (e: KeyboardEvent) => void;

/**
 * Centralized shortcut manager. UI/engine register handlers by action name; the
 * manager matches keydown events against the shortcut table and dispatches.
 * Typing into inputs/textareas/selects is ignored.
 */
export class ShortcutManager {
  private shortcuts: Shortcut[];
  private handlers = new Map<ShortcutAction, Handler>();
  private releaseHandlers = new Map<ShortcutAction, Handler>();
  /** Held keys, so an OS key-repeat does not re-fire a hold action. */
  private held = new Set<ShortcutAction>();
  private bound = false;

  constructor(shortcuts: Shortcut[] = DEFAULT_SHORTCUTS) {
    this.shortcuts = shortcuts;
  }

  on(action: ShortcutAction, handler: Handler): void {
    this.handlers.set(action, handler);
  }

  /** Fires when a `hold` shortcut's key is released. */
  onRelease(action: ShortcutAction, handler: Handler): void {
    this.releaseHandlers.set(action, handler);
  }

  private isEditable(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    const tag = target.tagName.toLowerCase();
    return tag === "input" || tag === "textarea" || tag === "select" || target.isContentEditable;
  }

  private match(e: KeyboardEvent): Shortcut | undefined {
    const ctrl = e.ctrlKey || e.metaKey;
    return this.shortcuts.find(
      (s) =>
        s.key.toLowerCase() === e.key.toLowerCase() &&
        Boolean(s.ctrl) === ctrl &&
        (s.anyShift || Boolean(s.shift) === e.shiftKey) &&
        Boolean(s.alt) === e.altKey,
    );
  }

  private handleKey = (e: KeyboardEvent): void => {
    if (this.isEditable(e.target)) return;
    const s = this.match(e);
    if (!s) return;
    if (s.hold) {
      // Key repeat fires keydown over and over; a hold must engage once.
      if (this.held.has(s.action)) {
        e.preventDefault();
        return;
      }
      this.held.add(s.action);
    }
    const handler = this.handlers.get(s.action);
    if (handler) {
      e.preventDefault();
      handler(e);
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    const s = this.match(e);
    if (!s?.hold || !this.held.delete(s.action)) return;
    // Deliberately not gated on `isEditable`: a key pressed on the canvas and
    // released after focus moved must still let go of the hold.
    this.releaseHandlers.get(s.action)?.(e);
  };

  attach(): void {
    if (this.bound) return;
    window.addEventListener("keydown", this.handleKey);
    window.addEventListener("keyup", this.handleKeyUp);
    this.bound = true;
  }

  detach(): void {
    window.removeEventListener("keydown", this.handleKey);
    window.removeEventListener("keyup", this.handleKeyUp);
    this.held.clear();
    this.bound = false;
  }
}
