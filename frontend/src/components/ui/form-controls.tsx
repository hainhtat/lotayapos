import { cloneElement, forwardRef, isValidElement, type InputHTMLAttributes, type ReactElement, type SelectHTMLAttributes } from "react";
import { Search } from "lucide-react";
import { cn } from "./cn";
import { Input, Select } from "./input";

type FieldChildProps = { id?: string; "aria-describedby"?: string; "aria-invalid"?: boolean };

export function FormField({ id, label, hint, error, children, className }: { id: string; label: string; hint?: string; error?: string; children: ReactElement; className?: string }) {
  const descriptionId = `${id}-description`;
  const control = isValidElement(children) ? cloneElement(children as ReactElement<FieldChildProps>, (() => {
    const childProps = (children as ReactElement<FieldChildProps>).props;
    const describedBy = [childProps["aria-describedby"], hint ? descriptionId : undefined, error ? `${id}-error` : undefined].filter(Boolean).join(" ") || undefined;
    return {
      id,
      "aria-describedby": describedBy,
      "aria-invalid": error ? true : childProps["aria-invalid"],
    };
  })()) : children;
  return <div className={cn("min-w-0 space-y-[var(--space-1)]", className)}>
    <label htmlFor={id} className="form-label">{label}</label>
    {control}
    {hint && <p id={descriptionId} className="form-helper">{hint}</p>}
    {error && <p id={`${id}-error`} className="form-error">{error}</p>}
  </div>;
}

export const SearchInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => <Input ref={ref} type="search" leadingIcon={<Search aria-hidden="true" size={16} />} className={className} {...props} />,
);
SearchInput.displayName = "SearchInput";

export const DateInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => <Input ref={ref} type="date" className={className} {...props} />,
);
DateInput.displayName = "DateInput";

export const Checkbox = forwardRef<HTMLInputElement, Omit<InputHTMLAttributes<HTMLInputElement>, "type">>(
  ({ className, ...props }, ref) => <input ref={ref} type="checkbox" className={cn("size-4 shrink-0 rounded border-[var(--color-border)] accent-[var(--color-brand-strong)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus)]", className)} {...props} />,
);
Checkbox.displayName = "Checkbox";

export const Radio = forwardRef<HTMLInputElement, Omit<InputHTMLAttributes<HTMLInputElement>, "type">>(
  ({ className, ...props }, ref) => <input ref={ref} type="radio" className={cn("size-4 shrink-0 accent-[var(--color-brand-strong)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus)]", className)} {...props} />,
);
Radio.displayName = "Radio";

export const Switch = forwardRef<HTMLInputElement, Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "role">>(
  ({ className, disabled, ...props }, ref) => <label className="relative inline-flex min-h-11 min-w-11 cursor-pointer items-center rounded-full focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[var(--color-focus)] has-[:disabled]:cursor-not-allowed">
    <input ref={ref} type="checkbox" role="switch" disabled={disabled} className={cn("peer absolute inset-0 z-10 size-full cursor-pointer opacity-0 disabled:cursor-not-allowed forced-colors:opacity-100", className)} {...props} />
    <span aria-hidden="true" className={cn("relative mx-1 h-6 w-10 rounded-full border border-[var(--color-border)] bg-[var(--color-surface-raised)] transition-colors duration-[var(--motion-duration-standard)] ease-[var(--motion-easing-standard)] before:absolute before:left-0.5 before:top-0.5 before:size-5 before:rounded-full before:bg-[var(--color-text-secondary)] before:shadow-sm before:transition-transform before:duration-[var(--motion-duration-standard)] peer-checked:border-[var(--color-brand-strong)] peer-checked:bg-[var(--color-brand-strong)] peer-checked:before:translate-x-4 peer-checked:before:bg-white peer-disabled:opacity-50 forced-colors:peer-checked:bg-[Highlight] forced-colors:before:bg-[CanvasText]")} />
  </label>,
);
Switch.displayName = "Switch";

export interface MultiSelectOption { value: string; label: string; disabled?: boolean; }

export const MultiSelect = forwardRef<HTMLSelectElement, Omit<SelectHTMLAttributes<HTMLSelectElement>, "multiple"> & { options: MultiSelectOption[]; visibleRows?: number }>(
  ({ options, visibleRows = 4, className, ...props }, ref) => <Select ref={ref} multiple size={visibleRows} className={cn("h-auto min-h-24 py-[var(--space-2)]", className)} {...props}>
    {options.map((option) => <option key={option.value} value={option.value} disabled={option.disabled}>{option.label}</option>)}
  </Select>,
);
MultiSelect.displayName = "MultiSelect";
