import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "./cn";

/** Consistent wrapping group for related button actions. */
export function ButtonGroup({ children, className, "aria-label": ariaLabel, ...props }: HTMLAttributes<HTMLDivElement> & { children: ReactNode }) {
  return <div role="group" aria-label={ariaLabel} className={cn("flex min-w-0 flex-wrap items-center gap-[var(--space-2)]", className)} {...props}>{children}</div>;
}
