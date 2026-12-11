import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Maximize, ZoomIn, ZoomOut } from "lucide-react";
import { isSeat } from "../../editor/models";
import { sortedFloors } from "../../editor/models/venue";
import { priceContext, resolvePrice, revenueByTier } from "../../editor/models/pricing";
import { useBundle, useEditorStore } from "../../hooks/useEditor";
import { navigate } from "../../routes";
import { PricingEngine, type PricingState } from "../../pricing/PricingEngine";
import { seatsInBlock } from "../../pricing/selection";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { FloorSwitcher } from "../FloorSwitcher";

/**
 * Setting prices, on a map built for exactly that.
 *
 * A third route inside the same `EditorProvider` — one live document, no copy
 * to keep in step — and a third engine/renderer pair rather than a mode on
 * either of the others.
 *
 * Unlike the preview this route **does** write, so the write surface is kept
 * deliberately small: three pricing actions and nothing else. The paint set
 * itself lives in the engine, and the store is written once, on Apply.
 */
export function PricingPage(): JSX.Element {
  const bundle = useBundle();
  const api = () => bundle.store.getState();
  const doc = useEditorStore((s) => s.doc);
  const rev = useEditorStore((s) => s.rev);

  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<PricingEngine | null>(null);
  const countRef = useRef<HTMLSpanElement>(null);

  const [selection, setSelection] = useState<string[]>([]);
  const [activeFloorId, setActiveFloorId] = useState<string | null>(null);
  const [override, setOverride] = useState("");

  const floors = useMemo(() => sortedFloors(doc), [doc]);
  const categories = useMemo(() => doc.categories ?? [], [doc]);
  const revenue = useMemo(() => revenueByTier(doc), [doc]);
  const seats = useMemo(() => doc.nodes.filter(isSeat), [doc]);

  /** What the selection currently resolves to, for the summary. */
  const summary = useMemo(() => {
    if (!selection.length) return null;
    const ctx = priceContext(doc);
    const byId = new Map(seats.map((s) => [s.id, s]));
    const prices = new Set<string>();
    let total = 0;
    let priced = 0;
    for (const id of selection) {
      const seat = byId.get(id);
      if (!seat) continue;
      const resolved = resolvePrice(seat, ctx);
      if (resolved.price === null) continue;
      prices.add(String(resolved.price));
      total += resolved.price;
      priced += 1;
    }
    return { count: selection.length, priced, total, mixed: prices.size > 1 };
  }, [selection, doc, seats]);

  const stateRef = useRef<PricingState>({ document: doc, activeFloorId });
  useEffect(() => {
    stateRef.current = { document: doc, activeFloorId };
    engineRef.current?.syncIfStale(rev);
    engineRef.current?.markDirty();
  }, [doc, activeFloorId, rev]);

  /**
   * The live count, written straight to the DOM.
   *
   * A drag across two thousand seats fires this two thousand times. Routing it
   * through React state would be two thousand renders on the pointer path,
   * which is the one thing this view exists to avoid.
   */
  const onCount = useCallback((count: number) => {
    if (countRef.current) countRef.current.textContent = String(count);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;

    const engine = new PricingEngine(canvas, {
      getState: () => stateRef.current,
      onCount,
      onCommit: setSelection,
    });
    engineRef.current = engine;
    engine.resize();
    engine.fit();

    const ro = new ResizeObserver(() => engine.resize());
    ro.observe(wrap);
    return () => {
      ro.disconnect();
      engine.dispose();
      engineRef.current = null;
    };
  }, [onCount]);

  const clear = (): void => engineRef.current?.setSelection([]);

  const applyTier = (categoryId: string): void => {
    if (!selection.length) return;
    const tier = categories.find((c) => c.id === categoryId);
    if (!tier) return;
    // One command for the whole selection, whatever its size.
    api().setSeatCategory(selection, categoryId);
  };

  const applyOverride = (): void => {
    if (!selection.length) return;
    const value = override.trim();
    if (value === "") {
      api().setSeatPriceOverride(selection, null);
      return;
    }
    const price = Number(value);
    if (!Number.isFinite(price) || price < 0) return;
    api().setSeatPriceOverride(selection, price);
  };

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center gap-3 border-b border-border bg-surface px-4 py-2.5">
        <Button size="sm" variant="ghost" onClick={() => navigate("editor")}>
          <ArrowLeft size={14} />
          Editor
        </Button>
        <div className="mx-1 h-5 w-px bg-border" />
        <div className="min-w-0">
          <h1 className="truncate text-sm font-semibold text-foreground">Pricing</h1>
          <p className="truncate text-[11px] text-muted-foreground">
            Click a section, a row or column handle, or drag across seats. Hold Alt to remove.
          </p>
        </div>

        <div className="ml-auto flex items-center gap-3">
          <FloorSwitcher
            floors={floors}
            activeFloorId={activeFloorId}
            onSelect={setActiveFloorId}
          />
          <div className="flex items-center gap-1">
            <Button
              size="icon-sm"
              variant="outline"
              aria-label="Zoom out"
              onClick={() => engineRef.current?.zoomBy(1 / 1.2)}
            >
              <ZoomOut size={14} />
            </Button>
            <Button
              size="icon-sm"
              variant="outline"
              aria-label="Zoom in"
              onClick={() => engineRef.current?.zoomBy(1.2)}
            >
              <ZoomIn size={14} />
            </Button>
            <Button
              size="icon-sm"
              variant="outline"
              aria-label="Fit venue"
              onClick={() => engineRef.current?.fit()}
            >
              <Maximize size={14} />
            </Button>
          </div>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        <div ref={wrapRef} className="relative min-w-0 flex-1 bg-background">
          <canvas ref={canvasRef} className="stage" />
          <div className="pointer-events-none absolute bottom-3 left-3 rounded-md border border-border bg-surface/90 px-2.5 py-1 text-[11px] backdrop-blur">
            <span ref={countRef} className="font-mono text-foreground">
              0
            </span>
            <span className="text-muted-foreground"> seats selected</span>
          </div>
        </div>

        <aside className="flex w-[280px] shrink-0 flex-col border-l border-border bg-surface">
          <div className="border-b border-border px-3.5 py-2.5 text-xs font-semibold tracking-wide text-foreground uppercase">
            Tiers
          </div>

          <div className="panel-scroll flex-1 overflow-y-auto px-3.5 py-3">
            {categories.length === 0 ? (
              <p className="text-xs leading-relaxed text-muted-foreground">
                No price tiers yet. Add categories in the editor and they will appear here.
              </p>
            ) : (
              <ul className="space-y-1.5">
                {categories.map((c) => (
                  <li key={c.id}>
                    <button
                      type="button"
                      disabled={!selection.length}
                      onClick={() => applyTier(c.id)}
                      className="flex w-full items-center gap-2 rounded-md border border-border bg-background px-2 py-1.5 text-left transition-colors hover:bg-muted disabled:opacity-50"
                    >
                      <span
                        className="size-3 shrink-0 rounded-sm"
                        style={{ background: c.color }}
                      />
                      <span className="min-w-0 flex-1 truncate text-xs text-foreground">
                        {c.name}
                      </span>
                      <span className="font-mono text-[11px] text-muted-foreground">
                        {c.price ?? "—"}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}

            <div className="mt-3 border-t border-border pt-3">
              <label className="mb-1 block text-[11px] text-muted-foreground">
                Price these seats individually
              </label>
              <div className="flex gap-1.5">
                <Input
                  value={override}
                  placeholder="e.g. 120"
                  inputMode="decimal"
                  aria-label="Per-seat price"
                  onChange={(e) => setOverride(e.target.value)}
                />
                <Button size="sm" disabled={!selection.length} onClick={applyOverride}>
                  Set
                </Button>
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                Leave it empty and press Set to clear an override. Clearing is not the same as
                setting zero.
              </p>
            </div>

            <div className="mt-3 border-t border-border pt-3">
              <p className="mb-1 text-[11px] font-semibold text-muted-foreground uppercase">
                Revenue at capacity
              </p>
              <ul className="space-y-0.5">
                {revenue.map((t) => (
                  <li
                    key={t.category?.id ?? "unpriced"}
                    className="flex items-baseline justify-between text-[11px]"
                  >
                    <span className="truncate text-muted-foreground">
                      {t.category?.name ?? "Unpriced"} · {t.seats}
                    </span>
                    <span className="font-mono text-foreground">{t.revenue.toFixed(2)}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <div className="space-y-2 border-t border-border px-3.5 py-3">
            {summary && (
              <p className="text-[11px] text-muted-foreground">
                {summary.count} selected · {summary.priced} priced
                {summary.mixed ? " · mixed prices" : ""}
              </p>
            )}
            <div className="grid grid-cols-2 gap-1.5">
              <Button size="sm" variant="outline" disabled={!selection.length} onClick={clear}>
                Clear
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  engineRef.current?.setSelection(
                    doc.blocks.flatMap((b) => seatsInBlock(doc, b.id)),
                  )
                }
              >
                Select all
              </Button>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
