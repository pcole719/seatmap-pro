import { useState } from "react";
import { Accessibility, EyeOff, X } from "lucide-react";
import { Button } from "../ui/button";
import { MAX_BASKET, basketText, formatPrice, type BasketSummary } from "../../preview/basket";

/**
 * The seats this buyer is holding.
 *
 * Deliberately stops at a list and a total. There is no checkout because there
 * is no backend to check out to, and a button that pretends to take money is
 * worse than no button. "Copy seat list" is the real hand-off: it puts the
 * selection somewhere the buyer can actually use it.
 */
export interface BasketPanelProps {
  summary: BasketSummary;
  onRemove: (seatId: string) => void;
  onClear: () => void;
}

export function BasketPanel({ summary, onRemove, onClear }: BasketPanelProps): JSX.Element {
  const [copied, setCopied] = useState(false);

  const copy = (): void => {
    void navigator.clipboard
      ?.writeText(basketText(summary))
      .then(() => {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1600);
      })
      .catch(() => setCopied(false));
  };

  return (
    <aside className="flex w-[280px] shrink-0 flex-col border-l border-border bg-surface">
      <div className="flex items-center justify-between border-b border-border px-3.5 py-2.5">
        <h2 className="text-xs font-semibold tracking-wide text-foreground uppercase">
          Your seats
        </h2>
        <span className="font-mono text-[11px] text-muted-foreground">
          {summary.lines.length}/{MAX_BASKET}
        </span>
      </div>

      <div className="panel-scroll flex-1 overflow-y-auto px-3.5 py-3">
        {summary.lines.length === 0 ? (
          <p className="text-xs leading-relaxed text-muted-foreground">
            No seats chosen yet. Click any available seat on the map to add it — up to {MAX_BASKET}.
          </p>
        ) : (
          <ul className="space-y-1.5">
            {summary.lines.map((line) => (
              <li
                key={line.id}
                className="flex items-center gap-2 rounded-md border border-border bg-background px-2 py-1.5"
              >
                <span
                  className="size-2.5 shrink-0 rounded-full"
                  style={{ background: line.category?.color ?? "var(--pick-picked, #3fb37f)" }}
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-mono text-xs text-foreground">
                    {line.label}
                  </span>
                  <span className="block truncate text-[11px] text-muted-foreground">
                    {line.block ? `${line.block} · ` : ""}Row {line.row}
                  </span>
                </span>
                {line.accessible && (
                  <Accessibility size={12} className="shrink-0 text-muted-foreground" />
                )}
                {line.obstructed && <EyeOff size={12} className="shrink-0 text-muted-foreground" />}
                {line.price !== null && (
                  <span className="shrink-0 font-mono text-xs text-foreground">
                    {formatPrice(line.price)}
                  </span>
                )}
                <button
                  type="button"
                  aria-label={`Remove seat ${line.label}`}
                  onClick={() => onRemove(line.id)}
                  className="shrink-0 rounded p-0.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  <X size={13} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="space-y-2 border-t border-border px-3.5 py-3">
        {summary.priced && (
          <div className="flex items-baseline justify-between">
            <span className="text-xs text-muted-foreground">Total</span>
            <span className="font-mono text-base text-foreground">
              {formatPrice(summary.total)}
            </span>
          </div>
        )}
        <div className="grid grid-cols-2 gap-1.5">
          <Button
            size="sm"
            variant="outline"
            disabled={summary.lines.length === 0}
            onClick={onClear}
          >
            Clear
          </Button>
          <Button size="sm" disabled={summary.lines.length === 0} onClick={copy}>
            {copied ? "Copied" : "Copy list"}
          </Button>
        </div>
      </div>
    </aside>
  );
}
