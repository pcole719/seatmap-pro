import { describe, expect, it, vi } from "vitest";
import { createAutoSaver, saveDocument, type SaveState } from "./documentStore";
import { gridDoc } from "../test/factory";

/**
 * The writer is injected rather than mocking browser globals: what matters here
 * is the reporting contract — that a failed write is announced instead of
 * swallowed, which is the bug this milestone exists to fix.
 */
describe("autosave reports what happened", () => {
  it("announces saving then saved", async () => {
    const seen: SaveState[] = [];
    const saver = createAutoSaver(0, async () => undefined);
    saver.subscribe((state) => seen.push(state));

    saver.save(gridDoc());
    await saver.flush();

    expect(seen).toEqual(["saving", "saved"]);
    saver.dispose();
  });

  it("announces a failure instead of swallowing it", async () => {
    const seen: [SaveState, string | null][] = [];
    const saver = createAutoSaver(0, async () => {
      throw new Error("QuotaExceededError");
    });
    saver.subscribe((state, error) => seen.push([state, error]));

    saver.save(gridDoc());
    await saver.flush();

    expect(seen.map(([s]) => s)).toEqual(["saving", "failed"]);
    expect(seen[1][1]).toBe("QuotaExceededError");
    saver.dispose();
  });

  it("carries a message even when something non-Error is thrown", async () => {
    const seen: [SaveState, string | null][] = [];
    const saver = createAutoSaver(0, () => Promise.reject("nope"));
    saver.subscribe((state, error) => seen.push([state, error]));

    saver.save(gridDoc());
    await saver.flush();
    expect(seen[1]).toEqual(["failed", "Could not save"]);
    saver.dispose();
  });

  it("coalesces rapid saves into one write", async () => {
    const write = vi.fn(async () => undefined);
    const saver = createAutoSaver(5, write);
    const doc = gridDoc();

    saver.save(doc);
    saver.save(doc);
    saver.save(doc);
    await saver.flush();

    expect(write).toHaveBeenCalledTimes(1);
    saver.dispose();
  });

  it("writes the newest document, not the first queued", async () => {
    const seen: string[] = [];
    const saver = createAutoSaver(5, async (d) => {
      seen.push(d.name);
    });
    const a = gridDoc();
    a.name = "first";
    const b = gridDoc();
    b.name = "second";

    saver.save(a);
    saver.save(b);
    await saver.flush();

    expect(seen).toEqual(["second"]);
    saver.dispose();
  });

  it("stops announcing once disposed", async () => {
    const seen: SaveState[] = [];
    const saver = createAutoSaver(0, async () => undefined);
    saver.subscribe((state) => seen.push(state));
    saver.dispose();

    saver.save(gridDoc());
    await saver.flush();
    expect(seen).toEqual([]);
  });

  it("flushes cleanly when there is nothing pending", async () => {
    const saver = createAutoSaver(0, async () => undefined);
    await expect(saver.flush()).resolves.toBeUndefined();
    saver.dispose();
  });

  it("unsubscribing stops the updates", async () => {
    const seen: SaveState[] = [];
    const saver = createAutoSaver(0, async () => undefined);
    const off = saver.subscribe((state) => seen.push(state));
    off();

    saver.save(gridDoc());
    await saver.flush();
    expect(seen).toEqual([]);
    saver.dispose();
  });
});

describe("with no storage backend at all", () => {
  it("fails with a message a person can read", async () => {
    // Neither IndexedDB nor localStorage exists in the Node test environment,
    // which is exactly the shape of a locked-down browser.
    await expect(saveDocument(gridDoc())).rejects.toThrow(/No browser storage/);
  });
});
