import { Component, type ErrorInfo, type ReactNode } from "react";
import { Button } from "./ui/button";

interface Props {
  children: ReactNode;
  /** Offered as the escape hatch: write the current document to a file. */
  onExport?: () => void;
}

interface State {
  error: Error | null;
}

/**
 * Catches a render error instead of letting it blank the app.
 *
 * A thrown render used to unmount everything, and with it the only copy of an
 * unsaved venue. The document itself lives in the store, outside React, so it
 * is almost always still intact when the UI fails — which means the useful
 * response is to offer it back, not to apologise.
 *
 * Reload is the recovery path: the autosave in IndexedDB is restored on start.
 * Export is the safer one, and is offered first, because it does not depend on
 * the last save having succeeded.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    // No telemetry yet; the console is what a developer actually has.
    console.error("Seatmap editor crashed", error, info.componentStack);
  }

  private reset = (): void => this.setState({ error: null });

  render(): ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;

    return (
      <div className="flex h-full items-center justify-center bg-background p-6">
        <div className="flex w-[min(520px,100%)] flex-col gap-4 rounded-lg border border-border bg-surface p-6 shadow-xl">
          <div className="flex flex-col gap-1.5">
            <h1 className="text-base font-semibold">The editor stopped responding</h1>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Your venue is most likely still intact — the document is held outside the interface
              that failed. Export it before doing anything else.
            </p>
          </div>

          <pre className="max-h-32 overflow-auto rounded-md border border-border bg-surface-2 p-3 font-mono text-[11px] leading-relaxed text-muted-foreground">
            {error.message || String(error)}
          </pre>

          <div className="flex flex-wrap justify-end gap-2">
            {this.props.onExport && (
              <Button size="sm" onClick={this.props.onExport}>
                Export JSON
              </Button>
            )}
            <Button size="sm" variant="outline" onClick={this.reset}>
              Try again
            </Button>
            <Button size="sm" variant="outline" onClick={() => window.location.reload()}>
              Reload from last save
            </Button>
          </div>
        </div>
      </div>
    );
  }
}
