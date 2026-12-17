import type { HTMLAttributes } from "react";
import { cn } from "./cn";

export type BadgeVariant = "default" | "brand" | "success" | "warning" | "danger" | "information" | "outline";

const variants: Record<BadgeVariant, string> = {
  default: "bg-[var(--color-neutral-subtle)] text-[var(--color-neutral)]",
  brand: "bg-[var(--color-brand-subtle)] text-[var(--color-brand-strong)]",
  success: "bg-[var(--color-success-subtle)] text-[var(--color-success)]",
  warning: "bg-[var(--color-warning-subtle)] text-[var(--color-warning)]",
  danger: "bg-[var(--color-danger-subtle)] text-[var(--color-danger)]",
  information: "bg-[var(--color-information-subtle)] text-[var(--color-information)]",
  outline: "border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-secondary)]",
};

export function Badge({ variant = "default", className, ...props }: HTMLAttributes<HTMLSpanElement> & { variant?: BadgeVariant }) {
  return <span className={cn("inline-flex min-h-[var(--space-6)] items-center rounded-[var(--radius-small)] px-[var(--space-2)] py-[var(--space-1)] text-[length:var(--type-xs)] font-semibold leading-none", variants[variant], className)} {...props} />;
}
