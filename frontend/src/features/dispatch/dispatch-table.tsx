import { ArrowDown, ArrowUp, ArrowUpDown, Banknote, Clock3, Link2, Pencil, Trash2, UserRoundPen } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ParcelDetailsButton } from "@/components/parcel-details";
import { Button } from "@/components/ui/button";
import { isDateChangeReason } from "@/lib/exception-reasons";
import type { Parcel, MasterData } from "./dispatch-types";

const ALL_STATUSES = [
  "CREATED",
  "PICKED_UP",
  "ASSIGNED",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "PARTIAL",
  "FAILED",
  "REJECTED",
  "PENDING_RETURN",
  "RETURNED",
] as const;
const fieldEditableStatuses = new Set(["CREATED", "PICKED_UP", "ASSIGNED"]);

const control =
  "rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-2 py-1.5 text-xs text-[var(--color-text-primary)] outline-none transition focus-visible:ring-2 focus-visible:ring-[var(--color-focus)] disabled:cursor-not-allowed disabled:opacity-60";
const controlSm = `${control} py-1`;

function money(value: number | null | undefined) {
  if (value == null) return "—";
  return value.toLocaleString();
}

function statusLabel(t: (key: string) => string, status: string) {
  if (status === "ASSIGNED") return t("assignedAwaitingHandover");
  if (status === "OUT_FOR_DELIVERY") return t("outForDeliveryWithRider");
  return status.replaceAll("_", " ");
}

function statusControlTone(status: string) {
  if (status === "DELIVERED") return "border-[var(--color-success)]/35 bg-[var(--color-success-subtle)] text-[var(--color-success)]";
  if (["FAILED", "REJECTED", "PENDING_RETURN", "RETURNED"].includes(status)) return "border-[var(--color-warning)]/35 bg-[var(--color-warning-subtle)] text-[var(--color-warning)]";
  return "border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-primary)]";
}

function formatPickupDate(parcel: Parcel) {
  if (parcel.batch.pickupDate) {
    const date = new Date(parcel.batch.pickupDate);
    if (!Number.isNaN(date.getTime())) return date.toLocaleDateString();
  }
  return parcel.batch.label;
}

type Props = {
  visible: Parcel[]; selected: string[]; allSelected: boolean; canDispatchEdit: boolean;
  riders: MasterData["riders"]; riderPending: boolean; statusPending: boolean;
  correctRiderPending: boolean; paidToOsPending: boolean;
  sortBy: string; sortDirection: string; onSort: (key: string) => void;
  canVoid: boolean; onVoid: (parcel: Parcel) => void;
  onToggleAll: () => void; onToggleOne: (id: string) => void;
  onRiderChange: (parcel: Parcel, riderId: string) => void;
  onStatusChange: (parcel: Parcel, status: string) => void;
  onHistory: (parcel: Parcel) => void; onCorrectRider: (parcel: Parcel) => void;
  onPaidToOs: (parcel: Parcel) => void; onEdit: (parcel: Parcel) => void;
};
export function DispatchTable({ visible, selected, allSelected, canDispatchEdit, riders, riderPending, statusPending, correctRiderPending, paidToOsPending, sortBy, sortDirection, onSort, canVoid, onVoid, onToggleAll, onToggleOne, onRiderChange, onStatusChange, onHistory, onCorrectRider, onPaidToOs, onEdit }: Props) {
  const { t } = useTranslation();
  const [viewportWidth, setViewportWidth] = useState(() => typeof window === "undefined" ? 1280 : window.innerWidth);
  const compact = viewportWidth < 1024;
  const phone = viewportWidth < 640;
  useEffect(() => {
    const resize = () => setViewportWidth(window.innerWidth);
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);
  // Keep the API's page and filter boundary, but put members already visible on
  // this page next to the first member. Never imply the entire group is loaded.
  const shownGroupIds = new Set<string>();
  const displayed = visible.flatMap((parcel) => {
    const groupId = parcel.linkGroup?.id;
    if (!groupId) return [parcel];
    if (shownGroupIds.has(groupId)) return [];
    shownGroupIds.add(groupId);
    return visible.filter((member) => member.linkGroup?.id === groupId);
  });
  const visibleGroupCounts = new Map<string, number>();
  for (const parcel of visible) if (parcel.linkGroup) visibleGroupCounts.set(parcel.linkGroup.id, (visibleGroupCounts.get(parcel.linkGroup.id) ?? 0) + 1);
  const grouped = visibleGroupCounts.size > 0;
  const sortable = (key: string, label: string, right = false) => (
    <th scope="col" aria-sort={!grouped && sortBy === key ? (sortDirection === "desc" ? "descending" : "ascending") : "none"} className={`whitespace-nowrap py-2 pr-2 ${right ? "text-right" : ""}`}>
      <button type="button" onClick={() => onSort(key)} className={`group inline-flex whitespace-nowrap items-center gap-1 rounded-sm text-[var(--color-text-primary)] hover:text-[var(--color-brand-strong)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus)] ${right ? "ml-auto" : ""}`}>
        {label}{sortBy === key ? (sortDirection === "desc" ? <ArrowDown aria-hidden="true" size={12} /> : <ArrowUp aria-hidden="true" size={12} />) : <ArrowUpDown aria-hidden="true" size={12} className="opacity-0 transition-opacity group-hover:opacity-40 group-focus-visible:opacity-40" />}
      </button>
    </th>
  );
  const sortOptions = [
    ["trackingNumber", t("tracking")],
    ["orderId", t("orderId")],
    ["pickupDate", t("pickupDate")],
    ["shopName", t("merchant")],
    ["customerName", t("customer")],
    ["township", t("township")],
    ["deliveryFee", t("fee")],
    ["codAmount", t("cod")],
    ["riderName", t("rider")],
    ["status", t("status")],
  ] as const;
  const cardSortControls = <fieldset className="mt-3 min-w-0 rounded-xl border border-[var(--color-border)] bg-[var(--color-canvas)]/50 px-3 py-2.5">
    <legend className="px-1 text-xs font-semibold text-[var(--color-text-secondary)]">{t("sortBy")}</legend>
    <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1 [scrollbar-width:thin]">
      {sortOptions.map(([key, label]) => <Button key={key} variant={sortBy === key ? "secondary" : "ghost"} size="compact" type="button" aria-label={sortBy === key ? `${label}, ${t(sortDirection === "desc" ? "descending" : "ascending")}` : label} aria-pressed={sortBy === key} onClick={() => onSort(key)} className={sortBy === key ? "border-[var(--color-brand)] bg-[var(--color-brand-subtle)] text-[var(--color-brand-strong)]" : "border-transparent text-[var(--color-text-secondary)]"}>
        {label}{sortBy === key && (sortDirection === "desc" ? <ArrowDown aria-hidden="true" size={13} /> : <ArrowUp aria-hidden="true" size={13} />)}
      </Button>)}
    </div>
  </fieldset>;
  const cardSelectionControl = <label className="inline-flex min-h-10 shrink-0 cursor-pointer items-center gap-2 rounded-lg px-2 text-sm font-semibold text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-raised)] focus-within:ring-2 focus-within:ring-[var(--color-focus)]">
    <input aria-label={t("selectAll")} type="checkbox" checked={allSelected} onChange={onToggleAll} className="size-4 accent-sky-600" />
    <span>{t("selectAll")}</span>
  </label>;
  const cards = <ul aria-label={t("dispatchParcels")} className="mt-3 grid list-none gap-3 p-0 lg:grid-cols-2 2xl:gap-4">
    {displayed.map((p) => {
      const canCorrectRider = p.status === "DELIVERED" && Boolean(p.rider?.id) && !p.linkGroup;
      const canEditFields = fieldEditableStatuses.has(p.status) && !p.linkGroup;
      const rescheduled = isDateChangeReason(p.reasonCode);
      const statusText = statusLabel(t, p.status);
      const cardInformation = <>
        {p.orderId?.trim() && <p className="mt-1 text-xs text-[var(--color-text-muted)]">{t("orderId")}: <span className="break-all font-mono" title={p.orderId}>{p.orderId}</span></p>}
        {rescheduled && <p className="mt-1 text-xs font-semibold text-[var(--color-warning)]">{t("dateChangeAlert")}</p>}
        {p.customerPhone && <a href={`tel:${p.customerPhone}`} className="mt-0.5 inline-block text-xs text-[var(--color-brand-strong)] underline-offset-2 hover:underline">{p.customerPhone}</a>}
        <p className="mt-1 text-xs text-[var(--color-text-secondary)]" title={[p.batch.shop.name, formatPickupDate(p), p.township].filter(Boolean).join(" · ")}>{p.batch.shop.name} · {formatPickupDate(p)}{p.township ? ` · ${p.township}` : ""}</p>
        {p.linkGroup && <p className="mt-1 text-xs font-semibold text-[var(--color-brand-strong)]">{t("linkedGroupTotalFee", { amount: money(p.linkGroup.totalDeliveryFee) })}</p>}
      </>;
      const cardControls = <>
        <div className="mt-4 grid grid-cols-2 gap-3 rounded-xl bg-[var(--color-surface-raised)] p-3 text-sm">
          <div><p className="text-xs font-medium text-[var(--color-text-muted)]">{t("rider")}</p><select aria-label={`${t("rider")} ${p.trackingNumber}`} value={p.rider?.id ?? ""} disabled={!canDispatchEdit || riderPending} onChange={(e) => void onRiderChange(p, e.target.value)} className={`${controlSm} mt-1 min-h-10 w-full`}><option value="">{t("unassigned")}</option>{riders.map((rider) => <option key={rider.id} value={rider.id}>{rider.user.name}</option>)}</select></div>
          <div className="text-right"><p className="text-xs font-medium text-[var(--color-text-muted)]">{t("cod")}</p><p className="mt-1 font-bold tabular-nums text-[var(--color-text-primary)]">{money(p.codAmount)} MMK</p><p className="text-xs text-[var(--color-text-secondary)]">{t("fee")}: {money(p.deliveryFee)} MMK</p></div>
        </div>
        <label className="mt-3 block text-xs font-semibold text-[var(--color-text-secondary)]">{t("status")}<select aria-label={`${t("status")} ${p.trackingNumber}`} value={p.status} disabled={!canDispatchEdit || statusPending} onChange={(e) => onStatusChange(p, e.target.value)} className={`${controlSm} mt-1 min-h-10 w-full`}>{ALL_STATUSES.map((status) => <option key={status} value={status}>{statusLabel(t, status)}</option>)}</select></label>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button type="button" variant="outlined" size="compact" aria-label={`${t("viewFieldHistory")} ${p.trackingNumber}`} onClick={() => onHistory(p)}>{t("history")}</Button>
          {canVoid && p.status === "CREATED" && !p.rider?.id && !p.linkGroup && p.batch.id && <Button type="button" variant="danger" size="compact" aria-label={t("parcelVoidActionName", { tracking: p.trackingNumber })} onClick={() => onVoid(p)}>{t("parcelVoidAction")}</Button>}
          {canCorrectRider && <Button type="button" variant="outlined" size="compact" aria-label={`${t("correctRider")} ${p.trackingNumber}`} disabled={!canDispatchEdit || correctRiderPending} onClick={() => onCorrectRider(p)} className="border-[var(--color-warning)]/40 bg-[var(--color-warning-subtle)] text-[var(--color-warning)]">{t("correctRider")}</Button>}
          {p.status === "DELIVERED" && p.linkGroup && p.collectionMode !== "PAID_BY_OS" && <Button type="button" variant="outlined" size="compact" aria-label={`${t("deliveredPaidToOs")} ${p.trackingNumber}`} disabled={!canDispatchEdit || paidToOsPending} onClick={() => onPaidToOs(p)} className="border-[var(--color-information)]/40 bg-[var(--color-information-subtle)] text-[var(--color-information)]">{t("deliveredPaidToOs")}</Button>}
          <Button type="button" variant="outlined" size="compact" aria-label={`${t("editParcel")} ${p.trackingNumber}`} disabled={!canDispatchEdit} title={!canDispatchEdit ? t("parcelEditForbidden") : p.linkGroup ? t("selectedParcelsNotLinkable") : !canEditFields ? t("parcelEditDisabled") : t("editParcel")} onClick={() => canDispatchEdit && onEdit(p)} className="border-[var(--color-brand)] text-[var(--color-brand-strong)]"><Pencil aria-hidden="true"/>{t("edit")}</Button>
        </div>
      </>;
      return <li key={p.id} data-selected={selected.includes(p.id) || undefined} className={`rounded-2xl border p-4 transition-colors sm:p-5 ${selected.includes(p.id) ? "border-[var(--color-brand)] bg-[var(--color-brand-subtle)]/50 ring-1 ring-[var(--color-brand)]/30" : "border-[var(--color-border)] bg-[var(--color-surface)] hover:border-[var(--color-brand)]/40"}`}>
        <div className="flex items-start gap-3">
          <label className="-ml-2 -mt-2 grid size-11 shrink-0 cursor-pointer place-items-center"><input aria-label={`${t("select")} ${p.trackingNumber}`} type="checkbox" checked={selected.includes(p.id)} onChange={() => onToggleOne(p.id)} className="size-5 accent-sky-600" /></label>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <ParcelDetailsButton id={p.id} trackingNumber={p.trackingNumber} tone={rescheduled ? "warning" : "default"} title={rescheduled ? [t("dateChangeAlert"), p.plannedDeliveryDate ? `${t("plannedDeliveryDate")}: ${p.plannedDeliveryDate.slice(0, 10)}` : null, `${t("cod")}: ${money(p.codAmount)} MMK`].filter(Boolean).join(" · ") : undefined}>
                <span className="break-all font-mono text-sm font-bold">{p.trackingNumber}</span>
              </ParcelDetailsButton>
              <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${p.status === "DELIVERED" ? "bg-[var(--color-success-subtle)] text-[var(--color-success)]" : p.status === "PENDING_RETURN" || p.status === "FAILED" || p.status === "REJECTED" ? "bg-[var(--color-warning-subtle)] text-[var(--color-warning)]" : "bg-[var(--color-brand-subtle)] text-[var(--color-brand-strong)]"}`}>{statusText}</span>
            </div>
            <div className="mt-2 flex min-w-0 items-center justify-between gap-3 sm:block">
              <p className="min-w-0 truncate font-semibold text-[var(--color-text-primary)]" title={p.customerName}>{p.customerName}</p>
              <span className="shrink-0 text-xs font-bold tabular-nums text-[var(--color-text-primary)] sm:hidden">{money(p.codAmount)} MMK</span>
            </div>
            {phone ? <>
            <p className="mt-1 break-words text-xs text-[var(--color-text-secondary)]">{p.township || "—"} · {p.rider?.user?.name ?? t("unassigned")}</p>
            <details className="mt-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-canvas)]/40 sm:hidden">
              <summary className="flex min-h-10 cursor-pointer items-center justify-between gap-3 px-3 text-sm font-semibold text-[var(--color-text-secondary)] focus-visible:outline-2 focus-visible:outline-[var(--color-focus)]">{t("dispatchParcelDetails")}</summary>
              <div className="border-t border-[var(--color-border)] p-3">{cardInformation}{cardControls}</div>
            </details>
            </> : <>{cardInformation}{cardControls}</>}
          </div>
        </div>
      </li>;
    })}
  </ul>;
  return (
          <>
          {compact ? <><div className="mt-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-3 pb-2 shadow-[var(--shadow-card)]">{cardSelectionControl}{cardSortControls}</div>{cards}</> : <div className="mt-2 overflow-x-auto rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] shadow-[var(--shadow-card)]">
            {visibleGroupCounts.size > 0 && <p className="border-b border-[var(--color-border)] bg-[var(--color-accent-cyan-subtle)]/55 px-4 py-2.5 text-xs text-[var(--color-text-secondary)]">{t("linkedGroupPageOnly")} {t("linkedGroupConfiguredFeeHelp")}</p>}
            <table className="w-full min-w-[1280px] table-fixed border-collapse text-left text-[13px]">
              <colgroup>
                <col style={{ width: 36 }} />
                <col style={{ width: 30 }} />
                <col style={{ width: 132 }} />
                <col style={{ width: 84 }} />
                <col style={{ width: 84 }} />
                <col style={{ width: 100 }} />
                <col style={{ width: 135 }} />
                <col style={{ width: 94 }} />
                <col style={{ width: 62 }} />
                <col style={{ width: 80 }} />
                <col style={{ width: 80 }} />
                <col style={{ width: 114 }} />
                <col style={{ width: 124 }} />
                <col style={{ width: 125 }} />
              </colgroup>
              <thead>
                <tr className="sticky top-0 z-10 border-b border-[var(--color-border)] bg-[var(--color-surface-raised)] text-[10px] font-semibold uppercase tracking-[.08em] text-[var(--color-text-primary)]">
                  <th scope="col" className="whitespace-nowrap py-2 pl-4 pr-2">
                    <input aria-label={t("selectAll")} type="checkbox" checked={allSelected} onChange={onToggleAll} className="size-4 accent-sky-600" />
                  </th>
                  <th scope="col" className="whitespace-nowrap py-2 pr-2">#</th>
                  {sortable("trackingNumber", t("tracking"))}
                  {sortable("orderId", t("orderId"))}
                  {sortable("pickupDate", t("pickupDate"))}
                  {sortable("shopName", t("merchant"))}
                  {sortable("customerName", t("customer"))}
                  {sortable("township", t("township"))}
                  {sortable("deliveryFee", t("fee"), true)}
                  {sortable("codAmount", t("cod"), true)}
                  <th scope="col" className="whitespace-nowrap py-2 pr-2 text-right">{t("total")}</th>
                  {sortable("riderName", t("rider"))}
                  {sortable("status", t("status"))}
                  <th scope="col" className="whitespace-nowrap py-2 pr-3 text-right">{t("edit")}</th>
                </tr>
              </thead>
              <tbody>
                {displayed.map((p, index) => {
                  const fee = p.deliveryFee ?? 0;
                  const total = p.codAmount + fee;
                  const canEditFields = fieldEditableStatuses.has(p.status) && !p.linkGroup;
                  const canCorrectRider = p.status === "DELIVERED" && Boolean(p.rider?.id) && !p.linkGroup;
                  const groupId = p.linkGroup?.id;
                  const previousInGroup = Boolean(groupId && index > 0 && displayed[index - 1]?.linkGroup?.id === groupId);
                  const nextInGroup = Boolean(groupId && index + 1 < displayed.length && displayed[index + 1]?.linkGroup?.id === groupId);
                  const showBracket = Boolean(groupId && (previousInGroup || nextInGroup));
                  const rescheduled = isDateChangeReason(p.reasonCode);
                  const pickupDate = formatPickupDate(p);
                  const trackingHint = rescheduled ? [t("dateChangeAlert"), p.plannedDeliveryDate ? `${t("plannedDeliveryDate")}: ${p.plannedDeliveryDate.slice(0, 10)}` : null, `${t("cod")}: ${money(p.codAmount)} MMK`].filter(Boolean).join(" · ") : undefined;
                  const linkedHint = groupId ? t("linkedGroupShortHint", { count: visibleGroupCounts.get(groupId) ?? 1, amount: money(p.linkGroup?.totalDeliveryFee) }) : undefined;
  return (
                    <tr key={p.id} aria-selected={selected.includes(p.id)} className={`h-[50px] border-b border-[var(--color-border)]/80 transition-colors duration-[var(--motion-duration-quick)] ${selected.includes(p.id) ? "bg-[var(--color-brand-subtle)] ring-1 ring-inset ring-[var(--color-brand)]/20" : groupId ? "bg-[var(--color-brand-subtle)]/25 hover:bg-[var(--color-brand-subtle)]/70" : "even:bg-[var(--color-canvas)]/30 hover:bg-[var(--color-surface-raised)]"}`}>
                      <td className="relative py-1.5 pl-4 pr-2">
                        {showBracket && (
                          <span
                            aria-hidden="true"
                            className={`pointer-events-none absolute inset-y-0 left-0 w-3 border-l-2 border-[var(--color-brand)] ${!previousInGroup ? "rounded-tl-md border-t-2" : ""} ${!nextInGroup ? "rounded-bl-md border-b-2" : ""}`}
                          />
                        )}
                        <input
                          aria-label={`${t("select")} ${p.trackingNumber}`}
                          type="checkbox"
                          checked={selected.includes(p.id)}
                          onChange={() => onToggleOne(p.id)}
                        />
                      </td>
                      <td className="whitespace-nowrap py-1.5 pr-2 tabular-nums text-[var(--color-text-muted)]">{index + 1}</td>
                      <td className="min-w-0 py-2 pr-2">
                        <span className="flex min-w-0 max-w-full items-center gap-1 overflow-hidden font-mono text-[12px] font-semibold"><span className="flex min-w-0 max-w-full flex-1 items-center gap-1 overflow-hidden"><span className="block min-w-0 max-w-full flex-1 overflow-hidden text-ellipsis whitespace-nowrap"><ParcelDetailsButton id={p.id} trackingNumber={p.trackingNumber} title={trackingHint ?? p.trackingNumber} tone={rescheduled ? "warning" : "default"}><span className="inline-block min-w-0 max-w-full overflow-hidden text-ellipsis align-bottom whitespace-nowrap text-[var(--color-brand)]" title={p.trackingNumber}>{p.trackingNumber}</span></ParcelDetailsButton></span>{rescheduled && <Clock3 aria-hidden="true" className="shrink-0" size={13}/>}</span>{groupId && <span role="img" aria-label={linkedHint} title={linkedHint} tabIndex={0} className="inline-flex shrink-0 rounded-sm text-[var(--color-brand-strong)] focus-visible:outline-2 focus-visible:outline-[var(--color-focus)]"><Link2 aria-hidden="true" size={13} /></span>}</span>
                        {rescheduled && <span className="mt-1 block whitespace-normal font-sans text-xs font-semibold text-amber-800 dark:text-amber-200">{t("dateChangeAlert")}</span>}
                      </td>
                      <td className="py-1.5 pr-2 font-mono text-xs text-[var(--color-text-secondary)]">
                        <span className="block truncate font-medium text-[var(--color-text-muted)]" title={p.orderId?.trim() || undefined}>{p.orderId?.trim() || "—"}</span>
                      </td>
                      <td className="whitespace-nowrap py-1.5 pr-2 text-[var(--color-text-secondary)]"><span title={pickupDate}>{pickupDate}</span></td>
                      <td className="py-1.5 pr-2 font-semibold text-[var(--color-text-primary)]"><span className="block truncate" title={p.batch.shop.name}>{p.batch.shop.name}</span></td>
                      <td className="py-1.5 pr-2"><span className="block truncate font-medium leading-4 text-[var(--color-text-primary)]" title={p.customerName}>{p.customerName}</span>{p.customerPhone && <a href={`tel:${p.customerPhone}`} title={p.customerPhone} className="block truncate text-xs leading-4 text-[var(--color-brand-strong)] hover:underline">{p.customerPhone}</a>}</td>
                      <td className="py-1.5 pr-2 text-[var(--color-text-secondary)]"><span className="block truncate" title={p.township || undefined}>{p.township || "—"}</span></td>
                      <td className="whitespace-nowrap py-1.5 pr-2 text-right tabular-nums">{p.linkGroup ? !previousInGroup ? <span className="font-semibold text-[var(--color-brand-strong)]" title={linkedHint} aria-label={t("linkedGroupTotalFee", { amount: money(p.linkGroup.totalDeliveryFee) })}>Σ {money(p.linkGroup.totalDeliveryFee)}</span> : <span title={linkedHint}>—</span> : money(p.deliveryFee)}</td>
                      <td className="whitespace-nowrap py-1.5 pr-2 text-right font-medium tabular-nums">{money(p.codAmount)}</td>
                      <td className="whitespace-nowrap py-1.5 pr-2 text-right font-bold tabular-nums text-[var(--color-text-primary)]">{p.linkGroup ? "—" : money(total)}</td>
                      <td className="py-1.5 pr-2">
                        <select
                          aria-label={`${t("rider")} ${p.trackingNumber}`}
                          value={p.rider?.id ?? ""}
                          disabled={!canDispatchEdit || riderPending}
                          title={[p.rider?.user?.name, p.status === "DELIVERED" ? t("correctRider") : null].filter(Boolean).join(" · ") || undefined}
                          onChange={(e) => void onRiderChange(p, e.target.value)}
                          className={`${controlSm} h-8 min-h-0 w-full max-w-[140px] py-0 text-[11px]`}
                        >
                          <option value="">{t("unassigned")}</option>
                          {riders.map((rider) => (
                            <option key={rider.id} value={rider.id}>
                              {rider.user.name}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-1.5 pr-2">
                        <select
                          aria-label={`${t("status")} ${p.trackingNumber}`}
                          value={p.status}
                          title={statusLabel(t, p.status)}
                          disabled={!canDispatchEdit || statusPending}
                          onChange={(e) => onStatusChange(p, e.target.value)}
                          className={`${controlSm} h-8 min-h-0 w-full max-w-[150px] py-0 text-[11px] font-semibold ${statusControlTone(p.status)}`}
                        >
                          {ALL_STATUSES.map((status) => (
                            <option key={status} value={status}>
                              {statusLabel(t, status)}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-1.5 pr-3 text-right">
                        <div className="flex flex-wrap justify-end gap-1.5">
                          <Button type="button" variant="outlined" size="compactIcon" title={t("viewFieldHistory")} aria-label={`${t("viewFieldHistory")} ${p.trackingNumber}`} onClick={()=>onHistory(p)}><Clock3 aria-hidden="true" size={14}/></Button>
                          {canVoid && p.status === "CREATED" && !p.rider?.id && !p.linkGroup && p.batch.id && <Button type="button" variant="danger" size="compactIcon" title={t("parcelVoidAction")} aria-label={t("parcelVoidActionName", { tracking: p.trackingNumber })} onClick={() => onVoid(p)}><Trash2 aria-hidden="true" size={14}/></Button>}
                          {canCorrectRider ? (
                            <Button
                              type="button"
                              variant="icon"
                              size="compactIcon"
                              aria-label={`${t("correctRider")} ${p.trackingNumber}`}
                              disabled={!canDispatchEdit || correctRiderPending}
                              title={t("correctRider")}
                              onClick={() => {
                                onCorrectRider(p);
                              }}
                              className="text-[var(--color-warning)] disabled:opacity-40"
                            >
                              <UserRoundPen aria-hidden="true" size={14} />
                            </Button>
                          ) : null}
                          {p.status === "DELIVERED" && p.linkGroup && p.collectionMode !== "PAID_BY_OS" ? (
                            <Button
                              type="button"
                              variant="icon"
                              size="compactIcon"
                              aria-label={`${t("deliveredPaidToOs")} ${p.trackingNumber}`}
                              disabled={!canDispatchEdit || paidToOsPending}
                              onClick={() => { onPaidToOs(p); }}
                              title={t("deliveredPaidToOs")}
                              className="text-[var(--color-information)] disabled:opacity-40"
                            >
                              <Banknote aria-hidden="true" size={14}/>
                            </Button>
                          ) : null}
                          <Button
                          type="button"
                          variant="icon"
                          size="compactIcon"
                          aria-label={`${t("editParcel")} ${p.trackingNumber}`}
                          disabled={!canDispatchEdit}
                          title={
                            !canDispatchEdit
                              ? t("parcelEditForbidden")
                              : !canEditFields
                                ? p.linkGroup
                                ? t("selectedParcelsNotLinkable")
                                : t("parcelEditDisabled")
                              : t("editParcel")
                          }
                          onClick={() => {
                            if (!canDispatchEdit) return;
                            onEdit(p);
                          }}
                          className="text-[var(--color-brand-strong)] disabled:opacity-40"
                        >
                          <Pencil aria-hidden="true" size={14} />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>}
          </>
  );
}
