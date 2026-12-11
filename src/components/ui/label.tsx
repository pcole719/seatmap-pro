import type { LabelHTMLAttributes, ReactNode } from "react";
import { cn } from "../../lib/utils";

export function Field({
  label,
  children,
  className,
}: {
  label: string;
  children: ReactNode;
  className?: string;
}): JSX.Element {
  return (
    <label className={cn("mb-2 flex flex-col gap-1", className)}>
      <span className="text-[11px] text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}

export function SectionTitle({
  children,
  className,
  ...p
}: LabelHTMLAttributes<HTMLDivElement> & { children: ReactNode }): JSX.Element {
  return (
    <div
      className={cn(
        "mt-4 mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground first:mt-0",
        className,
      )}
      {...p}
    >
      {children}
    </div>
  );
}
