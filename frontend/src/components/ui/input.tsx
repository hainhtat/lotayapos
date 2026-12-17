import { forwardRef, type ReactNode } from "react";
import { cn } from "./cn";

/** Shared form-control styling. The compact modifier is intended for dense desktop toolbars. */
export const inputClassName = "block h-[var(--control-height-touch)] min-h-[var(--control-height-touch)] w-full rounded-[var(--radius-large)] border border-[var(--color-border)] bg-[var(--color-surface)] px-[var(--space-3)] py-[var(--space-2)] text-[length:var(--type-sm)] leading-[var(--line-height-normal)] text-[var(--color-text-primary)] shadow-sm shadow-slate-900/[0.025] outline-none transition-[border-color,box-shadow,background-color] placeholder:text-[var(--color-text-muted)] hover:border-[var(--color-brand)]/45 focus-visible:border-[var(--color-focus)] focus-visible:ring-2 focus-visible:ring-[color-mix(in_srgb,var(--color-focus)_20%,transparent)] disabled:cursor-not-allowed disabled:opacity-60 aria-invalid:border-[var(--color-danger)] aria-invalid:focus-visible:ring-[color-mix(in_srgb,var(--color-danger)_20%,transparent)] lg:h-[var(--control-height-default)] lg:min-h-[var(--control-height-default)]";

type InputProps = React.InputHTMLAttributes<HTMLInputElement> & { leadingIcon?: ReactNode };

export const Input = forwardRef<HTMLInputElement, InputProps>(
  ({ className, leadingIcon, ...props }, ref) => leadingIcon ? <span className="relative block">
    <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-[var(--color-text-muted)]">{leadingIcon}</span>
    <input ref={ref} className={cn(inputClassName, "pl-9", className)} {...props} />
  </span> : <input ref={ref} className={cn(inputClassName, className)} {...props} />,
);
Input.displayName = "Input";

export const Select = forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(
  ({ className, ...props }, ref) => <select ref={ref} className={cn(inputClassName, "pr-[var(--space-10)]", className)} {...props} />,
);
Select.displayName = "Select";

export const Textarea = forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(
  ({ className, ...props }, ref) => <textarea ref={ref} className={cn(inputClassName, "h-auto min-h-24 resize-y", className)} {...props} />,
);
Textarea.displayName = "Textarea";
