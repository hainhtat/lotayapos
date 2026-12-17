import { Download, PackageOpen, RefreshCw } from "lucide-react";
import { emptyDispatchFilters } from "@/lib/dispatch-filters";
import { DispatchQueueTabs } from "./dispatch-queue-tabs";
import { DispatchQueuePanel } from "./dispatch-queue-panel";
import { DispatchDialogs } from "./dispatch-dialogs";
import { Button } from "@/components/ui/button";
import type { useDispatchController } from "./use-dispatch-controller";

const emptyFilters = emptyDispatchFilters;

export function DispatchWorkspaceView({ model, workspace = "dispatch" }: { model: ReturnType<typeof useDispatchController>; workspace?: "dispatch" | "returns" }) {
  const { t, searchParams, setSearchParams, filters, setFilters, setPage, setSelected, canDispatchEdit, openManifestModal, parcels, overdueUnsent, batches, masters, reasons } = model;
  return (
    <div className="mx-auto max-w-[1600px]">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          {workspace === "dispatch" && <span aria-hidden="true" className="grid size-11 shrink-0 place-items-center rounded-xl bg-[var(--color-accent-lavender-subtle)] text-[var(--color-accent-lavender)] ring-1 ring-inset ring-[var(--color-accent-lavender)]/15"><PackageOpen size={20} strokeWidth={1.9}/></span>}
          <div className="min-w-0">
          <h1 className="font-display text-2xl font-bold tracking-tight text-[var(--color-text-primary)] sm:text-3xl">{t(workspace === "returns" ? "returnToOsWorkspace" : "dispatchQueue")}</h1>
          {workspace === "returns" && <p className="mt-1 max-w-2xl text-sm leading-6 text-[var(--color-text-secondary)]">{t("returnToOsWorkspaceDescription")}</p>}
          </div>
        </div>
        <div className="flex w-full items-center gap-2 sm:w-auto">
        {workspace === "dispatch" && canDispatchEdit && <Button type="button" variant="dark" size="default" onClick={openManifestModal} className="flex-1 sm:flex-none"><Download aria-hidden="true"/>{t("downloadManifest")}</Button>}
        <Button
          type="button"
          variant="outlined"
          size="default"
          onClick={() => {
            void parcels.refetch();
            void batches.refetch();
            void overdueUnsent.refetch();
            void masters.refetch();
            void reasons.refetch();
          }}
          className="flex-1 sm:flex-none"
        >
          <RefreshCw size={14} />
          {t("refresh")}
        </Button>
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

      <DispatchQueuePanel model={model} />
      <DispatchDialogs model={model} />
    </div>
  );
}
