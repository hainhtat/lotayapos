import { useTranslation } from "react-i18next";
import { manifestStatusLabelKey, type ManifestStatusKey } from "@/lib/manifest-filters";
import { ParcelDetailsButton } from "@/components/parcel-details";

export type ManifestPreviewParcel = {
  id?: string;
  trackingNumber: string;
  orderId?: string | null;
  status: string;
  customerName: string;
  customerPhone?: string | null;
  address: string;
  township?: string | null;
  zone?: string | null;
  codAmount: number;
  actualCodCollected?: number | null;
  deliveryFee?: number | null;
  collectionMode?: string | null;
  paidToOsFeeIncluded?: boolean | null;
  commissionAmount?: number | null;
  linkGroup?: { id: string; totalDeliveryFee: number; parcelStatuses?: string[] } | null;
  /** Final rider-payable total for the linked group; present on every group member. */
  linkGroupTotal?: number | null;
  batchLabel?: string;
  shopName?: string;
  pickupDate?: string;
};

export type ManifestPreviewSection = {
  riderId?: string;
  riderName: string;
  hubName?: string;
  parcels: ManifestPreviewParcel[];
};

export type ManifestPreviewSummary = {
  parcelCount: number;
  delivered: number;
  partial: number;
  failed: number;
  rejected: number;
  pendingReturn: number;
  toDeliver: number;
  totalCod: number;
  totalFees: number;
  totalAmount?: number;
  riderCod?: number;
  riderFees?: number;
  paidToOs?: number;
  commission?: number;
  riderPayable?: number;
};

export type ManifestPreviewData = {
  sections: ManifestPreviewSection[];
  summary: ManifestPreviewSummary;
  riderCount: number;
  parcelCount: number;
};

const chip = "rounded-xl border border-slate-200 bg-white px-4 py-3 dark:border-white/10 dark:bg-[#121416]";

export function DeliveryStatusPanel({
  preview,
  loading,
  error,
  onRetry,
}: {
  preview?: ManifestPreviewData | null;
  loading?: boolean;
  error?: boolean;
  onRetry?: () => void;
}) {
  const { t } = useTranslation();
  if (loading) return <p className="py-6 text-sm text-slate-500">{t("loading")}</p>;
  if (error) {
    return (
      <button type="button" onClick={onRetry} className="rounded-xl border px-4 py-2 text-sm font-bold">
        {t("retry")}
      </button>
    );
  }
  if (!preview || preview.parcelCount === 0) {
    return <p className="py-6 text-center text-sm text-slate-400">{t("empty")}</p>;
  }
  const stats = [
    { key: "totalParcels", value: preview.summary.parcelCount },
    { key: "toDeliver", value: preview.summary.toDeliver },
    { key: "delivered", value: preview.summary.delivered },
    { key: "partial", value: preview.summary.partial },
    { key: "failed", value: preview.summary.failed },
    { key: "rejected", value: preview.summary.rejected },
    { key: "pendingReturn", value: preview.summary.pendingReturn },
  ];
  const riderCod = preview.summary.riderCod ?? preview.summary.totalCod;
  const riderFees = preview.summary.riderFees ?? preview.summary.totalFees;
  const paidToOs = preview.summary.paidToOs ?? 0;
  const commission = preview.summary.commission ?? 0;
  const riderPayable = preview.summary.riderPayable ?? riderCod + riderFees - commission;
  const displayedGroups = new Set<string>();
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-7">
        {stats.map((stat) => (
          <div key={stat.key} className={chip}>
            <p className="text-xs font-bold uppercase text-slate-500">{t(stat.key)}</p>
            <p className="mt-1 text-xl font-bold">{stat.value}</p>
          </div>
        ))}
      </div>
      <p className="text-sm text-slate-500">
        {t("cod")}: {riderCod.toLocaleString()} MMK · {t("riderFee")}: {riderFees.toLocaleString()} MMK · {t("paidToOs")}: -{paidToOs.toLocaleString()} MMK · {t("commission")}: -{commission.toLocaleString()} MMK · {t("riderPayable")}: {riderPayable.toLocaleString()} MMK
      </p>
      <div className="max-h-[28rem] overflow-auto rounded-xl border border-slate-200 dark:border-white/10">
        <table className="w-full min-w-[1080px] text-left text-sm">
          <thead className="sticky top-0 bg-slate-50 text-xs uppercase text-slate-500 dark:bg-[#222529]">
            <tr>
              <th className="px-3 py-2">{t("rider")}</th>
              <th className="px-3 py-2">{t("tracking")}</th>
              <th className="px-3 py-2">{t("orderId")}</th>
              <th className="px-3 py-2">{t("customer")}</th>
              <th className="px-3 py-2">{t("township")}</th>
              <th className="px-3 py-2">{t("status")}</th>
              <th className="px-3 py-2 text-right">{t("cod")}</th>
              <th className="px-3 py-2 text-right">{t("riderFee")}</th>
              <th className="px-3 py-2 text-right">{t("paidToOs")}</th>
              <th className="px-3 py-2 text-right">{t("commission")}</th>
              <th className="px-3 py-2 text-right">{t("riderPayable")}</th>
            </tr>
          </thead>
          <tbody>
            {preview.sections.flatMap((section) =>
              section.parcels.map((parcel) => {
                const paidToOsParcel = parcel.collectionMode === "PAID_BY_OS";
                const groupId = parcel.linkGroup?.id;
                const firstLinked = !groupId || !displayedGroups.has(groupId);
                if (groupId) displayedGroups.add(groupId);
                const groupComplete = !parcel.linkGroup?.parcelStatuses || parcel.linkGroup.parcelStatuses.every((status) => status === "DELIVERED");
                const fee = groupId ? (firstLinked && groupComplete ? parcel.linkGroup?.totalDeliveryFee ?? 0 : 0) : parcel.deliveryFee ?? 0;
                const paidToOsAmount = paidToOsParcel ? parcel.codAmount + (parcel.paidToOsFeeIncluded ? fee : 0) : 0;
                const parcelCod = parcel.status === "PARTIAL" ? parcel.actualCodCollected ?? 0 : parcel.codAmount;
                const riderGross = (paidToOsParcel ? 0 : parcelCod) + (paidToOsParcel && parcel.paidToOsFeeIncluded ? 0 : fee);
                const parcelPayable = riderGross - (parcel.commissionAmount ?? 0);
                const riderPayable = groupId ? (firstLinked ? parcel.linkGroupTotal ?? parcelPayable : null) : parcelPayable;
                return (
                  <tr key={`${section.riderName}-${parcel.trackingNumber}`} className="border-t dark:border-white/10">
                    <td className="px-3 py-2 font-semibold">{section.riderName}</td>
                    <td className="px-3 py-2 font-bold">{parcel.id ? <ParcelDetailsButton id={parcel.id} trackingNumber={parcel.trackingNumber} /> : parcel.trackingNumber}</td>
                    <td className="px-3 py-2">{parcel.orderId || "—"}</td>
                    <td className="px-3 py-2">{parcel.customerName}</td>
                    <td className="px-3 py-2">{parcel.township || "—"}</td>
                    <td className="px-3 py-2">
                      <span>{t(manifestStatusLabelKey(parcel.status as ManifestStatusKey))}</span>
                      {paidToOsParcel && <span className="block text-xs font-semibold text-amber-700">{t("paidToOs")}</span>}
                    </td>
                    <td className="px-3 py-2 text-right">{paidToOsParcel ? "—" : parcelCod.toLocaleString()}</td>
                    <td className="px-3 py-2 text-right">{groupId && !firstLinked ? "—" : paidToOsParcel && parcel.paidToOsFeeIncluded ? "—" : fee.toLocaleString()}</td>
                    <td className="px-3 py-2 text-right text-amber-700">{paidToOsAmount ? `-${paidToOsAmount.toLocaleString()}` : "—"}</td>
                    <td className="px-3 py-2 text-right text-amber-700">{parcel.commissionAmount ? `-${parcel.commissionAmount.toLocaleString()}` : "—"}</td>
                    <td className={`px-3 py-2 text-right font-bold ${riderPayable != null && riderPayable < 0 ? "text-amber-700" : ""}`}>{riderPayable == null ? "—" : riderPayable.toLocaleString()}</td>
                  </tr>
                );
              }),
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
