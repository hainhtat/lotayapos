import { Download, RefreshCw } from "lucide-react";
import { emptyDispatchFilters } from "@/lib/dispatch-filters";
import { DispatchQueueTabs } from "./dispatch-queue-tabs";
import { DispatchQueuePanel } from "./dispatch-queue-panel";
import { DispatchDialogs } from "./dispatch-dialogs";
const emptyFilters=emptyDispatchFilters;
const control = "inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 outline-none transition-colors hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 disabled:cursor-not-allowed disabled:opacity-45 dark:border-white/10 dark:bg-[#121416] dark:text-slate-100 dark:hover:bg-white/10";
import type { useDispatchController } from "./use-dispatch-controller";

export function DispatchWorkspaceView({ model, workspace = "dispatch" }: { model: ReturnType<typeof useDispatchController>; workspace?: "dispatch" | "returns" }) {
  const { t, searchParams, setSearchParams, filters, setFilters, setPage, setSelected, canDispatchEdit, openManifestModal, parcels, overdueUnsent, batches, masters, reasons } = model;
  return (
    <div className="mx-auto max-w-[1600px]">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-bold">{t(workspace === "returns" ? "returnToOsWorkspace" : "dispatchQueue")}</h1>
          <p className="mt-1 text-sm text-slate-500">{t(workspace === "returns" ? "returnToOsWorkspaceDescription" : "dispatchQueueDescription")}</p>
        </div>
        <div className="flex items-center gap-2">
        {workspace === "dispatch" && canDispatchEdit && <button type="button" onClick={openManifestModal} className={control}><Download size={15}/>{t("downloadManifest")}</button>}
        <button
          type="button"
          onClick={() => {
            void parcels.refetch();
            void batches.refetch();
            void overdueUnsent.refetch();
            void masters.refetch();
            void reasons.refetch();
          }}
          className={control}
        >
          <RefreshCw size={14} />
          {t("refresh")}
        </button>
        </div>
      </div>

      {workspace === "dispatch" && <DispatchQueueTabs activeQueue={filters.queue} activeCount={parcels.data?.pagination?.total} overdueCount={overdueUnsent.data?.total} onChange={(value) => {
        setPage(1); setSelected([]);
        const next = { ...filters, queue: value };
        setFilters(next);
        const params = new URLSearchParams(searchParams);
        (Object.keys(emptyFilters) as Array<keyof typeof emptyFilters>).forEach((key) => next[key] ? params.set(key, next[key]) : params.delete(key));
        setSearchParams(params, { replace: true });
      }} />}


      {(overdueUnsent.data?.total ?? 0) > 0 && (
        <section className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-900/60 dark:bg-amber-950/30">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display font-bold text-amber-900 dark:text-amber-100">{t("overdueUnsentTitle")}</h2>
              <p className="mt-1 text-sm text-amber-800 dark:text-amber-200">{t("overdueUnsentDescription", { count: overdueUnsent.data?.total ?? 0 })}</p>
            </div>
            <button type="button" onClick={() => { setPage(1); setSelected([]); const next = { ...filters, queue: "overdue" }; setFilters(next); const params = new URLSearchParams(searchParams); (Object.keys(emptyFilters) as Array<keyof typeof emptyFilters>).forEach((key) => next[key] ? params.set(key, next[key]) : params.delete(key)); setSearchParams(params, { replace: true }); }} className="rounded-lg bg-amber-700 px-3 py-2 text-xs font-bold text-white">
              {t("showOverdueUnsent")}
            </button>
          </div>
        </section>
      )}

      <DispatchQueuePanel model={model} />
      <DispatchDialogs model={model} />
    </div>
  );
}
