import { useRef, type KeyboardEvent } from "react";
import { cn } from "./cn";

export interface TabItem {
  id: string;
  label: string;
  badge?: string | number;
  disabled?: boolean;
}

export function Tabs({ id, label, items, value, onValueChange, className }: { id: string; label: string; items: TabItem[]; value: string; onValueChange: (value: string) => void; className?: string }) {
  const tabRefs = useRef(new Map<string, HTMLButtonElement>());
  const focusTab = (nextId: string) => {
    onValueChange(nextId);
    tabRefs.current.get(nextId)?.focus();
  };
  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let nextIndex: number | undefined;
    if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = items.length - 1;
    else if (event.key === "ArrowRight") nextIndex = (index + 1) % items.length;
    else if (event.key === "ArrowLeft") nextIndex = (index - 1 + items.length) % items.length;
    if (nextIndex === undefined) return;
    event.preventDefault();
    const direction = event.key === "ArrowLeft" || event.key === "End" ? -1 : 1;
    for (let offset = 0; offset < items.length; offset += 1) {
      const candidateIndex = (nextIndex + direction * offset + items.length * 2) % items.length;
      const candidate = items[candidateIndex];
      if (!candidate.disabled) {
        focusTab(candidate.id);
        return;
      }
    }
  };
  return <div id={id} role="tablist" aria-label={label} className={cn("flex max-w-full gap-1 overflow-x-auto rounded-xl bg-[var(--color-surface-raised)] p-1", className)}>
    {items.map((item, index) => <button key={item.id} ref={(element) => { if (element) tabRefs.current.set(item.id, element); else tabRefs.current.delete(item.id); }} id={`${id}-tab-${item.id}`} type="button" role="tab" tabIndex={value === item.id ? 0 : -1} aria-selected={value === item.id} aria-controls={`${id}-panel-${item.id}`} disabled={item.disabled} onClick={() => onValueChange(item.id)} onKeyDown={(event) => handleKeyDown(event, index)} className={cn("inline-flex min-h-9 shrink-0 items-center gap-2 rounded-lg px-3 text-sm font-semibold outline-none transition-colors duration-[var(--motion-duration-standard)] ease-[var(--motion-easing-standard)] focus-visible:ring-2 focus-visible:ring-[var(--color-focus)] disabled:cursor-not-allowed disabled:opacity-50", value === item.id ? "bg-[var(--color-surface)] text-[var(--color-brand-strong)] shadow-sm" : "text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]")}>
      {item.label}{item.badge != null && <span className="rounded-md bg-[var(--color-brand-subtle)] px-1.5 py-0.5 text-[11px] text-[var(--color-brand-strong)]">{item.badge}</span>}
    </button>)}
  </div>;
}
