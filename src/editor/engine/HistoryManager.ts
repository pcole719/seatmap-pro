import type { Command } from "../models";

/**
 * Linear undo/redo stack. `push` executes the command and records it (dropping
 * any redo tail). `record` registers a command whose effect is already applied
 * live (e.g. after a drag) without re-running execute().
 */
/** How many steps of history are kept. Every entry holds enough state to undo
 *  itself, so an unbounded stack grows without limit across a long session. */
export const DEFAULT_HISTORY_LIMIT = 100;

export class HistoryManager {
  private stack: Command[] = [];
  private index = -1;

  constructor(
    private readonly onChange?: (cmd?: Command) => void,
    private readonly limit: number = DEFAULT_HISTORY_LIMIT,
  ) {}

  /** Number of steps currently held — the oldest are dropped past the limit. */
  size(): number {
    return this.stack.length;
  }

  /** Drop the oldest entries once the stack outgrows the limit. */
  private trim(): void {
    const excess = this.stack.length - this.limit;
    if (excess > 0) {
      this.stack.splice(0, excess);
      this.index -= excess;
    }
  }

  push(cmd: Command): void {
    this.stack = this.stack.slice(0, this.index + 1);
    cmd.execute();
    this.stack.push(cmd);
    this.index = this.stack.length - 1;
    this.trim();
    this.onChange?.(cmd);
  }

  record(cmd: Command): void {
    this.stack = this.stack.slice(0, this.index + 1);
    this.stack.push(cmd);
    this.index = this.stack.length - 1;
    this.trim();
    this.onChange?.(cmd);
  }

  canUndo(): boolean {
    return this.index >= 0;
  }

  canRedo(): boolean {
    return this.index < this.stack.length - 1;
  }

  undo(): void {
    if (!this.canUndo()) return;
    const cmd = this.stack[this.index];
    cmd.undo();
    this.index -= 1;
    this.onChange?.(cmd);
  }

  redo(): void {
    if (!this.canRedo()) return;
    this.index += 1;
    const cmd = this.stack[this.index];
    cmd.execute();
    this.onChange?.(cmd);
  }

  clear(): void {
    this.stack = [];
    this.index = -1;
    this.onChange?.();
  }
}
