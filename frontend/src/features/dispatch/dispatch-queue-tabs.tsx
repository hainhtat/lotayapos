import { useTranslation } from "react-i18next";

const queues = [
  ["", "all"],
  ["to-assign", "queueToAssign"],
  ["with-riders", "queueWithRiders"],
  ["rescheduled", "queueRescheduled"],
  ["return-to-os", "queueReturnToOs"],
  ["overdue", "queueOverdue"],
] as const;

export function DispatchQueueTabs({ activeQueue, onChange, activeCount, overdueCount }: { activeQueue: string; onChange: (queue: string) => void; activeCount?: number; overdueCount?: number }) {
  const { t } = useTranslation();
  return <nav aria-label={t("dispatchWorkQueues")} className="-mx-4 mt-2 overflow-x-auto px-4 pb-0.5 [scrollbar-width:thin] sm:mx-0 sm:px-0">
    <div className="flex min-w-max gap-1 rounded-xl bg-[var(--color-surface-raised)] p-1 ring-1 ring-inset ring-[var(--color-border)]/70">
    {queues.map(([value, label]) => <button
      key={value}
      type="button"
      aria-pressed={activeQueue === value}
      onClick={() => onChange(value)}
      className={`relative inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent px-3 text-xs leading-none transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus)] ${activeQueue === value ? "bg-[var(--color-surface)] font-semibold text-[var(--color-text-primary)] shadow-sm shadow-slate-900/[0.04] after:absolute after:inset-x-3 after:bottom-0.5 after:h-0.5 after:rounded-full after:bg-[var(--color-brand-strong)]" : "bg-transparent font-medium text-[var(--color-text-secondary)] hover:bg-[var(--color-surface)]/70 hover:text-[var(--color-text-primary)]"}`}
      aria-label={`${t(label)}${activeQueue === value && activeCount !== undefined ? ` ${activeCount}` : value === "overdue" && overdueCount !== undefined ? ` ${overdueCount}` : ""}`}
    >{t(label)}{(activeQueue === value && activeCount !== undefined || value === "overdue" && overdueCount !== undefined) && <span className={`inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1 text-center text-[10px] font-semibold leading-none tabular-nums ${activeQueue === value ? "bg-[var(--color-brand-subtle)] text-[var(--color-brand-strong)]" : "bg-[var(--color-warning-subtle)] text-[var(--color-warning)]"}`}>{activeQueue === value ? activeCount : overdueCount}</span>}</button>)}
    </div>
  </nav>;
}
