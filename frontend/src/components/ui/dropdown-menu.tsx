import { ChevronDown } from "lucide-react";
import { useRef, type ReactNode } from "react";
import { cn } from "./cn";

export interface DropdownMenuItem {
  id: string;
  label: string;
  href?: string;
  disabled?: boolean;
  onSelect?: () => void;
  icon?: ReactNode;
}

/** Native disclosure with ordinary links/buttons; intentionally avoids a partial ARIA menu implementation. */
export function DropdownMenu({ label, items, className }: { label: string; items: DropdownMenuItem[]; className?: string }) {
  const detailsRef = useRef<HTMLDetailsElement>(null);
  return <details ref={detailsRef} className={cn("group relative inline-block", className)}>
    <summary className="inline-flex min-h-[var(--control-height-touch)] cursor-pointer list-none items-center gap-[var(--space-2)] rounded-[var(--radius-large)] border border-[var(--color-border)] bg-[var(--color-surface)] px-[var(--space-3)] text-[length:var(--type-sm)] font-semibold text-[var(--color-text-secondary)] outline-none hover:bg-[var(--color-surface-raised)] focus-visible:ring-2 focus-visible:ring-[var(--color-focus)] lg:min-h-[var(--control-height-default)]">
      {label}<ChevronDown aria-hidden="true" size={15} className="transition-transform duration-[var(--motion-duration-quick)] ease-[var(--motion-easing-standard)] group-open:rotate-180" />
    </summary>
    <div className="absolute right-0 z-20 mt-[var(--space-1)] min-w-48 rounded-[var(--radius-large)] border border-[var(--color-border)] bg-[var(--color-surface)] p-[var(--space-1)] shadow-[var(--shadow-popover)]">
      <ul className="list-none p-0">
        {items.map((item) => <li key={item.id}>
          {item.href ? <a href={item.href} aria-disabled={item.disabled || undefined} tabIndex={item.disabled ? -1 : undefined} onClick={(event) => { if (item.disabled) event.preventDefault(); else detailsRef.current?.removeAttribute("open"); }} className={cn("flex min-h-10 items-center gap-[var(--space-2)] rounded-md px-[var(--space-2)] text-[length:var(--type-sm)] text-[var(--color-text-primary)] hover:bg-[var(--color-surface-raised)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--color-focus)]", item.disabled && "cursor-not-allowed opacity-50")}>
            {item.icon}<span>{item.label}</span>
          </a> : <button type="button" disabled={item.disabled} onClick={() => { item.onSelect?.(); detailsRef.current?.removeAttribute("open"); }} className="flex min-h-10 w-full items-center gap-[var(--space-2)] rounded-md px-[var(--space-2)] text-left text-[length:var(--type-sm)] text-[var(--color-text-primary)] hover:bg-[var(--color-surface-raised)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--color-focus)] disabled:cursor-not-allowed disabled:opacity-50">
            {item.icon}<span>{item.label}</span>
          </button>}
        </li>)}
      </ul>
    </div>
  </details>;
}
