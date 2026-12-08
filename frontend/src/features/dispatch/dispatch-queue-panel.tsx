import { useState } from "react";
import { ChevronDown, Link2, Search, UserPlus, X } from "lucide-react";
import { emptyDispatchFilters as emptyFilters, type DispatchFilters as Filters } from "@/lib/dispatch-filters";
import { DispatchTable } from "./dispatch-table";
import { LinkSuggestionsPanel } from "./link-suggestions-panel";
import type { useDispatchController } from "./use-dispatch-controller";

const ALL_STATUSES = ["CREATED", "PICKED_UP", "ASSIGNED", "OUT_FOR_DELIVERY", "DELIVERED", "PARTIAL", "FAILED", "REJECTED", "PENDING_RETURN", "RETURNED"] as const;
const control = "rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition focus:border-[#1598ef] focus:ring-2 focus:ring-[#1598ef]/20 dark:border-white/10 dark:bg-[#121416] dark:text-slate-100";
const controlSm = `${control} py-1`;
function statusLabel(t: (key: string) => string, status: string) {
  if (status === "ASSIGNED") return t("assignedAwaitingHandover");
  if (status === "OUT_FOR_DELIVERY") return t("outForDeliveryWithRider");
  return status.replaceAll("_", " ");
}
export function DispatchQueuePanel({ model }: { model: ReturnType<typeof useDispatchController> }) {
  const { t, user, searchParams, setSearchParams, canDispatchEdit, filters, setFilters, page, setPage, selected, setSelected, bulkActionsPending, riderId, setRiderId, setUnlinkingGroupId, setReturnOpen, setBulkRiderId, bulkRiderId, bulkStatus, setBulkStatus, bulkReasonCode, setBulkReasonCode, bulkOverrideNote, setBulkOverrideNote, setBulkDeliveryChoice, setIncludeDeliveryFee, setPaidToOs, setEditing, setVoiding, setHistoryParcel, setCorrectingRider, setCorrectRiderId, setCorrectReason, setRescheduleOpen, message, parcels, masters, batches, visible, pagination, reasonLabel, bulkReasons, reschedule, confirmReturns, assign, reassignOne, correctRider, updateStatus, savePaidToOs, selectedParcels, linkValidation, unlinkGroupId, link, openLinkModal, unlink, applyRiderBulk, applyStatusBulk, setFilter, selectedAssignmentEligible, allSelected, toggleAll, toggleOne, handleRiderChange, handleStatusChange, riders, isSearchTooShort, isSearchDebouncing } = model;
  const hasActiveFilter = Object.entries(filters).some(([key, value]) => key !== "queue" && key !== "sortBy" && key !== "sortDirection" && Boolean(value));
  const advancedFilterCount = [filters.batchId, filters.shopId, filters.assignmentStatus, filters.showCompleted, filters.trackingNumber, filters.orderId, filters.customerName, filters.township].filter(Boolean).length;
  const [advancedFiltersOpen, setAdvancedFiltersOpen] = useState(() => advancedFilterCount > 0);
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
      <section className="mt-5 rounded-xl border border-black/5 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-[#181a1d]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-bold">{t("dispatchQueue")}</h2>
            <p className="text-xs text-slate-500">{t("dispatchQueueDescription")}</p>
          </div>
          <span className="rounded-full bg-[#eaf6ff] px-2.5 py-0.5 text-[11px] font-bold text-[#0787df] dark:bg-[#1598ef]/15">
            {pagination
              ? t("showingOfTotal", { shown: visible.length, total: pagination.total })
              : `${visible.length} ${t("records")}`}
          </span>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 sm:col-span-2 lg:col-span-2">
            <span className="mb-1 block">{t("dispatchSearch")}</span>
            <span className="relative block"><Search size={16} aria-hidden="true" className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"/><input aria-label={t("dispatchSearch")} value={filters.q} onChange={(e) => setFilter("q", e.target.value)} className={`${control} min-h-11 w-full pl-9 ${filters.q ? "pr-10" : ""}`} placeholder={t("dispatchSearchPlaceholder")} autoComplete="off" />{filters.q && <button type="button" aria-label={t("clearSearch")} onClick={() => setFilter("q", "")} className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-500 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-sky-500 dark:hover:bg-white/10"><X size={16}/></button>}</span>
            <span className="mt-1 block text-[11px] font-normal text-slate-500">{isSearchTooShort ? t("searchMinimumLength") : isSearchDebouncing ? t("searchWaiting") : t("dispatchSearchHint")}</span>
          </label>
          <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
            {t("rider")}
            <select aria-label={t("rider")} value={filters.riderId} onChange={(e) => setFilter("riderId", e.target.value)} className={`${control} mt-1 min-h-11 w-full`}>
              <option value="">{t("all")}</option>{riders.map((rider) => <option key={rider.id} value={rider.id}>{rider.user.name}</option>)}
            </select>
          </label>
          <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
            {t("status")}
            <select aria-label={t("status")} value={filters.status} onChange={(e) => setFilter("status", e.target.value)} className={`${control} mt-1 min-h-11 w-full`}>
              <option value="">{t("all")}</option>{ALL_STATUSES.map((status) => <option key={status} value={status}>{statusLabel(t, status)}</option>)}
            </select>
          </label>
          <fieldset className="min-w-0 sm:col-span-2 lg:col-span-2">
            <legend className="text-xs font-semibold text-slate-600 dark:text-slate-300">{t("dateRange")}</legend>
            <div className="mt-1 grid grid-cols-1 items-end gap-2 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
              <label className="min-w-0 text-xs font-medium text-slate-500 dark:text-slate-400">
                {t("dateFrom")}
                <input aria-label={t("dateFrom")} type="date" value={filters.from} onChange={(e) => setFilter("from", e.target.value)} className={`${control} mt-1 min-h-11 w-full`} />
              </label>
              <span aria-hidden="true" className="hidden pb-3 text-slate-400 sm:block">—</span>
              <label className="min-w-0 text-xs font-medium text-slate-500 dark:text-slate-400">
                {t("dateTo")}
                <input aria-label={t("dateTo")} type="date" value={filters.to} onChange={(e) => setFilter("to", e.target.value)} className={`${control} mt-1 min-h-11 w-full`} />
              </label>
            </div>
          </fieldset>
        </div>
        <details
          className="group mt-3 rounded-xl border border-slate-200 dark:border-white/10"
          open={advancedFiltersOpen}
        >
          <summary onClick={(event) => { event.preventDefault(); setAdvancedFiltersOpen((open) => !open); }} className="flex cursor-pointer list-none items-center justify-between gap-3 px-3 py-2.5 text-sm font-semibold text-slate-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-500 dark:text-slate-200">
            <span className="flex items-center gap-2">{t("dispatchMoreFilters")}{advancedFilterCount > 0 && <span className="rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-bold tabular-nums text-sky-800 dark:bg-sky-950/60 dark:text-sky-200">{t("activeFilterCount", { count: advancedFilterCount })}</span>}</span><ChevronDown size={16} aria-hidden="true" className="transition-transform group-open:rotate-180"/>
          </summary>
        <div className="grid grid-cols-1 gap-3 border-t border-slate-200 p-3 dark:border-white/10 sm:grid-cols-2 lg:grid-cols-4">
          <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
            {t("batch")}
            <select
              aria-label={t("batch")}
              value={filters.batchId}
              onChange={(e) => setFilter("batchId", e.target.value)}
              className={`${control} mt-1 min-h-11 w-full`}
            >
              <option value="">{t("all")}</option>
              {(batches.data ?? []).map((batch) => (
                <option key={batch.id} value={batch.id}>
                  {batch.label} · {batch.shop.name}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
            {t("shopName")}
            <select
              aria-label={t("shopName")}
              value={filters.shopId}
              onChange={(e) => setFilter("shopId", e.target.value)}
              className={`${control} mt-1 min-h-11 w-full`}
            >
              <option value="">{t("all")}</option>
              {masters.data?.shops?.map((shop) => (
                <option key={shop.id} value={shop.id}>
                  {shop.name}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
            {t("assignmentStatus")}
            <select
              aria-label={t("assignmentStatus")}
              value={filters.assignmentStatus}
              onChange={(e) => setFilter("assignmentStatus", e.target.value)}
              className={`${control} mt-1 min-h-11 w-full`}
            >
              <option value="">{t("all")}</option>
              <option value="UNASSIGNED">{t("unassigned")}</option>
              <option value="ASSIGNED">{t("assigned")}</option>
            </select>
          </label>
          <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-700 dark:text-slate-200 sm:col-span-2 lg:col-span-4">
          <input type="checkbox" checked={filters.showCompleted === "true"} onChange={(event) => setFilter("showCompleted", event.target.checked ? "true" : "")} className="h-4 w-4 accent-[#1598ef]" />
          {t("showDeliveredAndReturned")}
        </label>
        </div>
        </details>
        {hasActiveFilter && <div aria-label={t("activeFilters")} className="mt-3 flex flex-wrap items-center gap-2">
          {filters.q.trim().length >= 2 && <span className="rounded-full bg-sky-50 px-2.5 py-1 text-xs text-sky-800 dark:bg-sky-950/50 dark:text-sky-200">{t("searchLabel")}: {filters.q.trim()}</span>}
          {filters.riderId && <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs dark:bg-white/10">{t("rider")}: {riders.find((rider) => rider.id === filters.riderId)?.user.name ?? filters.riderId}</span>}
          {filters.status && <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs dark:bg-white/10">{t("status")}: {statusLabel(t, filters.status)}</span>}
          {filters.from && <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs dark:bg-white/10">{t("dateFrom")}: {filters.from}</span>}
          {filters.to && <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs dark:bg-white/10">{t("dateTo")}: {filters.to}</span>}
          {filters.batchId && <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs dark:bg-white/10">{t("batch")}: {batches.data?.find((batch) => batch.id === filters.batchId)?.label ?? filters.batchId}</span>}
          {filters.shopId && <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs dark:bg-white/10">{t("shopName")}: {masters.data?.shops?.find((shop) => shop.id === filters.shopId)?.name ?? filters.shopId}</span>}
          {filters.orderId && <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs dark:bg-white/10">{t("orderId")}: {filters.orderId}</span>}
          {filters.customerName && <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs dark:bg-white/10">{t("customer")}: {filters.customerName}</span>}
          {filters.trackingNumber && <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs dark:bg-white/10">{t("tracking")}: {filters.trackingNumber}</span>}
          {filters.township && <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs dark:bg-white/10">{t("township")}: {filters.township}</span>}
          {filters.assignmentStatus && <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs dark:bg-white/10">{t("assignmentStatus")}: {filters.assignmentStatus === "ASSIGNED" ? t("assigned") : t("unassigned")}</span>}
          {filters.showCompleted === "true" && <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs dark:bg-white/10">{t("showDeliveredAndReturned")}</span>}
        </div>}
        {batches.isError && (
          <div className="mt-3 text-sm text-rose-600 dark:text-rose-400">
            <p role="alert">{t("loadError")}</p>
            <button type="button" onClick={() => void batches.refetch()} className="mt-1 font-bold underline">
              {t("retry")}
            </button>
          </div>
        )}
        {masters.isError && (
          <div className="mt-3 text-sm text-rose-600 dark:text-rose-400">
            <p role="alert">{t("loadError")}</p>
            <button type="button" onClick={() => void masters.refetch()} className="mt-1 font-bold underline">
              {t("retry")}
            </button>
          </div>
        )}
        <div className="mt-2 flex justify-end">
          <button
            type="button"
            onClick={() => {
              setPage(1);
              setFilters({ ...emptyFilters, queue: filters.queue });
              const next = new URLSearchParams(searchParams);
              (Object.keys(emptyFilters) as Array<keyof Filters>).forEach((key) => key === "queue" ? (filters.queue ? next.set(key, filters.queue) : next.delete(key)) : next.delete(key));
              setSearchParams(next, { replace: true });
            }}
            disabled={!Object.entries(filters).some(([key, value]) => key !== "queue" && value)}
            className={`${controlSm} font-bold disabled:cursor-not-allowed disabled:opacity-40`}
          >
            <X size={12} className="mr-1 inline" />
            {t("clearAll")}
          </button>
        </div>

        {selected.length > 0 && (
          <>
        <div aria-label={t("dispatchBulkActions")} className="sticky bottom-20 z-20 mt-4 rounded-xl border border-sky-200 bg-white/95 p-3 shadow-lg backdrop-blur dark:border-sky-900 dark:bg-[#181a1d]/95 sm:p-4 lg:bottom-2">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3"><span className="rounded-full bg-sky-100 px-3 py-1 text-sm font-bold tabular-nums text-sky-900 dark:bg-sky-950/60 dark:text-sky-100">{selected.length}</span><span className="text-sm font-semibold text-slate-700 dark:text-slate-200">{t("dispatchSelectedParcels")}</span></div>
            {selected.length > 0 && <button type="button" onClick={() => setSelected([])} className="inline-flex min-h-10 items-center gap-1 rounded-lg px-3 text-sm font-semibold text-slate-600 hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-500 dark:text-slate-300 dark:hover:bg-white/10"><X size={15}/>{t("dispatchClearSelection")}</button>}
          </div>
          <fieldset disabled={bulkActionsPending} className="mt-3 flex flex-wrap items-end gap-2">
          {selected.length > 0 && ["SUPERADMIN", "OPERATIONS_MANAGER", "FINANCE", "DISPATCHER"].includes(user?.role ?? "") && <button type="button" disabled={selected.length > 50 || confirmReturns.isPending} onClick={() => { confirmReturns.reset(); setReturnOpen(true); }} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-amber-300 px-3 py-2 text-sm font-semibold text-amber-800 hover:bg-amber-50 disabled:opacity-45 dark:border-amber-900 dark:text-amber-200 dark:hover:bg-amber-950/30">{confirmReturns.isPending ? t("loading") : t("confirmReturnedToOs")}</button>}
          {canDispatchEdit && selected.length > 0 && <button type="button" disabled={selected.length > 50 || reschedule.isPending} onClick={() => { reschedule.reset(); setRescheduleOpen(true); }} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold disabled:opacity-45 dark:border-white/15">{t("rescheduleParcels")}</button>}
          {canDispatchEdit && selected.length > 0 && <>
          {selectedAssignmentEligible && <label className="min-w-[190px] flex-1 text-xs font-semibold text-slate-600 dark:text-slate-300">
            {t("targetRiderId")}
            <select
              aria-label={t("targetRiderId")}
              value={riderId}
              onChange={(e) => setRiderId(e.target.value)}
              className={`${control} mt-1 min-h-10 w-full`}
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
          {selectedAssignmentEligible && <button type="button" disabled={!riderId || assign.isPending} onClick={() => assign.mutate({ parcelIds: selected, riderId, dispatch: true })} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-[#0787df] px-3 py-2 text-sm font-bold text-white disabled:opacity-45"><UserPlus size={14}/>{assign.isPending ? t("loading") : `${t("assignAndDispatch")} (${selected.length})`}</button>}
          {selected.length >= 2 && !linkValidation && <button
            type="button"
            disabled={Boolean(linkValidation) || selected.length !== selectedParcels.length || link.isPending}
            onClick={openLinkModal}
            className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 disabled:opacity-45 dark:border-white/15 dark:text-slate-200"
          >
            <Link2 size={14} className="mr-1 inline" />
            {link.isPending ? t("loading") : `${t("linkParcels")} (${selectedParcels.length})`}
          </button>}
          {unlinkGroupId && <button
            type="button"
            disabled={!unlinkGroupId || unlink.isPending}
            onClick={() => setUnlinkingGroupId(unlinkGroupId)}
            className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-amber-400 px-3 py-2 text-sm font-semibold text-amber-800 disabled:opacity-45 dark:text-amber-200"
          >
            {t("unlinkParcels")}
          </button>}

          {selected.length > 0 && canDispatchEdit && <details className="w-full rounded-lg border border-slate-200 dark:border-white/10">
            <summary className="cursor-pointer px-3 py-2 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-500">{t("multiEdit")}</summary>
            <div className="flex flex-wrap items-end gap-2 border-t border-slate-200 p-3 dark:border-white/10">
            <select
              aria-label={t("applyRider")}
              value={bulkRiderId}
              onChange={(e) => setBulkRiderId(e.target.value)}
              className={`${control} min-w-[160px]`}
            >
              <option value="">{t("selectRider")}</option>
              {riders.map((rider) => (
                <option key={rider.id} value={rider.id}>
                  {rider.user.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={!bulkRiderId || applyRiderBulk.isPending}
              onClick={() => applyRiderBulk.mutate()}
              className="inline-flex min-h-10 items-center rounded-lg bg-[#0787df] px-3 py-2 text-sm font-bold text-white disabled:opacity-45"
            >
              {applyRiderBulk.isPending ? t("loading") : t("applyRider")}
            </button>
            <span className="hidden h-4 w-px bg-slate-300 sm:block dark:bg-white/20" />
            <select
              aria-label={t("applyStatus")}
              value={bulkStatus}
              onChange={(e) => {
                setBulkStatus(e.target.value);
                setBulkReasonCode("");
              }}
              className={`${control} min-w-[160px]`}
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
                className={`${control} min-w-[160px]`}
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
                className={`${control} min-w-[160px] flex-1`}
              />
            )}
            <button
              type="button"
              disabled={
                !bulkStatus ||
                bulkStatus === "PARTIAL" ||
                applyStatusBulk.isPending ||
                ((bulkStatus === "FAILED" || bulkStatus === "REJECTED") && !bulkReasonCode)
              }
              onClick={() => bulkStatus === "DELIVERED" ? setBulkDeliveryChoice(true) : applyStatusBulk.mutate(undefined)}
              className="inline-flex min-h-10 items-center rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 disabled:opacity-45 dark:border-white/15 dark:text-slate-200"
            >
              {applyStatusBulk.isPending ? t("loading") : t("applyStatus")}
            </button>
            </div>
          </details>}
          </>}
          </fieldset>
        </div>
          </>
        )}

        {selected.length > 0 && linkValidation && (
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
          <p role="status" className="my-4 rounded-xl border border-dashed border-slate-300 px-4 py-8 text-center text-sm text-slate-500 dark:border-white/15">{t("searchMinimumLength")}</p>
        ) : parcels.isLoading || isSearchDebouncing ? (
          <p role="status" className="py-10 text-center text-sm text-slate-500">{t("loading")}</p>
        ) : parcels.isFetching ? (
          <p role="status" className="mb-2 text-xs text-slate-500">{t("loading")}</p>
        ) : parcels.isError ? (
          <div className="py-10 text-center">
            <p className="text-sm text-rose-500">{t("loadError")}</p>
            <button type="button" onClick={() => void parcels.refetch()} className="mt-2 text-sm font-bold text-[#0787df]">
              {t("retry")}
            </button>
          </div>
        ) : !visible.length ? (
          <div className="my-4 rounded-xl border border-dashed border-slate-300 px-4 py-10 text-center dark:border-white/15"><p className="font-semibold text-slate-800 dark:text-slate-100">{t(hasActiveFilter ? "dispatchNoSearchResults" : "dispatchQueueEmpty")}</p>{filters.q.trim().length >= 2 && <p className="mx-auto mt-2 max-w-lg text-sm text-slate-500">{t("dispatchSearchNoMatchHelp")}</p>}</div>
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
        {pagination && pagination.totalPages > 1 && (
          <div className="mt-3 flex items-center justify-between gap-2">
            <p className="text-xs text-slate-500">
              {t("pageOf", { page: pagination.page, total: pagination.totalPages })}
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={page <= 1 || parcels.isFetching}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className={`${controlSm} font-bold disabled:opacity-50`}
              >
                {t("previous")}
              </button>
              <button
                type="button"
                disabled={page >= pagination.totalPages || parcels.isFetching}
                onClick={() => setPage((p) => p + 1)}
                className={`${controlSm} font-bold disabled:opacity-50`}
              >
                {t("next")}
              </button>
            </div>
          </div>
        )}
      </section>

  );
}
