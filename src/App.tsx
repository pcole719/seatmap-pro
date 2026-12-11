import { useEffect, useRef, useState } from "react";
import { ManagementBar } from "./components/ui/management-bar";
import { LayersPanel } from "./components/LayersPanel";
import { PropertiesPanel } from "./components/PropertiesPanel";
import { CanvasHost } from "./components/CanvasHost";
import { ContextMenu } from "./components/ContextMenu";
import { BlockTitleEditor } from "./components/BlockTitleEditor";
import { Button } from "./components/ui/button";
import { Dialog } from "./components/ui/dialog";
import { TooltipProvider } from "./components/ui/tooltip";
import { downloadJSON, useBundle, useSaveStatus } from "./hooks/useEditor";

/**
 * A save failure is not a toast. It stays up until the document is saved, and
 * it offers the one action that certainly preserves the work — writing a file
 * the user controls.
 */
function SaveFailureBanner({ onExport }: { onExport: () => void }): JSX.Element | null {
  const { state, error } = useSaveStatus();
  if (state !== "failed") return null;
  return (
    <div
      role="alert"
      className="pointer-events-auto fixed bottom-4 left-1/2 z-[900] flex -translate-x-1/2 items-center gap-3 rounded-lg border border-destructive/40 bg-destructive/15 px-4 py-2.5 text-xs shadow-lg backdrop-blur"
    >
      <span className="text-destructive">
        <strong>Changes are not being saved.</strong> {error ?? "The browser refused the write."}
      </span>
      <Button size="sm" onClick={onExport}>
        Export JSON
      </Button>
    </div>
  );
}

export function App(): JSX.Element {
  const bundle = useBundle();
  const fileRef = useRef<HTMLInputElement>(null);
  const [clearOpen, setClearOpen] = useState(false);
  const api = () => bundle.store.getState();

  // Ctrl+O / Import button -> open file dialog; Ctrl+Shift+Del / Clear -> confirm.
  // Space-to-pan and arrow-nudge used to live here as two more raw keydown
  // listeners; they belong to ShortcutManager now (T2.7).
  useEffect(() => {
    const offOpen = bundle.events.on("open", () => fileRef.current?.click());
    const offClear = bundle.events.on("clear", () => setClearOpen(true));
    return () => {
      offOpen();
      offClear();
    };
  }, [bundle]);

  const importFile = async (file: File): Promise<void> => {
    try {
      const text = await file.text();
      api().importJSON(text);
    } catch (err) {
      window.alert(
        `Could not import seatmap: ${err instanceof Error ? err.message : "invalid file"}`,
      );
    }
  };

  return (
    <TooltipProvider>
      <div className="flex h-full flex-col">
        <ManagementBar onOpen={() => fileRef.current?.click()} />
        <div className="flex min-h-0 flex-1">
          <LayersPanel />
          <CanvasHost />
          <PropertiesPanel />
        </div>

        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void importFile(f);
            e.target.value = "";
          }}
        />

        <ContextMenu />
        <BlockTitleEditor />

        <SaveFailureBanner onExport={() => downloadJSON(api().exportJSON())} />

        <Dialog
          open={clearOpen}
          onOpenChange={setClearOpen}
          title="Clear canvas?"
          description="This removes all seats and blocks and resets the camera. You can undo it."
          footer={
            <>
              <Button size="sm" onClick={() => setClearOpen(false)}>
                Cancel
              </Button>
              <Button
                variant="destructive"
                size="sm"
                onClick={() => {
                  api().clearCanvas();
                  setClearOpen(false);
                }}
              >
                Clear everything
              </Button>
            </>
          }
        />
      </div>
    </TooltipProvider>
  );
}
