import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { api } from "@/lib/api";

type PendingReturn = {
  id: string;
  trackingNumber: string;
  status: string;
  advanceAmount: number;
  recoverableAmount: number;
  priorOffsetAmount: number;
  returnDueAt: string | null;
  batch: { id: string; label: string };
  shop: { id: string; name: string };
};

type PendingReturnsResponse = {
  items: PendingReturn[];
  summary: { count: number; totalRecoverableAmount: number };
};

function formatDate(value: string | null, locale: string) {
  if (!value) return "—";
  return new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(new Date(value));
}

export function AuditorPendingReturnsPanel() {
  const { t, i18n } = useTranslation();
  const pendingReturns = useQuery({
    queryKey: ["os-pending-returns", "auditor"],
    queryFn: () => api<PendingReturnsResponse>("/finance/os-pending-returns").then((response) => response.data),
  });
  const items = pendingReturns.data?.items ?? [];
  const summary = pendingReturns.data?.summary ?? { count: 0, totalRecoverableAmount: 0 };
  const locale = i18n.resolvedLanguage === "my" ? "my-MM" : "en-US";
  const money = (amount: number) => `${amount.toLocaleString(locale)} MMK`;

  return <section id="os-pending-returns" className="mt-6 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 shadow-sm sm:p-6" aria-labelledby="auditor-pending-returns-heading">
    <div className="max-w-3xl">
      <h2 id="auditor-pending-returns-heading" className="text-lg font-bold">{t("osPendingReturns")}</h2>
      <p className="mt-1 text-sm text-[var(--color-text-secondary)]">{t("osPendingReturnsDescription")}</p>
    </div>
    {pendingReturns.isLoading ? <p role="status" className="py-10 text-center text-sm text-[var(--color-text-secondary)]">{t("loading")}</p>
      : pendingReturns.isError ? <div className="py-10 text-center" role="alert">
        <p className="text-sm text-[var(--color-danger)]">{t("osPendingReturnsLoadError")}</p>
        <button type="button" onClick={() => void pendingReturns.refetch()} className="mt-3 min-h-11 rounded-lg px-3 text-sm font-bold text-[var(--color-brand-strong)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-focus)]">{t("retry")}</button>
      </div>
      : items.length === 0 ? <p className="py-10 text-center text-sm text-[var(--color-text-secondary)]">{t("noOsPendingReturns")}</p>
      : <div className="mt-5 overflow-x-auto">
        <table className="w-full min-w-[760px] text-left text-sm">
          <thead><tr className="border-b border-[var(--color-border)] text-xs uppercase tracking-wide text-[var(--color-text-muted)]">
            <th className="pb-3 pr-3">{t("tracking")}</th><th className="pb-3 pr-3">{t("batch")}</th><th className="pb-3 pr-3">{t("onlineShop")}</th><th className="pb-3 pr-3">{t("status")}</th><th className="pb-3 pr-3 text-right">{t("originalAdvance")}</th><th className="pb-3 pr-3 text-right">{t("recoverableAmount")}</th><th className="pb-3 text-right">{t("returnDue")}</th>
          </tr></thead>
          <tbody>{items.map((item) => <tr key={item.id} className="border-b border-[var(--color-border)] last:border-0">
            <td className="py-3 pr-3 font-semibold">{item.trackingNumber}</td><td className="py-3 pr-3">{item.batch.label}</td><td className="py-3 pr-3">{item.shop.name}</td><td className="py-3 pr-3">{t(item.status === "PENDING_RETURN" ? "pendingReturn" : item.status.toLowerCase())}</td><td className="py-3 pr-3 text-right tabular-nums">{money(item.advanceAmount)}</td><td className="py-3 pr-3 text-right font-semibold tabular-nums">{money(item.recoverableAmount)}</td><td className="py-3 text-right">{formatDate(item.returnDueAt, locale)}</td>
          </tr>)}</tbody>
          <tfoot><tr className="border-t border-[var(--color-border)] font-bold"><td colSpan={4} className="py-3">{t("osPendingReturnsSummary", { count: summary.count })}</td><td/><td className="py-3 pr-3 text-right tabular-nums">{money(summary.totalRecoverableAmount)}</td><td/></tr></tfoot>
        </table>
      </div>}
  </section>;
}
