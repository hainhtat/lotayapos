import { useMemo, useRef, useState } from "react";
import { createIdempotencyKey } from "@/lib/idempotency-key";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, RefreshCw, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { ModalPortal } from "@/components/modal-portal";
import { Button } from "@/components/ui/button";
import { ParcelDetailsButton } from "@/components/parcel-details";
import { canConfirmPhysicalReturnSelection, canConfirmPhysicalReturnsForRole } from "@/features/dispatch/physical-return-eligibility";
import { useAuth } from "@/app/auth";
import { ApiError, api, apiRaw } from "@/lib/api";
import { hubBusinessDate } from "@/lib/business-date";
import { resolveManifestPdfFilename } from "@/lib/content-disposition";

type ReturnParcel = {
  id: string;
  trackingNumber: string;
  orderId?: string | null;
  customerName: string;
  status: string;
  codAmount: number;
  batch: { label: string; shop: { name: string } };
};

type PaidToOsPreview = {
  parcelCount: number;
  totalCod: number;
  totalFees: number;
  sections: Array<{
    riderName: string;
    parcels: Array<{
      id?: string;
      trackingNumber: string;
      customerName: string;
      shopName?: string | null;
      codAmount: number;
      deliveryFee?: number | null;
      paidToOsFeeIncluded?: boolean;
      handoverStatus?: "PENDING" | "CONFIRMED";
    }>;
  }>;
};

function isPaidToOsPreview(value: unknown): value is PaidToOsPreview {
  if (!value || typeof value !== "object") return false;
  const preview = value as Partial<PaidToOsPreview>;
  return typeof preview.parcelCount === "number" && typeof preview.totalCod === "number"
    && typeof preview.totalFees === "number" && Array.isArray(preview.sections)
    && preview.sections.every((section) => section && typeof section.riderName === "string"
      && Array.isArray(section.parcels)
      && section.parcels.every((parcel) => parcel && typeof parcel.trackingNumber === "string"
        && typeof parcel.customerName === "string" && typeof parcel.codAmount === "number"));
}

type MasterData = {
  shops?: Array<{ id: string; name: string }>;
  riders?: Array<{ id: string; user: { name: string } }>;
};

const control = "rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none transition focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20 dark:border-white/10 dark:bg-[#121416]";
const money = (value: number) => `${value.toLocaleString()} MMK`;

export function ReturnToOsWorkspace() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<string[]>([]);
  const [dateFrom, setDateFrom] = useState(hubBusinessDate());
  const [dateTo, setDateTo] = useState(hubBusinessDate());
  const [shopId, setShopId] = useState("");
  const [riderId, setRiderId] = useState("");
  const [returnOpen, setReturnOpen] = useState(false);
  const [returnDate, setReturnDate] = useState(hubBusinessDate());
  const [paidReceiptParcel, setPaidReceiptParcel] = useState<{ id: string; trackingNumber: string; amount: number } | null>(null);
  const [paidReceiptDate, setPaidReceiptDate] = useState(hubBusinessDate());
  const [message, setMessage] = useState<string | null>(null);
  const returnRequest = useRef<string | null>(null);
  const paidReceiptRequest = useRef<string | null>(null);

  const returns = useQuery({
    queryKey: ["operations-return-queue"],
    queryFn: async () => {
      const items: ReturnParcel[] = [];
      for (let page = 1; ; page += 1) {
        const response = await apiRaw(`/parcels?queue=return-to-os&page=${page}&pageSize=100`);
        const body = await response.json() as { data?: ReturnParcel[] | { items?: ReturnParcel[] }; pagination?: { totalPages?: number } };
        const pageItems = Array.isArray(body.data) ? body.data : body.data && Array.isArray(body.data.items) ? body.data.items : null;
        if (!pageItems) throw new Error("INVALID_RETURN_QUEUE_RESPONSE");
        items.push(...pageItems);
        if (pageItems.length < 100 || (body.pagination?.totalPages !== undefined && page >= body.pagination.totalPages)) return items;
      }
    },
  });
  const masters = useQuery({
    queryKey: ["master-data"],
    queryFn: () => api<MasterData>("/master-data").then((result) => result.data),
  });
  const paidBody = useMemo(() => ({
    ...(dateFrom ? { dateFrom } : {}),
    ...(dateTo ? { dateTo } : {}),
    ...(shopId ? { shopId } : {}),
    ...(riderId ? { riderId } : {}),
  }), [dateFrom, dateTo, riderId, shopId]);
  const paidToOs = useQuery({
    queryKey: ["paid-to-os-handover-preview", paidBody],
    queryFn: async () => {
      const result = await api<unknown>("/operations/parcels/paid-to-os/preview", {
      method: "POST",
      body: JSON.stringify(paidBody),
      });
      if (!isPaidToOsPreview(result.data)) throw new Error("INVALID_PAID_TO_OS_PREVIEW");
      return result.data;
    },
  });

  const download = useMutation({
    mutationFn: () => apiRaw("/operations/parcels/os-handover/pdf", {
      method: "POST",
      body: JSON.stringify({ parcelIds: selected, ...paidBody }),
    }),
    onSuccess: async (response) => {
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = resolveManifestPdfFilename(response.headers.get("Content-Disposition"));
      link.click();
      URL.revokeObjectURL(url);
      setMessage(t("combinedOsHandoverDownloaded"));
    },
    onError: (error) => setMessage(error instanceof Error ? error.message : t("loadError")),
  });

  const confirmReturns = useMutation({
    mutationFn: () => {
      returnRequest.current ??= JSON.stringify({ parcelIds: selected, businessDate: returnDate, idempotencyKey: `bulk-return-${createIdempotencyKey()}` });
      return api<{ updatedCount: number }>("/finance/os-returns/receive-bulk", { method: "POST", body: returnRequest.current });
    },
    onSuccess: async (response) => {
      returnRequest.current = null;
      setReturnOpen(false);
      setSelected([]);
      setMessage(t("osReturnReceivedCount", { count: response.data.updatedCount }));
      await Promise.all(["operations-return-queue", "os-accounts", "ledger", "dashboard"].map((key) => queryClient.invalidateQueries({ queryKey: [key] })));
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status && error.status >= 400 && error.status < 500) returnRequest.current = null;
    },
  });

  const confirmPaidReceipt = useMutation({
    mutationFn: () => {
      if (!paidReceiptParcel) throw new Error("No paid-to-OS parcel selected");
      paidReceiptRequest.current ??= JSON.stringify({ businessDate: paidReceiptDate, idempotencyKey: `paid-to-os-received-${createIdempotencyKey()}` });
      return api(`/operations/parcels/${paidReceiptParcel.id}/paid-to-os/confirm`, { method: "POST", body: paidReceiptRequest.current });
    },
    onSuccess: async () => {
      paidReceiptRequest.current = null;
      setPaidReceiptParcel(null);
      setMessage(t("paidToOsReceiptConfirmed"));
      await Promise.all(["paid-to-os-handover-preview", "os-accounts", "ledger", "dashboard", "rider-settlements"].map((key) => queryClient.invalidateQueries({ queryKey: [key] })));
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status && error.status >= 400 && error.status < 500) paidReceiptRequest.current = null;
    },
  });

  const physical = returns.data ?? [];
  const paidCount = paidToOs.data?.parcelCount ?? 0;
  const canConfirm = canConfirmPhysicalReturnsForRole(user?.role);
  const canConfirmPaid = ["SUPERADMIN", "OPERATIONS_MANAGER", "FINANCE"].includes(user?.role ?? "");
  const allPhysicalSelected = physical.length > 0 && physical.every((parcel) => selected.includes(parcel.id));
  const selectedPhysicalReturns = physical.filter((parcel) => selected.includes(parcel.id));
  const canConfirmSelectedReturns = canConfirm && canConfirmPhysicalReturnSelection(selectedPhysicalReturns, selected.length);

  return <div className="mx-auto max-w-[1500px]">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="font-display text-3xl font-bold">{t("returnToOsWorkspace")}</h1>
        <p className="mt-1 text-sm text-slate-500">{t("returnToOsFocusedDescription")}</p>
      </div>
      <button type="button" onClick={() => { void returns.refetch(); void paidToOs.refetch(); }} className={`${control} flex items-center gap-2 font-bold`}>
        <RefreshCw size={15}/>{t("refresh")}
      </button>
    </div>

    {message && <p role="status" className="mt-4 rounded-xl bg-sky-50 p-3 text-sm text-sky-900 dark:bg-sky-950/40 dark:text-sky-100">{message}</p>}

    <section className="mt-5 rounded-2xl border border-black/5 bg-white p-5 shadow-sm dark:border-white/10 dark:bg-[#181a1d]">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h2 className="font-display text-lg font-bold">{t("osHandoverParcels")}</h2><p className="mt-1 text-sm text-slate-500">{t("osHandoverParcelsHelp")}</p></div>
        {canConfirmSelectedReturns && <Button type="button" variant="outlined" size="compact" onClick={() => { confirmReturns.reset(); setReturnOpen(true); }}>{t("recordPhysicalReceiptByOs")}</Button>}
      </div>
      <p className="mt-4 text-xs text-slate-500">{t("paidToOsFilterHelp")}</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="text-xs font-bold text-slate-500">{t("dateFrom")}<input aria-label={t("dateFrom")} type="date" value={dateFrom} onChange={(event) => setDateFrom(event.target.value)} className={`${control} mt-1 w-full`}/></label>
        <label className="text-xs font-bold text-slate-500">{t("dateTo")}<input aria-label={t("dateTo")} type="date" value={dateTo} onChange={(event) => setDateTo(event.target.value)} className={`${control} mt-1 w-full`}/></label>
        <label className="text-xs font-bold text-slate-500">{t("onlineShop")}<select aria-label={t("onlineShop")} value={shopId} onChange={(event) => setShopId(event.target.value)} className={`${control} mt-1 w-full`}><option value="">{t("all")}</option>{(Array.isArray(masters.data?.shops) ? masters.data.shops : []).map((shop) => <option key={shop.id} value={shop.id}>{shop.name}</option>)}</select></label>
        <label className="text-xs font-bold text-slate-500">{t("rider")}<select aria-label={t("rider")} value={riderId} onChange={(event) => setRiderId(event.target.value)} className={`${control} mt-1 w-full`}><option value="">{t("all")}</option>{(Array.isArray(masters.data?.riders) ? masters.data.riders : []).map((rider) => <option key={rider.id} value={rider.id}>{rider.user.name}</option>)}</select></label>
      </div>
      <p className="mt-4 rounded-xl bg-sky-50 p-3 text-sm dark:bg-sky-950/40">{t("paidToOsHandoverSummary", { count: paidCount, cod: (paidToOs.data?.totalCod ?? 0).toLocaleString(), fees: (paidToOs.data?.totalFees ?? 0).toLocaleString() })}</p>
      {(returns.isError || paidToOs.isError) && <div role="alert" className="mt-4 text-sm text-rose-600">{t("loadError")} <button type="button" onClick={() => { void returns.refetch(); void paidToOs.refetch(); }} className="ml-2 underline">{t("retry")}</button></div>}
      {(returns.isLoading || paidToOs.isLoading) ? <p className="py-8 text-center">{t("loading")}</p> : !returns.isError && !paidToOs.isError && physical.length === 0 && paidCount === 0 ? <p className="py-8 text-center text-sm text-slate-500">{t("empty")}</p> :
        <div className="mt-4 max-h-[32rem] overflow-auto rounded-xl border dark:border-white/10">
          <table className="w-full min-w-[980px] text-left text-sm"><thead><tr className="border-b bg-slate-50 text-xs uppercase text-slate-500 dark:border-white/10 dark:bg-white/5"><th className="p-3"><input type="checkbox" aria-label={t("selectAllPhysicalReturns")} checked={allPhysicalSelected} onChange={(event) => setSelected(event.target.checked ? physical.map((parcel) => parcel.id) : [])}/></th><th className="p-3">{t("handoverType")}</th><th className="p-3">{t("tracking")}</th><th className="p-3">{t("merchant")}</th><th className="p-3">{t("customer")}</th><th className="p-3">{t("rider")}</th><th className="p-3 text-right">{t("cod")}</th><th className="p-3 text-right">{t("fee")}</th><th className="p-3">{t("status")}</th></tr></thead>
          <tbody>
            {physical.map((parcel) => <tr key={parcel.id} className="border-b dark:border-white/10"><td className="p-3"><input type="checkbox" aria-label={parcel.trackingNumber} checked={selected.includes(parcel.id)} onChange={(event) => setSelected((current) => event.target.checked ? [...current, parcel.id] : current.filter((id) => id !== parcel.id))}/></td><td className="p-3"><span className="rounded-full bg-amber-50 px-2 py-1 text-xs font-bold text-amber-800 dark:bg-amber-950/40 dark:text-amber-200">{t("physicalReturnsToReport")}</span></td><td className="p-3 font-mono font-bold"><ParcelDetailsButton id={parcel.id} trackingNumber={parcel.trackingNumber}/></td><td className="p-3">{parcel.batch.shop.name}</td><td className="p-3">{parcel.customerName}</td><td className="p-3">—</td><td className="p-3 text-right">{money(parcel.codAmount)}</td><td className="p-3 text-right">—</td><td className="p-3 text-xs text-amber-700">{t("awaitingOsReceipt")}</td></tr>)}
            {paidToOs.data?.sections.flatMap((section) => section.parcels.map((parcel) => <tr key={parcel.id ?? parcel.trackingNumber} className="border-b dark:border-white/10"><td className="p-3"/><td className="p-3"><span className="rounded-full bg-sky-50 px-2 py-1 text-xs font-bold text-sky-800 dark:bg-sky-950/40 dark:text-sky-200">{t("paidToOsToReport")}</span></td><td className="p-3 font-mono font-bold">{parcel.id ? <ParcelDetailsButton id={parcel.id} trackingNumber={parcel.trackingNumber}/> : parcel.trackingNumber}</td><td className="p-3">{parcel.shopName ?? "—"}</td><td className="p-3">{parcel.customerName}</td><td className="p-3">{section.riderName}</td><td className="p-3 text-right">{money(parcel.codAmount)}</td><td className="p-3 text-right">{money(parcel.paidToOsFeeIncluded ? parcel.deliveryFee ?? 0 : 0)}</td><td className="p-3">{parcel.handoverStatus === "PENDING" ? canConfirmPaid && parcel.id ? <button type="button" className="whitespace-nowrap rounded-lg border border-sky-300 px-3 py-1.5 text-xs font-bold text-sky-700 hover:bg-sky-50" onClick={() => { confirmPaidReceipt.reset(); setPaidReceiptParcel({ id: parcel.id!, trackingNumber: parcel.trackingNumber, amount: parcel.codAmount + (parcel.paidToOsFeeIncluded ? parcel.deliveryFee ?? 0 : 0) }); }}>{t("confirmPaidToOsReceived")}</button> : <span className="text-xs text-amber-700">{t("awaitingOsReceipt")}</span> : <span className="text-xs font-bold text-emerald-700">{t("receivedByOs")}</span>}</td></tr>))}
          </tbody></table>
        </div>}
    </section>

    <div className="sticky bottom-4 mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-sky-200 bg-white/95 p-4 shadow-lg backdrop-blur dark:border-sky-900 dark:bg-[#181a1d]/95">
      <p className="text-sm"><strong>{selected.length}</strong> {t("physicalReturnsSelected")} · <strong>{paidCount}</strong> {t("paidToOsIncluded")}</p>
      <button type="button" disabled={download.isPending || (!selected.length && !paidCount)} onClick={() => download.mutate()} className="flex items-center gap-2 rounded-xl bg-sky-600 px-5 py-3 text-sm font-bold text-white disabled:opacity-40"><Download size={16}/>{t(download.isPending ? "loading" : "downloadCombinedOsHandover")}</button>
    </div>

    {returnOpen && <ModalPortal><div className="fixed inset-0 z-[100] grid place-items-center bg-black/55 p-4"><form role="dialog" aria-modal="true" aria-labelledby="return-bulk-title" onSubmit={(event) => { event.preventDefault(); if (!confirmReturns.isPending) confirmReturns.mutate(); }} className="relative w-full max-w-lg rounded-2xl bg-white p-5 shadow-xl dark:bg-[#181a1d]"><button type="button" aria-label={t("close")} onClick={() => setReturnOpen(false)} className="absolute right-3 top-3 grid size-10 place-items-center rounded-lg text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/10"><X size={18}/></button><h2 id="return-bulk-title" className="pr-10 text-lg font-bold">{t("confirmPhysicalReturnReceipt")}</h2><p className="mt-2 text-sm text-slate-500">{t("confirmPhysicalReturnReceiptHelp", { count: selected.length })}</p><p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-slate-600 dark:bg-amber-950/30 dark:text-slate-300">{t("physicalReturnWorkflowDistinction")}</p><label className="mt-3 block text-xs font-semibold">{t("businessDate")}<input required type="date" value={returnDate} onChange={(event) => setReturnDate(event.target.value)} className={`${control} mt-1 w-full`}/></label>{confirmReturns.isError && <p role="alert" className="mt-3 text-sm text-rose-600">{confirmReturns.error instanceof Error ? confirmReturns.error.message : t("loadError")}</p>}<div className="mt-4 flex justify-end gap-2"><Button type="button" variant="outlined" size="compact" onClick={() => setReturnOpen(false)}>{t("cancel")}</Button><Button type="submit" variant="primary" size="compact" disabled={confirmReturns.isPending}>{t(confirmReturns.isPending ? "loading" : "confirmPhysicalReturnReceipt")}</Button></div></form></div></ModalPortal>}
    {paidReceiptParcel && <ModalPortal><div className="fixed inset-0 z-[100] grid place-items-center bg-black/55 p-4"><form role="dialog" aria-modal="true" aria-labelledby="paid-receipt-title" onSubmit={(event) => { event.preventDefault(); if (!confirmPaidReceipt.isPending) confirmPaidReceipt.mutate(); }} className="relative w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl dark:bg-[#181a1d]"><button type="button" aria-label={t("close")} onClick={() => setPaidReceiptParcel(null)} className="absolute right-4 top-4 p-2"><X size={18}/></button><h2 id="paid-receipt-title" className="text-xl font-bold">{t("confirmPaidToOsReceived")}</h2><p className="mt-3 text-sm text-slate-500">{t("confirmPaidToOsReceivedHelp", { tracking: paidReceiptParcel.trackingNumber, amount: money(paidReceiptParcel.amount) })}</p><label className="mt-4 block text-sm font-bold">{t("businessDate")}<input required type="date" value={paidReceiptDate} onChange={(event) => { paidReceiptRequest.current = null; setPaidReceiptDate(event.target.value); }} className={`${control} mt-1 w-full`}/></label>{confirmPaidReceipt.isError && <p role="alert" className="mt-3 text-sm text-rose-600">{confirmPaidReceipt.error instanceof Error ? confirmPaidReceipt.error.message : t("loadError")}</p>}<div className="mt-5 flex justify-end gap-2"><button type="button" onClick={() => setPaidReceiptParcel(null)} className={control}>{t("cancel")}</button><button disabled={confirmPaidReceipt.isPending} className="rounded-lg bg-sky-600 px-4 py-2 font-bold text-white disabled:opacity-40">{t(confirmPaidReceipt.isPending ? "loading" : "confirmPaidToOsReceived")}</button></div></form></div></ModalPortal>}
  </div>;
}
