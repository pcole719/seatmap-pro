import React from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { PreviewPage } from "./components/preview/PreviewPage";
import { PricingPage } from "./components/pricing/PricingPage";
import { downloadJSON, EditorProvider, useBundle } from "./hooks/useEditor";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { useRoute } from "./routes";
import "./index.css";

function CrashGuard({ children }: { children: React.ReactNode }): JSX.Element {
  const bundle = useBundle();
  return (
    <ErrorBoundary onExport={() => downloadJSON(bundle.store.getState().exportJSON())}>
      {children}
    </ErrorBoundary>
  );
}

/**
 * The three surfaces, on one provider.
 *
 * The editor, the preview and the pricing view read the same live document, so
 * there is no copy to keep in step and no export/import hop to see the venue as
 * a buyer would. The provider is above the route switch on purpose: navigating
 * between them keeps the same store, so nothing is reloaded and nothing is
 * lost.
 *
 * The keyboard is scoped per surface. The preview gets none of it — a buyer
 * pressing Delete must not delete the venue. The pricing view does write, so it
 * keeps undo, redo and save, and nothing that removes anything.
 */
function Shell(): JSX.Element {
  const route = useRoute();
  return (
    <EditorProvider shortcuts={route === "editor" ? "all" : route === "pricing" ? "safe" : "none"}>
      {/* Inside the provider, so the boundary's Export can reach the store —
          the document survives a render crash, and getting it out matters more
          than getting the UI back. */}
      <CrashGuard>
        {route === "preview" ? <PreviewPage /> : route === "pricing" ? <PricingPage /> : <App />}
      </CrashGuard>
    </EditorProvider>
  );
}

const el = document.getElementById("root");
if (!el) throw new Error("#root not found");

createRoot(el).render(
  <React.StrictMode>
    <Shell />
  </React.StrictMode>,
);
