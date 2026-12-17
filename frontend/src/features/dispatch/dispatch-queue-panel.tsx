import { useEffect, useRef, useState } from "react";
import { AlertCircle, Check, Link2, LoaderCircle, PackageOpen, RefreshCw, Search, SlidersHorizontal, UserPlus, X } from "lucide-react";
import { emptyDispatchFilters as emptyFilters, type DispatchFilters as Filters } from "@/lib/dispatch-filters";
import { DispatchTable } from "./dispatch-table";
import { LinkSuggestionsPanel } from "./link-suggestions-panel";
import type { useDispatchController } from "./use-dispatch-controller";
import { formCheck, formControl, formLabel } from "@/lib/form-control-styles";
import { Button } from "@/components/ui/button";
import { canConfirmPhysicalReturnSelection, canConfirmPhysicalReturnsForRole } from "./physical-return-eligibility";
import { TownshipMultiSelect } from "./township-multi-select";

const ALL_STATUSES = ["CREATED", "PICKED_UP", "ASSIGNED", "OUT_FOR_DELIVERY", "DELIVERED", "PARTIAL", "FAILED", "REJECTED", "PENDING_RETURN", "RETURNED"] as const;
const ADVANCED_FILTER_KEYS = ["from", "to", "batchId", "shopId", "assignmentStatus", "townshipIds", "township", "showCompleted"] as const;
type AdvancedFilterDraft = Pick<Filters, (typeof ADVANCED_FILTER_KEYS)[number]>;
const control = formControl.responsiveCompact;
const advancedFilterDraftFrom = (filters: Filters): AdvancedFilterDraft => ({
  from: filters.from,
  to: filters.to,
  batchId: filters.batchId,
  shopId: filters.shopId,
  assignmentStatus: filters.assignmentStatus,
  townshipIds: filters.townshipIds,
  township: filters.township,
  showCompleted: filters.showCompleted,
});
function statusLabel(t: (key: string) => string, status: string) {
  if (status === "ASSIGNED") return t("assignedAwaitingHandover");
  if (status === "OUT_FOR_DELIVERY") return t("outForDeliveryWithRider");
  return status.replaceAll("_", " ");
}
export function DispatchQueuePanel({ model }: { model: ReturnType<typeof useDispatchController> }) {
  const { t, i18n, user, searchParams, setSearchParams, canDispatchEdit, filters, setFilters, page, setPage, selected, setSelected, bulkActionsPending, riderId, setRiderId, setUnlinkingGroupId, setReturnOpen, setBulkRiderId, bulkRiderId, bulkStatus, setBulkStatus, bulkReasonCode, setBulkReasonCode, bulkOverrideNote, setBulkOverrideNote, setBulkDeliveryChoice, setIncludeDeliveryFee, setPaidToOs, setEditing, setVoiding, setHistoryParcel, setCorrectingRider, setCorrectRiderId, setCorrectReason, setRescheduleOpen, message, parcels, masters, batches, townships, visible, pagination, reasonLabel, bulkReasons, reschedule, confirmReturns, assign, reassignOne, correctRider, updateStatus, savePaidToOs, selectedParcels, linkValidation, unlinkGroupId, link, openLinkModal, unlink, applyRiderBulk, applyStatusBulk, setFilter, selectedAssignmentEligible, allSelected, toggleAll, toggleOne, handleRiderChange, handleStatusChange, riders, isSearchTooShort, isSearchDebouncing } = model;
  const hasActiveFilter = Object.entries(filters).some(([key, value]) => key !== "queue" && key !== "sortBy" && key !== "sortDirection" && Boolean(value));
  const advancedFilterCount = ADVANCED_FILTER_KEYS.filter((key) => Boolean(filters[key])).length;
  const activeFilterCount = Object.entries(filters).filter(([key, value]) => key !== "queue" && key !== "sortBy" && key !== "sortDirection" && Boolean(value)).length;
  const canConfirmReturns = canConfirmPhysicalReturnsForRole(user?.role)
    && canConfirmPhysicalReturnSelection(selectedParcels, selected.length);
  const [advancedFiltersOpen, setAdvancedFiltersOpen] = useState(false);
  const [advancedFilterDraft, setAdvancedFilterDraft] = useState<AdvancedFilterDraft>(() => advancedFilterDraftFrom(filters));
  const selectedTownshipIds = advancedFilterDraft.townshipIds ? advancedFilterDraft.townshipIds.split(",").filter(Boolean) : [];
  const townshipOptions = (townships.data ?? []).map((township) => ({
    id: township.id,
    label: i18n.resolvedLanguage === "my" && township.nameMy
      ? township.nameMy
      : [township.district?.regionState?.nameEn, township.district?.nameEn, township.nameEn].filter(Boolean).join(" · "),
    searchText: [township.nameEn, township.nameMy, township.district?.nameEn, township.district?.regionState?.nameEn].filter(Boolean).join(" "),
  }));
  const townshipSelectStrings = {
    search: t("searchTownships"),
    selectAll: t("selectAllTownships"),
    clearAll: t("clearTownships"),
    selectedCount: (count: number) => t("selectedTownshipCount", { count }),
    loading: t("loadingTownships"),
    loadError: t("townshipLoadFailed"),
    noTownships: t("noTownshipsAvailable"),
    noMatches: t("noTownshipsMatch"),
    retry: t("retry"),
    remove: (township: string) => t("removeSelectedTownship", { township }),
  };
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState(() => typeof window !== "undefined" && window.innerWidth < 640);
  const filterDialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const handleResize = () => {
      const mobile = window.innerWidth < 640;
      if (!mobile) {
        if (filterDialogRef.current?.open) filterDialogRef.current.close();
        setFilterSheetOpen(false);
      }
      setIsMobileViewport(mobile);
    };
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);
  useEffect(() => {
    const dialog = filterDialogRef.current;
    if (!dialog) return;
    if (filterSheetOpen && !dialog.open) dialog.showModal();
    else if (!filterSheetOpen && dialog.open) dialog.close();
  }, [filterSheetOpen]);
  const closeFilterSheet = () => {
    setFilterSheetOpen(false);
    if (filterDialogRef.current?.open) filterDialogRef.current.close();
  };
  const clearAllFilters = () => {
    setPage(1);
    setFilters({ ...emptyFilters, queue: filters.queue });
    setAdvancedFilterDraft(advancedFilterDraftFrom({ ...emptyFilters, queue: filters.queue }));
    const next = new URLSearchParams(searchParams);
    (Object.keys(emptyFilters) as Array<keyof Filters>).forEach((key) => key === "queue" ? (filters.queue ? next.set(key, filters.queue) : next.delete(key)) : next.delete(key));
    setSearchParams(next, { replace: true });
  };
  const setAdvancedDraft = (key: keyof AdvancedFilterDraft, value: string) => {
    setAdvancedFilterDraft((current) => ({ ...current, [key]: value }));
  };
  const setTownshipIds = (ids: string[]) => {
    setAdvancedFilterDraft((current) => ({ ...current, townshipIds: ids.join(","), township: "" }));
  };
  const setQuickStatus = (value: string) => {
    setFilter("status", value);
    if (value === "DELIVERED" || value === "RETURNED") setAdvancedDraft("showCompleted", "true");
  };
  const applyAdvancedFilters = () => {
    const nextFilters: Filters = { ...filters, ...advancedFilterDraft };
    if (advancedFilterDraft.showCompleted !== "true" && (filters.status === "DELIVERED" || filters.status === "RETURNED")) nextFilters.status = "";
    setPage(1);
    setFilters(nextFilters);
    const next = new URLSearchParams(searchParams);
    for (const key of ADVANCED_FILTER_KEYS) {
      if (nextFilters[key]) next.set(key, nextFilters[key]);
      else next.delete(key);
    }
    if (!nextFilters.status) next.delete("status");
    setSearchParams(next, { replace: true });
    setAdvancedFiltersOpen(false);
    if (isMobileViewport) closeFilterSheet();
  };
  const clearAdvancedDraft = () => setAdvancedFilterDraft({ from: "", to: "", batchId: "", shopId: "", assignmentStatus: "", townshipIds: "", township: "", showCompleted: "" });
  const openAdvancedFilters = () => setAdvancedFiltersOpen(true);
  const removeFilterChip = (key: keyof Filters) => {
    if ((ADVANCED_FILTER_KEYS as readonly string[]).includes(key)) setAdvancedDraft(key as keyof AdvancedFilterDraft, "");
    setFilter(key, "");
  };
  const filterChip = (key: keyof Filters, label: string, value: string) => <span key={key} className="inline-flex max-w-full items-center gap-1 rounded-full border border-[var(--color-accent-lavender)]/15 bg-[var(--color-accent-lavender-subtle)] px-2.5 py-0.5 text-xs font-medium text-[var(--color-text-secondary)]">
    <span className="min-w-0 truncate"><span className="font-semibold text-[var(--color-text-muted)]">{label}:</span> {value}</span>
    <Button type="button" variant="icon" size="compactIcon" aria-label={t("clearFilter", { filter: label })} title={t("clearFilter", { filter: label })} onClick={() => removeFilterChip(key)} className="!size-6 !min-h-6 shrink-0 rounded-full"><X aria-hidden="true" size={13}/></Button>
  </span>;
  const sort = (key: string) => {
    const direction = filters.sortBy === key && filters.sortDirection !== "desc" ? "desc" : "asc";
    const next = { ...filters, sortBy: key, sortDirection: direction };
    setPage(1);
    setFilters(next);
    const params = new URLSearchParams(searchParams);
    params.set("sortBy", key);
    params.set("sortDirection", direction);
    setSearchParams(params, { replace: true });
  };
  return (
      <section className="mt-2 overflow-hidden rounded-2xl border border-[var(--color-border)]/80 bg-[var(--color-surface)] shadow-[var(--shadow-card)]">
        <div className="flex min-h-9 flex-wrap items-center justify-between gap-2 border-b border-[var(--color-border)]/70 bg-[var(--color-accent-lavender-subtle)]/65 px-3 py-1.5 leading-5 sm:px-4">
          <span className="text-xs font-medium text-[var(--color-text-secondary)]">
            {pagination
              ? t("showingOfTotal", { shown: visible.length, total: pagination.total })
              : `${visible.length} ${t("records")}`}
          </span>
          <div className="flex items-center gap-2">
            {activeFilterCount > 0 && <span className="text-xs font-medium text-[var(--color-text-muted)]">{t("activeFilterCount", { count: activeFilterCount })}</span>}
            <Button type="button" variant="ghost" size="compact" onClick={clearAllFilters} disabled={!hasActiveFilter} className="!min-h-7 px-2 text-xs disabled:hidden">{t("clearAll")}</Button>
          </div>
        </div>

        <div className="space-y-2.5 p-3 sm:p-4">
        <div className="grid items-end gap-2.5 sm:grid-cols-2 lg:grid-cols-[minmax(280px,1fr)_minmax(150px,176px)_minmax(150px,176px)_auto]">
          <label className={`${formLabel.compact} sm:col-span-2 lg:col-span-1`}>
            <span className="mb-1 hidden sm:block">{t("dispatchSearch")}</span>
            <span className="relative block"><Search size={16} aria-hidden="true" className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--color-text-muted)]"/><input aria-label={t("dispatchSearch")} value={filters.q} onChange={(e) => setFilter("q", e.target.value)} className={`${control} w-full pl-9 ${filters.q ? "pr-12" : ""}`} placeholder={t("dispatchSearchPlaceholder")} autoComplete="off" />{filters.q && <Button type="button" variant="icon" size="icon" aria-label={t("clearSearch")} onClick={() => setFilter("q", "")} className="absolute right-0 top-1/2 size-10 min-h-10 -translate-y-1/2"><X aria-hidden="true"/></Button>}</span>
            {(isSearchTooShort || isSearchDebouncing) && <span className="sr-only" aria-live="polite">{isSearchTooShort ? t("searchMinimumLength") : t("searchWaiting")}</span>}
          </label>
          {isMobileViewport && <div>
            <Button type="button" variant="outlined" size="large" aria-haspopup="dialog" aria-expanded={filterSheetOpen} onClick={() => { openAdvancedFilters(); setFilterSheetOpen(true); }} className="w-full justify-between gap-3 px-3 text-[var(--color-text-secondary)]">
              <span className="inline-flex items-center gap-2"><SlidersHorizontal aria-hidden="true" size={17}/>{t("dispatchMoreFilters")}</span>
              {activeFilterCount > 0 && <span className="rounded-full bg-[var(--color-brand-subtle)] px-2.5 py-1 text-xs font-bold tabular-nums text-[var(--color-brand-strong)]">{activeFilterCount}</span>}
            </Button>
            <dialog ref={filterDialogRef} aria-labelledby="dispatch-filter-sheet-title" onCancel={() => setFilterSheetOpen(false)} onClose={() => setFilterSheetOpen(false)} onClick={(event) => { if (event.target === event.currentTarget) closeFilterSheet(); }} className="m-0 h-[100dvh] max-h-[100dvh] w-full max-w-full overflow-hidden bg-[var(--color-surface)] p-0 text-[var(--color-text-primary)] backdrop:bg-slate-950/50">
              <div className="flex h-full flex-col">
                <header className="flex min-h-14 items-center justify-between border-b border-[var(--color-border)] px-4 py-3">
                  <h2 id="dispatch-filter-sheet-title" className="text-base font-bold">{t("dispatchMoreFilters")}</h2>
                  <Button type="button" variant="icon" size="icon" aria-label={t("closeFilterSheet")} onClick={closeFilterSheet}><X aria-hidden="true"/></Button>
                </header>
                <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
                  <label className="block text-xs font-semibold text-[var(--color-text-secondary)]">{t("rider")}
                    <select aria-label={t("rider")} value={filters.riderId} onChange={(e) => setFilter("riderId", e.target.value)} className={`${formControl.touch} mt-1 w-full`}><option value="">{t("all")}</option>{riders.map((rider) => <option key={rider.id} value={rider.id}>{rider.user.name}</option>)}</select>
                  </label>
                  <label className="block text-xs font-semibold text-[var(--color-text-secondary)]">{t("status")}
                    <select aria-label={t("status")} value={filters.status} onChange={(e) => setQuickStatus(e.target.value)} className={`${formControl.touch} mt-1 w-full`}><option value="">{t("all")}</option>{ALL_STATUSES.map((status) => <option key={status} value={status}>{statusLabel(t, status)}</option>)}</select>
                  </label>
                  <fieldset className="min-w-0">
                    <legend className="text-xs font-semibold text-[var(--color-text-secondary)]">{t("dateRange")}</legend>
                    <div className="mt-1 grid grid-cols-1 gap-3">
                      <label className="form-label">{t("dateFrom")}<input aria-label={t("dateFrom")} type="date" value={advancedFilterDraft.from} onChange={(e) => setAdvancedDraft("from", e.target.value)} className={formControl.touch} /></label>
                      <label className="form-label">{t("dateTo")}<input aria-label={t("dateTo")} type="date" value={advancedFilterDraft.to} onChange={(e) => setAdvancedDraft("to", e.target.value)} className={formControl.touch} /></label>
                    </div>
                  </fieldset>
                  <div className="rounded-xl border border-[var(--color-accent-lavender)]/15 bg-[var(--color-accent-lavender-subtle)]/35 p-3">
                    <h3 className="mb-3 text-xs font-bold uppercase tracking-wide text-[var(--color-text-muted)]">{t("dispatchMoreFilters")}{advancedFilterCount > 0 && <span className="ml-2 rounded-full bg-[var(--color-accent-lavender-subtle)] px-2 py-1 text-[11px] font-bold tabular-nums text-[var(--color-accent-lavender)]">{advancedFilterCount}</span>}</h3>
                    <div className="grid grid-cols-1 gap-3">
                      <label className="form-label">{t("batch")}<select aria-label={t("batch")} value={advancedFilterDraft.batchId} onChange={(e) => setAdvancedDraft("batchId", e.target.value)} className={`${formControl.touch} mt-1 w-full`}><option value="">{t("all")}</option>{(batches.data ?? []).map((batch) => <option key={batch.id} value={batch.id}>{batch.label} · {batch.shop.name}</option>)}</select></label>
                      <label className="form-label">{t("shopName")}<select aria-label={t("shopName")} value={advancedFilterDraft.shopId} onChange={(e) => setAdvancedDraft("shopId", e.target.value)} className={`${formControl.touch} mt-1 w-full`}><option value="">{t("all")}</option>{masters.data?.shops?.map((shop) => <option key={shop.id} value={shop.id}>{shop.name}</option>)}</select></label>
                      <label className="form-label">{t("assignmentStatus")}<select aria-label={t("assignmentStatus")} value={advancedFilterDraft.assignmentStatus} onChange={(e) => setAdvancedDraft("assignmentStatus", e.target.value)} className={`${formControl.touch} mt-1 w-full`}><option value="">{t("all")}</option><option value="UNASSIGNED">{t("unassigned")}</option><option value="ASSIGNED">{t("assigned")}</option></select></label>
                      <TownshipMultiSelect
                        id="dispatch-mobile-townships"
                        label={t("township")}
                        options={townshipOptions}
                        selectedIds={selectedTownshipIds}
                        onChange={setTownshipIds}
                        loading={townships.isLoading}
                        error={townships.isError}
                        onRetry={() => void townships.refetch()}
                        strings={townshipSelectStrings}
                      />
                      <label className="inline-flex min-h-12 cursor-pointer items-center gap-2 text-sm"><input type="checkbox" checked={advancedFilterDraft.showCompleted === "true"} onChange={(event) => setAdvancedDraft("showCompleted", event.target.checked ? "true" : "")} className={formCheck} />{t("showDeliveredAndReturned")}</label>
                    </div>
                    <div className="mt-3 flex justify-end border-t border-[var(--color-border)]/70 pt-3">
                      <Button type="button" variant="ghost" size="default" onClick={clearAdvancedDraft}>{t("clearAdvancedFilters")}</Button>
                    </div>
                  </div>
                </div>
                <footer className="flex gap-2 border-t border-[var(--color-border)] p-4" style={{ paddingBottom: "max(1rem, env(safe-area-inset-bottom))" }}>
                  <Button type="button" variant="secondary" size="large" onClick={clearAllFilters} disabled={!hasActiveFilter} className="flex-1">{t("clearAll")}</Button>
                  <Button type="button" variant="dark" size="large" onClick={applyAdvancedFilters} className="flex-1">{t("applyFilters")}</Button>
                </footer>
              </div>
            </dialog>
          </div>}
          {!isMobileViewport && <>
          <label className={formLabel.compact}>
            {t("rider")}
            <select aria-label={t("rider")} value={filters.riderId} onChange={(e) => setFilter("riderId", e.target.value)} className={`${control} mt-1 w-full`}>
              <option value="">{t("all")}</option>{riders.map((rider) => <option key={rider.id} value={rider.id}>{rider.user.name}</option>)}
            </select>
          </label>
          <label className={formLabel.compact}>
            {t("status")}
            <select aria-label={t("status")} value={filters.status} onChange={(e) => setQuickStatus(e.target.value)} className={`${control} mt-1 w-full`}>
              <option value="">{t("all")}</option>{ALL_STATUSES.map((status) => <option key={status} value={status}>{statusLabel(t, status)}</option>)}
            </select>
          </label>
          <Button type="button" variant="outlined" size="compact" aria-expanded={advancedFiltersOpen} onClick={() => advancedFiltersOpen ? setAdvancedFiltersOpen(false) : openAdvancedFilters()} className="w-full gap-1.5 px-3 sm:col-span-2 sm:justify-center lg:col-span-1 lg:justify-center"><SlidersHorizontal aria-hidden="true"/>{t("dispatchMoreFilters")}{advancedFilterCount > 0 && <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[var(--color-accent-lavender-subtle)] px-1.5 text-xs font-bold leading-none tabular-nums text-[var(--color-accent-lavender)]">{advancedFilterCount}</span>}</Button>
          </>}
        </div>
        {!isMobileViewport && <div aria-hidden={!advancedFiltersOpen} inert={!advancedFiltersOpen} className={`grid transition-[grid-template-rows,opacity] duration-[var(--motion-duration-standard)] ease-[var(--motion-easing-standard)] motion-reduce:transition-none ${advancedFiltersOpen ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"}`}>
        <div className={`min-h-0 overflow-hidden ${advancedFiltersOpen ? "" : "pointer-events-none"}`}>
        <div className="grid grid-cols-1 items-end gap-x-3 gap-y-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-raised)]/55 p-3 sm:grid-cols-2 xl:grid-cols-[minmax(0,1.7fr)_repeat(4,minmax(0,1fr))]">
          <fieldset className="min-w-0">
            <legend className="text-xs font-semibold text-[var(--color-text-secondary)]">{t("dateRange")}</legend>
            <div className="mt-1 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-2">
              <label className={`${formLabel.compact} min-w-0`}>{t("dateFrom")}<input aria-label={t("dateFrom")} type="date" value={advancedFilterDraft.from} onChange={(e) => setAdvancedDraft("from", e.target.value)} className={`${control} mt-1 w-full min-w-0`} /></label>
              <label className={`${formLabel.compact} min-w-0`}>{t("dateTo")}<input aria-label={t("dateTo")} type="date" value={advancedFilterDraft.to} onChange={(e) => setAdvancedDraft("to", e.target.value)} className={`${control} mt-1 w-full min-w-0`} /></label>
            </div>
          </fieldset>
          <label className={`${formLabel.compact} min-w-0`}>
            {t("batch")}
            <select
              aria-label={t("batch")}
              value={advancedFilterDraft.batchId}
              onChange={(e) => setAdvancedDraft("batchId", e.target.value)}
              className={`${control} mt-1 w-full`}
            >
              <option value="">{t("all")}</option>
              {(batches.data ?? []).map((batch) => (
                <option key={batch.id} value={batch.id}>
                  {batch.label} · {batch.shop.name}
                </option>
              ))}
            </select>
          </label>
          <TownshipMultiSelect
            id="dispatch-townships"
            label={t("township")}
            options={townshipOptions}
            selectedIds={selectedTownshipIds}
            onChange={setTownshipIds}
            loading={townships.isLoading}
            error={townships.isError}
            onRetry={() => void townships.refetch()}
            strings={townshipSelectStrings}
            className="min-w-0"
          />
          <label className={`${formLabel.compact} min-w-0`}>
            {t("shopName")}
            <select
              aria-label={t("shopName")}
              value={advancedFilterDraft.shopId}
              onChange={(e) => setAdvancedDraft("shopId", e.target.value)}
              className={`${control} mt-1 w-full`}
            >
              <option value="">{t("all")}</option>
              {masters.data?.shops?.map((shop) => (
                <option key={shop.id} value={shop.id}>
                  {shop.name}
                </option>
              ))}
            </select>
          </label>
          <label className={`${formLabel.compact} min-w-0`}>
            {t("assignmentStatus")}
            <select
              aria-label={t("assignmentStatus")}
              value={advancedFilterDraft.assignmentStatus}
              onChange={(e) => setAdvancedDraft("assignmentStatus", e.target.value)}
              className={`${control} mt-1 w-full`}
            >
              <option value="">{t("all")}</option>
              <option value="UNASSIGNED">{t("unassigned")}</option>
              <option value="ASSIGNED">{t("assigned")}</option>
            </select>
          </label>
        <div className="flex items-center justify-between gap-3 border-t border-[var(--color-border)]/70 pt-2 sm:col-span-2 xl:col-span-5">
          <label className="inline-flex min-h-8 cursor-pointer items-center gap-2 rounded-lg px-2 text-xs font-medium text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-raised)]">
            <input type="checkbox" checked={advancedFilterDraft.showCompleted === "true"} onChange={(event) => setAdvancedDraft("showCompleted", event.target.checked ? "true" : "")} className={formCheck} />
            {t("showDeliveredAndReturned")}
          </label>
          <div className="flex shrink-0 items-center justify-end gap-2">
          <Button type="button" variant="ghost" size="compact" onClick={clearAdvancedDraft}>{t("clearAdvancedFilters")}</Button>
          <Button type="button" variant="dark" size="compact" onClick={applyAdvancedFilters} className="gap-1.5 px-3"><Check aria-hidden="true" className="size-3.5" />{t("applyFilters")}</Button>
          </div>
        </div>
        </div>
        </div>
        </div>}
        {hasActiveFilter && <div role="group" aria-label={t("activeFilters")} className="flex flex-wrap items-center gap-1.5 px-0.5">
          {filters.q.trim().length >= 2 && filterChip("q", t("searchLabel"), filters.q.trim())}
          {filters.riderId && filterChip("riderId", t("rider"), riders.find((rider) => rider.id === filters.riderId)?.user.name ?? filters.riderId)}
          {filters.status && filterChip("status", t("status"), statusLabel(t, filters.status))}
          {filters.from && filterChip("from", t("dateFrom"), filters.from)}
          {filters.to && filterChip("to", t("dateTo"), filters.to)}
          {filters.batchId && filterChip("batchId", t("batch"), batches.data?.find((batch) => batch.id === filters.batchId)?.label ?? filters.batchId)}
          {filters.shopId && filterChip("shopId", t("shopName"), masters.data?.shops?.find((shop) => shop.id === filters.shopId)?.name ?? filters.shopId)}
          {filters.orderId && filterChip("orderId", t("orderId"), filters.orderId)}
          {filters.customerName && filterChip("customerName", t("customer"), filters.customerName)}
          {filters.trackingNumber && filterChip("trackingNumber", t("tracking"), filters.trackingNumber)}
          {filters.townshipIds && filterChip("townshipIds", t("township"), filters.townshipIds.split(",").map((id) => townshipOptions.find((option) => option.id === id)?.label ?? id).join(", "))}
          {filters.township && filterChip("township", t("township"), filters.township)}
          {filters.assignmentStatus && filterChip("assignmentStatus", t("assignmentStatus"), filters.assignmentStatus === "ASSIGNED" ? t("assigned") : t("unassigned"))}
          {filters.showCompleted === "true" && filterChip("showCompleted", t("showDeliveredAndReturned"), t("included"))}
        </div>}
        {batches.isError && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--color-danger)]/30 bg-[var(--color-danger-subtle)] px-4 py-3 text-sm text-[var(--color-danger)]">
            <p role="alert" className="flex items-center gap-2"><AlertCircle size={16} aria-hidden="true" />{t("loadError")}</p>
            <button type="button" onClick={() => void batches.refetch()} className="mt-1 font-bold underline">
              {t("retry")}
            </button>
          </div>
        )}
        {masters.isError && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--color-danger)]/30 bg-[var(--color-danger-subtle)] px-4 py-3 text-sm text-[var(--color-danger)]">
            <p role="alert" className="flex items-center gap-2"><AlertCircle size={16} aria-hidden="true" />{t("loadError")}</p>
            <button type="button" onClick={() => void masters.refetch()} className="mt-1 font-bold underline">
              {t("retry")}
            </button>
          </div>
        )}
        {selected.length > 0 && (
          <>
        <div role="group" aria-label={t("dispatchBulkActions")} className="mt-1 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 lg:sticky lg:bottom-3 lg:z-20 lg:shadow-[var(--shadow-card)]">
          <div className="flex flex-col items-stretch gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-x-4">
            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 sm:shrink-0 sm:gap-2">
              <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-[var(--color-brand-subtle)] px-2 text-xs font-bold tabular-nums text-[var(--color-brand-strong)]">{selected.length}</span>
              <span className="text-sm font-semibold text-[var(--color-text-primary)]">{t("dispatchSelectedParcels")}</span>
              <Button type="button" variant="ghost" size="compact" onClick={() => setSelected([])} className="!min-h-8 px-2 text-xs"><X aria-hidden="true"/>{t("dispatchClearSelection")}</Button>
            </div>
            <fieldset disabled={bulkActionsPending} className="grid w-full min-w-0 grid-cols-1 items-stretch gap-2 border-0 p-0 sm:flex sm:w-auto sm:flex-1 sm:flex-wrap sm:items-center sm:justify-end">
          {canConfirmReturns && <Button type="button" variant="outlined" size="compact" disabled={confirmReturns.isPending} onClick={() => { confirmReturns.reset(); setReturnOpen(true); }} className="border-[var(--color-warning)]/40 text-[var(--color-warning)] hover:bg-[var(--color-warning-subtle)]">{confirmReturns.isPending ? t("loading") : t("recordPhysicalReceiptByOs")}</Button>}
          {canDispatchEdit && <Button type="button" variant="outlined" size="compact" disabled={selected.length > 50 || reschedule.isPending} onClick={() => { reschedule.reset(); setRescheduleOpen(true); }}>{t("rescheduleParcels")}</Button>}
          {canDispatchEdit && selected.length > 0 && <>
          {selectedAssignmentEligible && <label className="w-44 max-w-full">
            <span className="sr-only">{t("targetRiderId")}</span>
            <select
              aria-label={t("targetRiderId")}
              value={riderId}
              onChange={(e) => setRiderId(e.target.value)}
              className={`${formControl.compact} w-full`}
            >
              <option value="">{t("selectRider")}</option>
              {riders.map((rider) => (
                <option key={rider.id} value={rider.id}>
                  {rider.user.name}
                  {rider.hub?.name ? ` · ${rider.hub.name}` : ""}
                </option>
              ))}
            </select>
          </label>}
          {selectedAssignmentEligible && <Button type="button" variant="primary" size="compact" disabled={!riderId || assign.isPending} onClick={() => assign.mutate({ parcelIds: selected, riderId, dispatch: true })}><UserPlus aria-hidden="true"/>{assign.isPending ? t("loading") : `${t("assignAndDispatch")} (${selected.length})`}</Button>}
          {selected.length >= 2 && !linkValidation && <Button
            type="button"
            variant="dark"
            size="compact"
            disabled={Boolean(linkValidation) || selected.length !== selectedParcels.length || link.isPending}
            onClick={openLinkModal}
          >
            <Link2 aria-hidden="true" />
            {link.isPending ? t("loading") : `${t("linkParcels")} (${selectedParcels.length})`}
          </Button>}
          {unlinkGroupId && <Button
            type="button"
            variant="danger"
            size="compact"
            disabled={!unlinkGroupId || unlink.isPending}
            onClick={() => setUnlinkingGroupId(unlinkGroupId)}
          >
            {t("unlinkParcels")}
          </Button>}

          {canDispatchEdit && <details className="w-full max-w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-raised)]/50 sm:w-auto">
            <summary className="inline-flex min-h-8 cursor-pointer items-center rounded-lg px-3 text-xs font-semibold text-[var(--color-text-secondary)] outline-none transition-colors hover:bg-[var(--color-surface-raised)] focus-visible:ring-2 focus-visible:ring-[var(--color-focus)]">{t("multiEdit")}</summary>
            <div className="mt-1 grid w-[min(36rem,calc(100vw-2rem))] max-w-full grid-cols-1 gap-2 border-t border-[var(--color-border)] p-2 sm:grid-cols-2 xl:grid-cols-4">
            <select
              aria-label={t("applyRider")}
              value={bulkRiderId}
              onChange={(e) => setBulkRiderId(e.target.value)}
              className={`${formControl.compact} w-full`}
            >
              <option value="">{t("selectRider")}</option>
              {riders.map((rider) => (
                <option key={rider.id} value={rider.id}>
                  {rider.user.name}
                </option>
              ))}
            </select>
            <Button
              type="button"
              variant="secondary"
              size="compact"
              disabled={!bulkRiderId || applyRiderBulk.isPending}
              onClick={() => applyRiderBulk.mutate()}
            >
              {applyRiderBulk.isPending ? t("loading") : t("applyRider")}
            </Button>
            <select
              aria-label={t("applyStatus")}
              value={bulkStatus}
              onChange={(e) => {
                setBulkStatus(e.target.value);
                setBulkReasonCode("");
              }}
              className={`${formControl.compact} w-full`}
            >
              <option value="">{t("selectStatus")}</option>
              {ALL_STATUSES.filter((status) => status !== "PARTIAL").map((status) => (
                <option key={status} value={status}>
                  {statusLabel(t, status)}
                </option>
              ))}
            </select>
            {(bulkStatus === "FAILED" || bulkStatus === "REJECTED") && (
              <select
                aria-label={t("reasonCode")}
                value={bulkReasonCode}
                onChange={(e) => setBulkReasonCode(e.target.value)}
                className={`${formControl.compact} w-full`}
              >
                <option value="">{t("selectReasonCode")}</option>
                {bulkReasons.map((reason) => (
                  <option key={reason.id} value={reason.code}>
                    {reasonLabel(reason)}
                  </option>
                ))}
              </select>
            )}
            {bulkStatus && (
              <input
                aria-label={t("overrideNote")}
                value={bulkOverrideNote}
                onChange={(e) => setBulkOverrideNote(e.target.value)}
                placeholder={t("overrideNotePlaceholder")}
                className={`${formControl.compact} w-full`}
              />
            )}
            <Button
              type="button"
              variant="outlined"
              size="compact"
              disabled={
                !bulkStatus ||
                bulkStatus === "PARTIAL" ||
                applyStatusBulk.isPending ||
                ((bulkStatus === "FAILED" || bulkStatus === "REJECTED") && !bulkReasonCode)
              }
              onClick={() => bulkStatus === "DELIVERED" ? setBulkDeliveryChoice(true) : applyStatusBulk.mutate(undefined)}
            >
              {applyStatusBulk.isPending ? t("loading") : t("applyStatus")}
            </Button>
            </div>
          </details>}
          </>}
            </fieldset>
        </div>
        </div>
          </>
        )}

        {selected.length >= 2 && linkValidation && (
          <p role="alert" className="mt-2 text-xs text-rose-500">
            {linkValidation}
          </p>
        )}
        {selected.length > 0 && !selectedAssignmentEligible && (
          <p className="mt-2 text-xs text-slate-500">{t("assignmentSelectionHint")}</p>
        )}
        {message && (
          <p role="status" className="mt-2 text-xs font-semibold text-[#0787df]">
            {message}
          </p>
        )}

        <LinkSuggestionsPanel enabled={canDispatchEdit} riders={riders} />

        {isSearchTooShort ? (
          <div role="status" className="my-2 flex flex-col items-center rounded-2xl border border-dashed border-[var(--color-border)] bg-[var(--color-canvas)]/50 px-4 py-10 text-center">
            <Search aria-hidden="true" className="mb-3 text-[var(--color-text-muted)]" size={24} />
            <p className="text-sm font-semibold text-[var(--color-text-primary)]">{t("searchMinimumLength")}</p>
          </div>
        ) : parcels.isLoading || isSearchDebouncing ? (
          <div role="status" aria-live="polite" className="space-y-3 py-3">
            <span className="sr-only">{t("loading")}</span>
            {[0, 1, 2].map((row) => <div key={row} className="flex animate-pulse items-center gap-4 rounded-xl border border-[var(--color-border)] p-4">
              <span className="size-4 rounded bg-[var(--color-surface-raised)]" />
              <span className="h-4 w-28 rounded bg-[var(--color-surface-raised)]" />
              <span className="h-4 flex-1 rounded bg-[var(--color-surface-raised)]" />
              <span className="hidden h-4 w-24 rounded bg-[var(--color-surface-raised)] sm:block" />
            </div>)}
          </div>
        ) : parcels.isError ? (
          <div className="my-2 flex flex-col items-center rounded-2xl border border-[var(--color-danger)]/30 bg-[var(--color-danger-subtle)] px-4 py-10 text-center">
            <AlertCircle aria-hidden="true" className="mb-3 text-[var(--color-danger)]" size={25} />
            <p role="alert" className="text-sm font-semibold text-[var(--color-danger)]">{t("loadError")}</p>
            <button type="button" onClick={() => void parcels.refetch()} className="mt-4 inline-flex min-h-10 items-center gap-2 rounded-lg bg-[var(--color-danger)] px-4 py-2 text-sm font-semibold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-danger)]">
              <RefreshCw aria-hidden="true" size={15}/>{t("retry")}
            </button>
          </div>
        ) : (
          <>
          {parcels.isFetching && <p role="status" aria-live="polite" className="inline-flex items-center gap-2 rounded-full bg-[var(--color-brand-subtle)] px-3 py-1.5 text-xs font-semibold text-[var(--color-brand-strong)]"><LoaderCircle aria-hidden="true" className="animate-spin" size={14}/>{t("loading")}</p>}
          {!visible.length ? (
          <div className="my-2 flex flex-col items-center rounded-2xl border border-dashed border-[var(--color-border)] bg-[var(--color-canvas)]/50 px-4 py-12 text-center">
            <PackageOpen aria-hidden="true" className="mb-3 text-[var(--color-text-muted)]" size={30} />
            <p className="font-semibold text-[var(--color-text-primary)]">{t(hasActiveFilter ? "dispatchNoSearchResults" : "dispatchQueueEmpty")}</p>
            {filters.q.trim().length >= 2 && <p className="mx-auto mt-2 max-w-lg text-sm text-[var(--color-text-secondary)]">{t("dispatchSearchNoMatchHelp")}</p>}
          </div>
          ) : (
          <DispatchTable
            visible={visible} selected={selected} allSelected={allSelected} canDispatchEdit={canDispatchEdit}
            sortBy={filters.sortBy} sortDirection={filters.sortDirection} onSort={sort}
            canVoid={["SUPERADMIN", "OPERATIONS_MANAGER"].includes(user?.role ?? "")} onVoid={setVoiding}
            riders={riders} riderPending={assign.isPending || reassignOne.isPending || correctRider.isPending}
            statusPending={updateStatus.isPending} correctRiderPending={correctRider.isPending}
            paidToOsPending={savePaidToOs.isPending}
            onToggleAll={toggleAll} onToggleOne={toggleOne} onRiderChange={(p, id) => void handleRiderChange(p, id)}
            onStatusChange={handleStatusChange} onHistory={(p) => setHistoryParcel({ id: p.id, trackingNumber: p.trackingNumber })}
            onCorrectRider={(p) => { setCorrectingRider(p); setCorrectRiderId(""); setCorrectReason(""); }}
            onPaidToOs={(p) => { savePaidToOs.reset(); setIncludeDeliveryFee(false); setPaidToOs(p); }}
            onEdit={setEditing}
          />
          )}
          </>
        )}
        {pagination && pagination.totalPages > 1 && (
          <div className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 shadow-[var(--shadow-card)]">
            <p className="text-xs font-medium text-[var(--color-text-muted)]">
              {t("pageOf", { page: pagination.page, total: pagination.totalPages })}
            </p>
            <div className="flex items-center gap-1">
              <Button
                type="button"
                variant="outlined"
                size="compact"
                disabled={page <= 1 || parcels.isFetching}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                {t("previous")}
              </Button>
              <Button
                type="button"
                variant="outlined"
                size="compact"
                disabled={page >= pagination.totalPages || parcels.isFetching}
                onClick={() => setPage((p) => p + 1)}
              >
                {t("next")}
              </Button>
            </div>
          </div>
        )}
        </div>
      </section>

  );
}
