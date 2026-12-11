import * as SeparatorPrimitive from "@radix-ui/react-separator";
import { cn } from "../../lib/utils";

export function Separator({
  className,
  orientation = "vertical",
}: {
  className?: string;
  orientation?: "horizontal" | "vertical";
}): JSX.Element {
  return (
    <SeparatorPrimitive.Root
      orientation={orientation}
      className={cn(
        "shrink-0 bg-border",
        orientation === "vertical" ? "h-5 w-px" : "h-px w-full",
        className,
      )}
    />
  );
}
