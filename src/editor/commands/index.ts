import type { ChangeScope, Command } from "../models";

/**
 * Build a command from typed closures. Keeping execute/undo as closures created
 * at the call site means every mutation stays fully typed against the concrete
 * node/block shapes — no `any`, no reflection.
 */
export function command(
  label: string,
  execute: () => void,
  undo: () => void,
  scope?: ChangeScope,
): Command {
  return { label, execute, undo, scope };
}

export type PositionMap = Record<string, { x: number; y: number }>;
