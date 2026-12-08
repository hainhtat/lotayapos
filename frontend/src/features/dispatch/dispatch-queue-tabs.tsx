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
  return <nav aria-label={t("dispatchWorkQueues")} className="mt-5 flex flex-wrap gap-2">
    {queues.map(([value, label]) => <button
      key={value}
      type="button"
      aria-pressed={activeQueue === value}
      onClick={() => onChange(value)}
      className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 ${activeQueue === value ? "bg-sky-700 text-white shadow-sm" : "bg-white text-slate-600 hover:bg-slate-50 dark:bg-white/5 dark:text-slate-200 dark:hover:bg-white/10"}`}
      aria-label={`${t(label)}${activeQueue === value && activeCount !== undefined ? ` ${activeCount}` : value === "overdue" && overdueCount !== undefined ? ` ${overdueCount}` : ""}`}
    >{t(label)}{(activeQueue === value && activeCount !== undefined || value === "overdue" && overdueCount !== undefined) && <span className={`rounded-full px-1.5 py-0.5 text-[11px] tabular-nums ${activeQueue === value ? "bg-white/20 text-white" : "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200"}`}>{activeQueue === value ? activeCount : overdueCount}</span>}</button>)}
  </nav>;
}
