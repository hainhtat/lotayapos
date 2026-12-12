import { forwardRef } from "react";
import { cn } from "./cn";

export type ButtonVariant = "primary" | "dark" | "secondary" | "outlined" | "ghost" | "danger" | "icon";
export type ButtonSize = "compact" | "default" | "large" | "icon" | "compactIcon";

export type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
};

const variants: Record<ButtonVariant, string> = {
  primary: "border border-transparent bg-[var(--color-action-primary)] text-[var(--color-action-primary-text)] hover:bg-[var(--color-action-primary-hover)] active:translate-y-px",
  dark: "border border-transparent bg-[var(--color-charcoal)] text-white hover:bg-[var(--color-near-black)] active:translate-y-px",
  secondary: "border border-[var(--color-border)] bg-[var(--color-surface-raised)] text-[var(--color-text-primary)] hover:bg-[var(--color-surface)]",
  outlined: "border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-secondary)] shadow-sm shadow-slate-900/[0.025] hover:border-[var(--color-accent-lavender)]/40 hover:bg-[var(--color-accent-lavender-subtle)]/55 hover:text-[var(--color-text-primary)]",
  ghost: "border border-transparent bg-transparent text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-raised)] hover:text-[var(--color-text-primary)]",
  danger: "border border-[var(--color-danger)]/30 bg-[var(--color-danger-subtle)] text-[var(--color-danger)] hover:border-[var(--color-danger)]/50 hover:bg-[var(--color-danger)]/10",
  icon: "border border-transparent bg-transparent p-0 text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-raised)] hover:text-[var(--color-text-primary)] [&>svg]:size-4",
};

const sizes: Record<ButtonSize, string> = {
  compact: "h-[var(--control-height-large)] min-h-[var(--control-height-large)] gap-1.5 rounded-[var(--radius-large)] px-[var(--space-3)] text-[length:var(--type-xs)] lg:h-[var(--control-height-compact)] lg:min-h-[var(--control-height-compact)] lg:px-[var(--space-2)]",
  default: "h-[var(--control-height-large)] min-h-[var(--control-height-large)] gap-2 rounded-[var(--radius-large)] px-[var(--space-4)] text-[length:var(--type-sm)] lg:h-[var(--control-height-default)] lg:min-h-[var(--control-height-default)]",
  large: "h-[var(--control-height-large)] min-h-[var(--control-height-large)] gap-2 rounded-[var(--radius-large)] px-[var(--space-4)] text-[length:var(--type-sm)]",
  icon: "size-[var(--control-height-large)] min-h-[var(--control-height-large)] rounded-[var(--radius-large)] p-0 sm:size-[var(--control-size-icon)] sm:min-h-[var(--control-size-icon)]",
  compactIcon: "size-[var(--control-height-large)] min-h-[var(--control-height-large)] rounded-[var(--radius-medium)] p-0 lg:size-[var(--control-size-icon-compact)] lg:min-h-[var(--control-size-icon-compact)]",
};

/** Shared Lotaya button with consistent variants and responsive touch sizing. */
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ variant = "secondary", size = "default", className, ...props }, ref) => (
    <button
      ref={ref}
      className={cn(
    "inline-flex shrink-0 items-center justify-center whitespace-nowrap font-semibold leading-[var(--line-height-tight)] transition-[background-color,border-color,color,box-shadow,transform] duration-[var(--motion-duration-standard)] ease-[var(--motion-easing-standard)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus)] disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none [&>svg]:size-4",
        variants[variant],
        sizes[size],
        className,
      )}
      {...props}
    />
  ),
);
Button.displayName = "Button";
