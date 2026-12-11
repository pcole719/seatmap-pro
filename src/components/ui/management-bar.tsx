"use client";

import * as React from "react";
import {
  AlertTriangle,
  Check,
  CloudOff,
  Command,
  Download,
  Eye,
  Hand,
  Tags,
  Maximize,
  MousePointer2,
  CirclePlus,
  Redo2,
  Rows3,
  Square,
  Tag,
  Trash2,
  Undo2,
  Upload,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { SlidingNumber } from "@/components/animate-ui/primitives/texts/sliding-number";
import { motion, type Variants, type Transition } from "motion/react";

import type { ToolId } from "@/editor/models";
import { downloadJSON, useBundle, useEditorStore, useSaveStatus } from "@/hooks/useEditor";
import { navigate } from "@/routes";
import { cn } from "@/lib/utils";

const BUTTON_MOTION_CONFIG = {
  initial: "rest",
  whileHover: "hover",
  whileTap: "tap",
  variants: {
    rest: { maxWidth: "40px" },
    hover: {
      maxWidth: "140px",
      transition: { type: "spring", stiffness: 200, damping: 35, delay: 0.15 },
    },
    tap: { scale: 0.95 },
  },
  transition: { type: "spring", stiffness: 250, damping: 25 },
} as const;

const LABEL_VARIANTS: Variants = {
  rest: { opacity: 0, x: 4 },
  hover: { opacity: 1, x: 0, visibility: "visible" },
  tap: { opacity: 1, x: 0, visibility: "visible" },
};

const LABEL_TRANSITION: Transition = {
  type: "spring",
  stiffness: 200,
  damping: 25,
};

const TOOLS: { id: ToolId; label: string; icon: React.ReactNode }[] = [
  { id: "select", label: "Select", icon: <MousePointer2 size={20} className="shrink-0" /> },
  { id: "pan", label: "Pan", icon: <Hand size={20} className="shrink-0" /> },
  { id: "seat", label: "Seat", icon: <CirclePlus size={20} className="shrink-0" /> },
  { id: "block", label: "Block", icon: <Square size={20} className="shrink-0" /> },
  { id: "row", label: "Row", icon: <Rows3 size={20} className="shrink-0" /> },
];

/** Icon button with a label that springs open on hover. */
function BarButton({
  label,
  active,
  tone = "neutral",
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  tone?: "neutral" | "danger";
  onClick: () => void;
  children: React.ReactNode;
}): JSX.Element {
  return (
    <motion.button
      {...BUTTON_MOTION_CONFIG}
      type="button"
      aria-label={label}
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "flex h-10 items-center space-x-2 overflow-hidden whitespace-nowrap rounded-lg px-2.5 py-2 transition-colors",
        tone === "danger"
          ? "bg-destructive/10 text-destructive hover:bg-destructive/20"
          : active
            ? "bg-primary text-primary-foreground"
            : "bg-muted text-muted-foreground hover:text-foreground",
      )}
    >
      {children}
      <motion.span
        variants={LABEL_VARIANTS}
        transition={LABEL_TRANSITION}
        className="invisible text-sm"
      >
        {label}
      </motion.span>
    </motion.button>
  );
}

/** Plain icon button for the tightly-packed zoom and history clusters. */
function StepButton({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}): JSX.Element {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="p-1 text-muted-foreground transition-colors hover:text-foreground disabled:text-muted-foreground/30 disabled:hover:text-muted-foreground/30"
    >
      {children}
    </button>
  );
}

/**
 * Autosave state. Silent when everything is fine — a permanent "saved" badge is
 * noise — but a failure is loud and stays up, because the whole point of this
 * ticket is that a write which did not happen must never pass unnoticed.
 */
function SaveIndicator(): JSX.Element | null {
  const { state, error } = useSaveStatus();

  if (state === "failed") {
    return (
      <div
        role="alert"
        title={error ?? undefined}
        className="flex h-10 shrink-0 items-center gap-1.5 rounded-lg bg-destructive/15 px-2.5 text-xs font-medium text-destructive"
      >
        <AlertTriangle size={16} className="shrink-0" />
        <span className="hidden @lg/wrapper:inline">Not saved</span>
      </div>
    );
  }
  if (state === "saving") {
    return (
      <div className="flex h-10 shrink-0 items-center gap-1.5 px-2 text-xs text-muted-foreground">
        <CloudOff size={16} className="shrink-0 opacity-60" />
        <span className="hidden @lg/wrapper:inline">Saving…</span>
      </div>
    );
  }
  if (state === "saved") {
    return (
      <div className="flex h-10 shrink-0 items-center gap-1.5 px-2 text-xs text-muted-foreground">
        <Check size={16} className="shrink-0 opacity-60" />
        <span className="hidden @lg/wrapper:inline">Saved</span>
      </div>
    );
  }
  return null;
}

function ManagementBar({ onOpen }: { onOpen: () => void }): JSX.Element {
  const bundle = useBundle();
  const tool = useEditorStore((s) => s.activeTool);
  const canUndo = useEditorStore((s) => s.canUndo);
  const canRedo = useEditorStore((s) => s.canRedo);
  const labelsVisible = useEditorStore((s) => s.labelsVisible);
  const api = React.useCallback(() => bundle.store.getState(), [bundle]);

  // The camera lives outside React and never bumps `rev`. It pushes now rather
  // than being polled (T2.12), but a pinch fires every frame — so reads are
  // coalesced onto one animation frame and `setState` only runs when the
  // displayed integer actually moves. Panning changes nothing here, so it costs
  // no render at all.
  const [zoomPct, setZoomPct] = React.useState(() => Math.round(bundle.camera.state.zoom * 100));
  React.useEffect(() => {
    let frame = 0;
    const read = (): void => {
      frame = 0;
      setZoomPct(Math.round(bundle.camera.state.zoom * 100));
    };
    const unsubscribe = bundle.camera.subscribe(() => {
      if (!frame) frame = requestAnimationFrame(read);
    });
    read();
    return () => {
      unsubscribe();
      if (frame) cancelAnimationFrame(frame);
    };
  }, [bundle]);

  const zoom = React.useCallback(
    (factor: number) => {
      bundle.camera.zoomBy(factor);
      bundle.onDirty?.();
    },
    [bundle],
  );

  return (
    <div className="@container/wrapper flex w-full items-center gap-3 border-b border-border bg-surface px-3 py-2">
      <div className="shrink-0 text-sm font-bold tracking-tight">
        Seatmap<span className="text-primary">Pro</span>
      </div>

      <div className="flex min-w-0 flex-1 justify-center">
        <div className="flex w-fit flex-col @xl/wrapper:flex-row items-center gap-y-2 rounded-2xl border border-border bg-background p-2 shadow-lg">
          <div className="mx-auto flex flex-col @lg/wrapper:flex-row shrink-0 items-center">
            <div className="flex h-10 items-center">
              <StepButton label="Zoom out" onClick={() => zoom(1 / 1.2)}>
                <ZoomOut size={20} />
              </StepButton>
              <div className="mx-2 flex w-[62px] items-center justify-center text-sm tabular-nums">
                <SlidingNumber className="text-foreground" number={zoomPct} />
                <span className="text-muted-foreground">%</span>
              </div>
              <StepButton label="Zoom in" onClick={() => zoom(1.2)}>
                <ZoomIn size={20} />
              </StepButton>
            </div>

            <div className="mx-3 h-6 w-px rounded-full bg-border hidden @lg/wrapper:block" />

            <div className="flex h-10 items-center">
              <StepButton label="Undo" disabled={!canUndo} onClick={() => api().undo()}>
                <Undo2 size={20} />
              </StepButton>
              <StepButton label="Redo" disabled={!canRedo} onClick={() => api().redo()}>
                <Redo2 size={20} />
              </StepButton>
            </div>

            <div className="mx-3 h-6 w-px rounded-full bg-border hidden @lg/wrapper:block" />

            <motion.div
              layout
              layoutRoot
              className="mx-auto flex flex-wrap space-x-2 sm:flex-nowrap"
            >
              {TOOLS.map((t) => (
                <BarButton
                  key={t.id}
                  label={t.label}
                  active={tool === t.id}
                  onClick={() => api().setTool(t.id)}
                >
                  {t.icon}
                </BarButton>
              ))}

              <BarButton label="Fit" onClick={() => bundle.requestFit?.()}>
                <Maximize size={20} className="shrink-0" />
              </BarButton>
              <BarButton label="Labels" active={labelsVisible} onClick={() => api().toggleLabels()}>
                <Tag size={20} className="shrink-0" />
              </BarButton>
              <BarButton label="Preview" onClick={() => navigate("preview")}>
                <Eye size={20} className="shrink-0" />
              </BarButton>
              <BarButton label="Pricing" onClick={() => navigate("pricing")}>
                <Tags size={20} className="shrink-0" />
              </BarButton>
              <BarButton label="Import" onClick={onOpen}>
                <Upload size={20} className="shrink-0" />
              </BarButton>
              <BarButton label="Clear" tone="danger" onClick={() => bundle.events.emit("clear")}>
                <Trash2 size={20} className="shrink-0" />
              </BarButton>
            </motion.div>
          </div>

          <SaveIndicator />

          <div className="mx-3 hidden h-6 w-px rounded-full bg-border @xl/wrapper:block" />

          <motion.button
            type="button"
            whileTap={{ scale: 0.975 }}
            onClick={() => downloadJSON(api().exportJSON())}
            className="flex h-10 w-full cursor-pointer items-center justify-center rounded-lg bg-primary px-3 py-2 text-sm text-primary-foreground transition-colors duration-300 hover:bg-primary/85 @xl/wrapper:w-auto"
          >
            <Download size={16} className="mr-1.5 shrink-0" />
            <span>Export JSON</span>
            <div className="mx-3 h-5 w-px rounded-full bg-white/40" />
            <div className="-mr-1 flex items-center gap-1 rounded-md bg-white/20 px-1.5 py-0.5">
              <Command size={14} />S
            </div>
          </motion.button>
        </div>
      </div>
    </div>
  );
}

export { ManagementBar };
