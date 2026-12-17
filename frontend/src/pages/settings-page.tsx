import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { api } from "@/lib/api";
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Search, X } from "lucide-react";
import { ReasonCodesSection } from "./reason-codes-section";
import { UserAdminSection } from "./user-admin-section";
import { useAuth } from "@/app/auth";
import { NavLink } from "react-router-dom";
import { notifySuccess } from "@/lib/notifications";
import { InitialRiderCompensationRules, type InitialCompensationRule } from "./initial-rider-compensation-rules";

type Hub = { id: string; name: string };
type Shop = { id: string; name: string };
type Zone = { id: string; name: string; hubId: string };
type PayModel = "PERCENTAGE" | "SALARY" | "SALARY_PLUS_PERCENTAGE";
type Rider = {
  id: string;
  user: { name: string; username?: string | null; email: string };
  hubId?: string | null;
  hub?: { name: string } | null;
  payModel?: PayModel | null;
  commissionRateBps?: number | null;
  monthlySalary?: number | null;
};
type Data = { hubs: Hub[]; shops: Shop[]; zones: Zone[]; riders: Rider[] };
type RiderList = { items: Rider[]; pagination: { page: number; pageSize: number; total: number; totalPages: number } };
type RiderForm = {
  name: string;
  username: string;
  email: string;
  password: string;
  hubId: string;
  payModel: PayModel;
  commissionPercent: string;
  monthlySalary: string;
};
const emptyRider: RiderForm = {
  name: "",
  username: "",
  email: "",
  password: "",
  hubId: "",
  payModel: "PERCENTAGE",
  commissionPercent: "40",
  monthlySalary: "",
};
const PAY_MODELS: PayModel[] = ["PERCENTAGE", "SALARY", "SALARY_PLUS_PERCENTAGE"];
function needsCommission(model: PayModel) {
  return model === "PERCENTAGE" || model === "SALARY_PLUS_PERCENTAGE";
}
function needsSalary(model: PayModel) {
  return model === "SALARY" || model === "SALARY_PLUS_PERCENTAGE";
}
function payPayload(form: Pick<RiderForm, "payModel" | "commissionPercent" | "monthlySalary">) {
  return {
    payModel: form.payModel,
    commissionRateBps: needsCommission(form.payModel) ? Math.round(Number(form.commissionPercent) * 100) : 0,
    monthlySalary: needsSalary(form.payModel) ? Number(form.monthlySalary) : 0,
  };
}
function isValidPay(form: Pick<RiderForm, "payModel" | "commissionPercent" | "monthlySalary">) {
  if (needsCommission(form.payModel)) {
    const percent = Number(form.commissionPercent);
    if (!Number.isFinite(percent) || percent < 0 || percent > 100) return false;
  }
  if (needsSalary(form.payModel)) {
    if (!/^\d+$/.test(form.monthlySalary)) return false;
  }
  return true;
}
type Township = {
  id: string;
  nameEn: string;
  nameMy?: string | null;
  deliveryFee: number | null;
  district?: { nameEn: string; regionState?: { nameEn: string } };
};

const control =
  "min-h-10 w-full min-w-0 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition focus:border-[#0098FF] focus:ring-2 focus:ring-[#0098FF]/15 dark:border-white/10 dark:bg-[#121416] dark:text-slate-100";
const primaryAction = "inline-flex min-h-10 items-center justify-center rounded-lg bg-[#171B23] px-4 text-sm font-semibold text-white transition hover:bg-[#252b36] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0098FF] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50";

export type SettingsSection = "locations" | "shops" | "riders" | "reason-codes" | "users";

const settingsSections: Array<{ section: SettingsSection; label: string }> = [
  { section: "locations", label: "settingsLocations" },
  { section: "shops", label: "onlineShops" },
  { section: "riders", label: "riders" },
  { section: "reason-codes", label: "reasonCodeManagement" },
  { section: "users", label: "settingsUsers" },
];

export function SettingsPage({ section = "locations" }: { section?: SettingsSection }) {
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const qc = useQueryClient();
  const query = useQuery({ queryKey: ["master-data", "settings"], queryFn: () => api<Data>("/master-data?includeRiders=false").then((r) => r.data) });
  const townships = useQuery({
    queryKey: ["locations", "townships", "all"],
    queryFn: () => api<Township[]>("/master-data/locations/townships").then((r) => r.data),
  });
  const [hub, setHub] = useState("");
  const [shop, setShop] = useState("");
  const [zone, setZone] = useState({ name: "", hubId: "", townshipId: "" });
  const [rider, setRider] = useState<RiderForm>(emptyRider);
  const [riderDialogOpen, setRiderDialogOpen] = useState(false);
  const [riderSearch, setRiderSearch] = useState("");
  const [debouncedRiderSearch, setDebouncedRiderSearch] = useState("");
  const [riderPage, setRiderPage] = useState(1);
  const [riderPageSize, setRiderPageSize] = useState(10);
  const [initialCompensationRules, setInitialCompensationRules] = useState<InitialCompensationRule[]>([]);
  const [compensationRulesReady, setCompensationRulesReady] = useState(false);
  const [salaryVariableOptIn, setSalaryVariableOptIn] = useState(false);
  const [identityEdit, setIdentityEdit] = useState<{ id: string; name: string; hubId: string }>({ id: "", name: "", hubId: "" });
  const [riderFormError, setRiderFormError] = useState("");
  const [editingRiderId, setEditingRiderId] = useState<string | null>(null);
  const [editRider, setEditRider] = useState<Pick<RiderForm, "payModel" | "commissionPercent" | "monthlySalary">>({
    payModel: "PERCENTAGE",
    commissionPercent: "40",
    monthlySalary: "",
  });
  const [selectedTownships, setSelectedTownships] = useState<string[]>([]);
  const [feeSearch, setFeeSearch] = useState("");
  const [deliveryFee, setDeliveryFee] = useState("3000");
  const [message, setMessage] = useState("");
  const mutation = useMutation({
    mutationFn: ({ path, body, method = "POST" }: { path: string; body: unknown; method?: "POST" | "PATCH" }) =>
      api(`/master-data/${path}`, { method, body: JSON.stringify(body) }),
    onSuccess: async (_data, variables) => {
      setMessage(t("saved", { defaultValue: "Saved" }));
      notifySuccess(t("saved", { defaultValue: "Saved" }));
      setEditingRiderId(null);
      setIdentityEdit({ id: "", name: "", hubId: "" });
      if (variables.path === "riders") {
        setRider(emptyRider);
        setInitialCompensationRules([]);
        setCompensationRulesReady(false);
        setSalaryVariableOptIn(false);
        setRiderDialogOpen(false);
      }
      setRiderFormError("");
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["master-data"] }),
        qc.invalidateQueries({ queryKey: ["master-data-riders"] }),
      ]);
    },
    onError: (e, variables) => {
      const error = e instanceof Error ? e.message : t("loadError");
      setMessage(error);
      if (variables.path === "riders" || variables.path.startsWith("riders/")) setRiderFormError(error);
    },
  });
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedRiderSearch(riderSearch.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [riderSearch]);
  const ridersQuery = useQuery({
    queryKey: ["master-data-riders", riderPage, riderPageSize, debouncedRiderSearch],
    enabled: section === "riders",
    queryFn: () => api<RiderList>(`/master-data/riders?page=${riderPage}&pageSize=${riderPageSize}&search=${encodeURIComponent(debouncedRiderSearch)}`).then((r) => r.data),
    placeholderData: (previous) => previous,
  });
  useEffect(() => {
    const totalPages = ridersQuery.data?.pagination.totalPages;
    if (totalPages != null && riderPage > Math.max(1, totalPages)) setRiderPage(Math.max(1, totalPages));
  }, [riderPage, ridersQuery.data?.pagination.totalPages]);
  const feeMutation = useMutation({
    mutationFn: () =>
      api("/master-data/locations/townships/delivery-fees", {
        method: "PATCH",
        body: JSON.stringify({ townshipIds: selectedTownships, deliveryFee: Number(deliveryFee) }),
      }),
    onSuccess: async () => {
      setMessage(t("deliveryFeesUpdated", { count: selectedTownships.length }));
      notifySuccess(t("deliveryFeesUpdated", { count: selectedTownships.length }));
      setSelectedTownships([]);
      await qc.invalidateQueries({ queryKey: ["locations", "townships"] });
    },
    onError: (e) => setMessage(e instanceof Error ? e.message : t("loadError")),
  });
  const filteredTownships = useMemo(() => {
    const needle = feeSearch.trim().toLocaleLowerCase();
    return (townships.data ?? []).filter((item) => {
      if (!needle) return true;
      return [item.nameEn, item.nameMy, item.district?.nameEn, item.district?.regionState?.nameEn]
        .filter(Boolean)
        .some((value) => value!.toLocaleLowerCase().includes(needle));
    });
  }, [feeSearch, townships.data]);
  const allFilteredSelected = filteredTownships.length > 0 && filteredTownships.every((item) => selectedTownships.includes(item.id));
  const toggleTownship = (id: string) =>
    setSelectedTownships((current) => (current.includes(id) ? current.filter((value) => value !== id) : [...current, id]));
  const riders = ridersQuery.data?.items ?? [];
  const riderPagination = ridersQuery.data?.pagination;
  const townshipLabel = (item: Township) =>
    i18n.resolvedLanguage === "my" && item.nameMy
      ? item.nameMy
      : `${item.district?.regionState?.nameEn ? `${item.district.regionState.nameEn} · ` : ""}${item.district?.nameEn ? `${item.district.nameEn} · ` : ""}${item.nameEn}`;

  const payModelLabel = (model: PayModel) => {
    if (model === "SALARY") return t("payModelSalary");
    if (model === "SALARY_PLUS_PERCENTAGE") return t("payModelSalaryPlusPercentage");
    return t("payModelPercentage");
  };

  const riderPaySummary = (r: Rider) => {
    const model = r.payModel ?? "PERCENTAGE";
    const percent = r.commissionRateBps != null ? r.commissionRateBps / 100 : null;
    if (model === "PERCENTAGE") {
      return t("riderPaySummaryPercentage", { percent: percent ?? "—" });
    }
    if (model === "SALARY") {
      return t("riderPaySummarySalary", { amount: r.monthlySalary?.toLocaleString() ?? "—" });
    }
    return t("riderPaySummarySalaryPlus", {
      amount: r.monthlySalary?.toLocaleString() ?? "—",
      percent: percent ?? "—",
    });
  };

  const riderColumns: DataTableColumn<Rider>[] = [
    { id: "rider", header: t("riders", { defaultValue: "Rider" }), className: "w-52 min-w-52", cell: (r) => <span className="block min-w-0"><span className="block truncate font-semibold text-[var(--color-text-primary)]">{r.user.name}</span><span className="block truncate text-xs text-[var(--color-text-muted)]">{r.user.email}</span></span> },
    { id: "hub", header: t("hub"), className: "w-32 min-w-32", cell: (r) => r.hub?.name ?? "—" },
    { id: "payModel", header: t("payModel"), className: "w-28 min-w-28", cell: (r) => payModelLabel(r.payModel ?? "PERCENTAGE") },
    { id: "compensation", header: t("compensation", { defaultValue: "Compensation" }), className: "w-40 min-w-40", cell: (r) => <span className="tabular-nums">{riderPaySummary(r)}</span> },
    { id: "actions", header: t("actions", { defaultValue: "Actions" }), align: "right", className: "w-64 min-w-64", cell: (r) => <div className="flex justify-end gap-1 whitespace-nowrap">
      <NavLink to={`/finance/rider-compensation-rules?riderId=${encodeURIComponent(r.id)}`} aria-label={`${t("riderCompensationEntry")} — ${r.user.name}`} className="inline-flex min-h-9 items-center rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-2 text-xs font-semibold text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-raised)]">{t("rulesShort", { defaultValue: "Rules" })}</NavLink>
      <Button type="button" variant="secondary" size="compact" aria-label={`${t("editPay", { defaultValue: "Edit pay" })} — ${r.user.name}`} onClick={() => openEditRider(r)}>{t("editPayShort", { defaultValue: "Pay" })}</Button>
      <Button type="button" variant="secondary" size="compact" aria-label={`${t("editRiderIdentity", { defaultValue: "Edit rider" })} — ${r.user.name}`} onClick={() => openEditRiderIdentity(r)}>{t("editRiderShort", { defaultValue: "Edit" })}</Button>
    </div> },
  ];

  const openEditRider = (r: Rider) => {
    setEditingRiderId(r.id);
    setEditRider({
      payModel: r.payModel ?? "PERCENTAGE",
      commissionPercent: r.commissionRateBps != null ? String(r.commissionRateBps / 100) : "40",
      monthlySalary: r.monthlySalary != null ? String(r.monthlySalary) : "",
    });
  };
  const openEditRiderIdentity = (r: Rider) => setIdentityEdit({ id: r.id, name: r.user.name, hubId: r.hubId ?? "" });

  const riderCreateValid =
    Boolean(rider.name) &&
    /^[A-Za-z0-9._-]{3,50}$/.test(rider.username) &&
    Boolean(rider.email) &&
    rider.password.length >= 8 &&
    Boolean(rider.hubId) &&
    isValidPay(rider) &&
    (initialCompensationRules.length === 0 || compensationRulesReady) &&
    !(initialCompensationRules.length > 0 && rider.payModel === "SALARY" && !salaryVariableOptIn);

  return (
    <div className="mx-auto max-w-[1200px]">
      <h1 className="font-display text-2xl font-bold tracking-tight text-[#171B23] dark:text-white">{t("settings")}</h1>
      <p className="mt-1 text-sm text-slate-500">{t("masterData", { defaultValue: "Operational master data" })}</p>
      <nav aria-label={t("settingsSections")} className="mt-5 flex gap-1 overflow-x-auto border-b border-slate-200 pb-1 dark:border-white/10">
        {settingsSections.filter((item) => item.section !== "users" || user?.role === "SUPERADMIN").map((item) => <NavLink key={item.section} to={`/settings/${item.section}`} className={({isActive})=>`whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-semibold transition ${isActive?"border-[#0098FF] text-[#171B23] dark:text-white":"border-transparent text-slate-500 hover:text-slate-900 dark:hover:text-slate-200"}`}>{t(item.label)}</NavLink>)}
      </nav>
      {message && <p role="status" className="mt-4 rounded-xl bg-[#eaf6ff] p-3 text-sm font-semibold text-[#0787df]">{message}</p>}
      {query.isLoading ? (
        <p className="mt-6">{t("loading")}</p>
      ) : query.isError ? (
        <button className={`${control} mt-6`} onClick={() => void query.refetch()}>
          {t("retry")}
        </button>
      ) : (
        <div className="mt-5 grid gap-4 lg:grid-cols-2">
          <section hidden={section !== "locations"} className="rounded-xl border border-slate-200 bg-white p-5 dark:border-white/10 dark:bg-[#181a1d] lg:col-span-2">
            <h2 className="font-display text-lg font-bold">{t("hubsAndZones", { defaultValue: "Hubs and zones" })}</h2>
            <div className="mt-4 flex gap-2">
              <input aria-label={t("newHubName")} value={hub} onChange={(e) => setHub(e.target.value)} className={`${control} flex-1`} placeholder={t("newHubName")} />
              <button
                disabled={hub.trim().length < 2}
                onClick={() => {
                  mutation.mutate({ path: "hubs", body: { name: hub } });
                  setHub("");
                }}
                className={primaryAction}
              >
                {t("createHub")}
              </button>
            </div>
            <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1.5fr)_auto]">
              <input aria-label={t("zone")} value={zone.name} onChange={(e) => setZone((v) => ({ ...v, name: e.target.value }))} className={control} placeholder={t("zone")} />
              <select aria-label={t("hub")} value={zone.hubId} onChange={(e) => setZone((v) => ({ ...v, hubId: e.target.value }))} className={control}>
                <option value="">{t("selectHub")}</option>
                {query.data?.hubs.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.name}
                  </option>
                ))}
              </select>
              <select aria-label={t("township")} value={zone.townshipId} onChange={(e) => setZone((v) => ({ ...v, townshipId: e.target.value }))} className={control}>
                <option value="">{t("township")}</option>
                {townships.data?.map((item) => (
                  <option key={item.id} value={item.id}>
                    {townshipLabel(item)}
                  </option>
                ))}
              </select>
              <button
                disabled={!zone.name || !zone.hubId || !zone.townshipId}
                onClick={() => {
                  mutation.mutate({ path: "zones", body: zone });
                  setZone({ name: "", hubId: "", townshipId: "" });
                }}
                aria-label={t("createZone", { defaultValue: "Create zone" })}
                className={`${primaryAction} justify-self-end`}
              >
                +
              </button>
            </div>
            <ul className="mt-5 max-h-80 space-y-2 overflow-auto pr-1 text-sm">
              {query.data?.hubs.map((h) => (
              <li key={h.id} className="rounded-lg border border-slate-100 bg-slate-50/70 p-3 dark:border-white/5 dark:bg-white/[0.03]">
                  <b>{h.name}</b>
                  <span className="ml-2 text-slate-500">{query.data?.zones.filter((z) => z.hubId === h.id).map((z) => z.name).join(", ") || "—"}</span>
                </li>
              ))}
            </ul>
          </section>
          <section hidden={section !== "shops"} className="rounded-xl border border-slate-200 bg-white p-5 dark:border-white/10 dark:bg-[#181a1d] lg:col-span-2">
            <h2 className="font-display text-lg font-bold">{t("onlineShops", { defaultValue: "Online shops" })}</h2>
            <div className="mt-4 flex gap-2">
              <input aria-label={t("shopName")} value={shop} onChange={(e) => setShop(e.target.value)} className={`${control} flex-1`} placeholder={t("shopName")} />
              <button
                disabled={shop.trim().length < 2}
                onClick={() => {
                  mutation.mutate({ path: "shops", body: { name: shop } });
                  setShop("");
                }}
                className={primaryAction}
              >
                +
              </button>
            </div>
            <ul className="mt-5 max-h-80 space-y-2 overflow-auto pr-1 text-sm">
              {query.data?.shops.map((s) => (
                <li key={s.id} className="rounded-lg border border-slate-100 bg-slate-50/70 p-3 text-sm font-medium dark:border-white/5 dark:bg-white/[0.03]">
                  {s.name}
                </li>
              ))}
            </ul>
          </section>
          <section hidden={section !== "riders"} className="min-w-0 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5 dark:bg-[#181a1d] lg:col-span-2">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div><h2 className="font-display text-lg font-bold">{t("riders", { defaultValue: "Riders" })}</h2><p className="mt-1 text-sm text-[var(--color-text-muted)]">{t("riderManagementDescription", { defaultValue: "Manage rider accounts and compensation settings." })}</p></div>
              <Button type="button" variant="dark" onClick={() => { setRider(emptyRider); setInitialCompensationRules([]); setCompensationRulesReady(false); setSalaryVariableOptIn(false); setRiderFormError(""); setRiderDialogOpen(true); }}>{t("addRider", { defaultValue: "Add Rider" })}</Button>
            </div>
            <div className="mt-4 flex flex-wrap items-end justify-between gap-3">
              <label className="w-full max-w-md text-xs font-semibold text-[var(--color-text-secondary)]">
                <span>{t("searchRiders", { defaultValue: "Search riders" })}</span>
                <span className="relative mt-1 block">
                  <Search aria-hidden="true" size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--color-text-muted)]" />
                  <input aria-label={t("searchRiders", { defaultValue: "Search riders" })} value={riderSearch} onChange={(event) => { setRiderSearch(event.target.value); setRiderPage(1); }} className={`${control} pl-9`} placeholder={t("searchRidersPlaceholder", { defaultValue: "Name, username, email, or hub" })} />
                </span>
              </label>
              <Button type="button" variant="secondary" size="compact" aria-label={t("clearRiderSearch", { defaultValue: "Clear search" })} disabled={!riderSearch} onClick={() => { setRiderSearch(""); setDebouncedRiderSearch(""); setRiderPage(1); }}><X aria-hidden="true" size={14}/>{t("clearRiderSearch", { defaultValue: "Clear search" })}</Button>
            </div>
            <div className="mt-4 min-w-0 overflow-hidden rounded-lg border border-[var(--color-border)]">
              {ridersQuery.isLoading ? <p className="px-4 py-10 text-center text-sm text-[var(--color-text-muted)]">{t("loading")}</p>
                : ridersQuery.isError ? <div className="px-4 py-8 text-center"><p role="alert" className="text-sm text-[var(--color-danger)]">{t("ridersLoadError", { defaultValue: "Riders could not be loaded." })}</p><Button type="button" variant="secondary" size="compact" className="mt-3" onClick={() => void ridersQuery.refetch()}>{t("retry")}</Button></div>
                  : riders.length > 0
                    ? <DataTable label={t("riders", { defaultValue: "Riders" })} rows={riders} getRowKey={(r) => r.id} className="min-w-[900px] table-fixed" columns={riderColumns} stickyFirstColumn />
                    : <p className="px-4 py-10 text-center text-sm text-[var(--color-text-muted)]">{riderSearch ? t("noRiderSearchMatches", { defaultValue: "No riders match this search." }) : t("noRidersFound", { defaultValue: "No riders found." })}</p>}
            </div>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-[var(--color-text-muted)]">{t("riderResultsCount", { from: riderPagination?.total ? (riderPagination.page - 1) * riderPagination.pageSize + 1 : 0, to: riderPagination ? Math.min(riderPagination.page * riderPagination.pageSize, riderPagination.total) : 0, total: riderPagination?.total ?? 0, defaultValue: "{{from}}–{{to}} of {{total}} riders" })}</p>
              <div className="flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-2 text-xs text-[var(--color-text-secondary)]">{t("ridersPerPage", { defaultValue: "Rows" })}<select aria-label={t("ridersPerPage", { defaultValue: "Rows per page" })} value={riderPageSize} onChange={(event) => { setRiderPageSize(Number(event.target.value)); setRiderPage(1); }} className="h-9 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-2 text-sm"><option value={10}>10</option><option value={20}>20</option><option value={50}>50</option></select></label>
                <nav aria-label={t("riderPagination", { defaultValue: "Rider pages" })} className="flex items-center gap-1">
                  <Button type="button" variant="outlined" size="compact" disabled={riderPage <= 1 || ridersQuery.isFetching} onClick={() => setRiderPage((page) => Math.max(1, page - 1))}>{t("previous")}</Button>
                  <span aria-current="page" className="min-w-9 text-center text-xs font-semibold tabular-nums">{t("riderPageIndicator", { page: riderPage, total: Math.max(1, riderPagination?.totalPages ?? 1), defaultValue: "{{page}} / {{total}}" })}</span>
                  <Button type="button" variant="outlined" size="compact" disabled={!riderPagination || riderPage >= riderPagination.totalPages || ridersQuery.isFetching} onClick={() => setRiderPage((page) => page + 1)}>{t("next")}</Button>
                </nav>
              </div>
            </div>
            {editingRiderId && riders.find((r) => r.id === editingRiderId) && <section aria-label={t("editPay", { defaultValue: "Edit pay" })} className="mt-4 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-raised)] p-4">
              <h3 className="text-sm font-semibold">{t("editPay", { defaultValue: "Edit pay" })} · {riders.find((r) => r.id === editingRiderId)?.user.name}</h3>
              <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <select aria-label={t("payModel")} value={editRider.payModel} onChange={(e) => setEditRider((v) => ({ ...v, payModel: e.target.value as PayModel }))} className={control}>
                  {PAY_MODELS.map((model) => <option key={model} value={model}>{payModelLabel(model)}</option>)}
                </select>
                {needsCommission(editRider.payModel) && <input aria-label={t("commissionPercent")} type="number" min={0} max={100} step="0.01" value={editRider.commissionPercent} onChange={(e) => setEditRider((v) => ({ ...v, commissionPercent: e.target.value }))} className={control} placeholder={t("commissionPercent")} />}
                {needsSalary(editRider.payModel) && <input aria-label={t("monthlySalary")} type="number" min={0} step={1} value={editRider.monthlySalary} onChange={(e) => setEditRider((v) => ({ ...v, monthlySalary: e.target.value }))} className={control} placeholder={t("monthlySalary")} />}
              </div>
              <div className="mt-3 flex flex-wrap justify-end gap-2"><Button type="button" variant="secondary" onClick={() => setEditingRiderId(null)}>{t("cancel")}</Button><Button type="button" variant="dark" disabled={!isValidPay(editRider) || mutation.isPending} onClick={() => mutation.mutate({ path: `riders/${editingRiderId}`, method: "PATCH", body: payPayload(editRider) })}>{t("saveRider", { defaultValue: "Save pay" })}</Button></div>
            </section>}
          </section>
          <Dialog open={riderDialogOpen} onOpenChange={(open) => { setRiderDialogOpen(open); if (!open) { setRiderFormError(""); setInitialCompensationRules([]); setCompensationRulesReady(false); setSalaryVariableOptIn(false); } }} title={t("addRider", { defaultValue: "Add Rider" })} closeLabel={t("close")} className="max-h-[calc(100dvh-2rem)] overflow-y-auto max-w-2xl">
            <form className="space-y-5" onSubmit={(event) => { event.preventDefault(); if (!riderCreateValid || mutation.isPending) return; mutation.mutate({ path: "riders", body: { name: rider.name, username: rider.username, email: rider.email, password: rider.password, hubId: rider.hubId, ...payPayload(rider), ...(initialCompensationRules.length ? { compensationRules: initialCompensationRules } : {}), ...(rider.payModel === "SALARY" ? { variableCompensationEnabled: salaryVariableOptIn } : {}) } }); }}>
              <fieldset><legend className="text-sm font-semibold text-[var(--color-text-primary)]">{t("basicInformation", { defaultValue: "Basic information" })}</legend><div className="mt-3 grid gap-3 sm:grid-cols-2">
                <label className="text-xs font-semibold text-[var(--color-text-secondary)]">{t("name", { defaultValue: "Name" })}<input autoFocus aria-label={t("name", { defaultValue: "Name" })} value={rider.name} onChange={(e) => setRider((v) => ({ ...v, name: e.target.value }))} className={`${control} mt-1`} /></label>
                <label className="text-xs font-semibold text-[var(--color-text-secondary)]">{t("username")}<input aria-label={t("username")} value={rider.username} onChange={(e) => setRider((v) => ({ ...v, username: e.target.value }))} className={`${control} mt-1`} /></label>
                <label className="text-xs font-semibold text-[var(--color-text-secondary)]">{t("email", { defaultValue: "Email address" })}<input aria-label={t("email", { defaultValue: "Email address" })} type="email" value={rider.email} onChange={(e) => setRider((v) => ({ ...v, email: e.target.value }))} className={`${control} mt-1`} /></label>
                <label className="text-xs font-semibold text-[var(--color-text-secondary)]">{t("password")}<input aria-label={t("password")} type="password" value={rider.password} onChange={(e) => setRider((v) => ({ ...v, password: e.target.value }))} className={`${control} mt-1`} /></label>
                <label className="text-xs font-semibold text-[var(--color-text-secondary)] sm:col-span-2">{t("hub")}<select aria-label={t("hub")} value={rider.hubId} onChange={(e) => setRider((v) => ({ ...v, hubId: e.target.value }))} className={`${control} mt-1`}><option value="">{t("selectHub")}</option>{query.data?.hubs.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}</select></label>
              </div></fieldset>
              <fieldset><legend className="text-sm font-semibold text-[var(--color-text-primary)]">{t("compensationSetup", { defaultValue: "Compensation setup" })}</legend><div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <label className="text-xs font-semibold text-[var(--color-text-secondary)]">{t("payModel")}<select aria-label={t("payModel")} value={rider.payModel} onChange={(e) => setRider((v) => ({ ...v, payModel: e.target.value as PayModel }))} className={`${control} mt-1`}>{PAY_MODELS.map((model) => <option key={model} value={model}>{payModelLabel(model)}</option>)}</select></label>
                {needsCommission(rider.payModel) && <label className="text-xs font-semibold text-[var(--color-text-secondary)]">{t("commissionPercent")}<input aria-label={t("commissionPercent")} type="number" min={0} max={100} step="0.01" value={rider.commissionPercent} onChange={(e) => setRider((v) => ({ ...v, commissionPercent: e.target.value }))} className={`${control} mt-1`} /></label>}
                {needsSalary(rider.payModel) && <label className="text-xs font-semibold text-[var(--color-text-secondary)]">{t("monthlySalary")}<input aria-label={t("monthlySalary")} type="number" min={0} step={1} value={rider.monthlySalary} onChange={(e) => setRider((v) => ({ ...v, monthlySalary: e.target.value }))} className={`${control} mt-1`} /></label>}
              </div></fieldset>
              {rider.payModel === "SALARY" && user?.role === "SUPERADMIN" && <label className="flex items-start gap-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-raised)] p-3 text-xs text-[var(--color-text-secondary)]"><input type="checkbox" checked={salaryVariableOptIn} onChange={(event) => setSalaryVariableOptIn(event.target.checked)} className="mt-0.5" /><span><span className="block font-semibold text-[var(--color-text-primary)]">{t("enableSalaryVariableCompensation")}</span><span className="mt-0.5 block leading-relaxed">{t("salaryVariableCompensationDescription")}</span></span></label>}
              {user?.role === "SUPERADMIN" && <InitialRiderCompensationRules
                townships={townships.data ?? []}
                language={i18n.resolvedLanguage}
                disabled={rider.payModel === "SALARY" && !salaryVariableOptIn}
                onRulesChange={setInitialCompensationRules}
                onValidityChange={setCompensationRulesReady}
              />}
              <section aria-label={t("reviewRiderConfiguration")} className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-raised)] px-3 py-3">
                <h3 className="text-sm font-semibold text-[var(--color-text-primary)]">{t("reviewRiderConfiguration")}</h3>
                <p className="mt-1 text-xs leading-relaxed text-[var(--color-text-muted)]">{t("reviewRiderSummary", { name: rider.name || "—", hub: query.data?.hubs.find((item) => item.id === rider.hubId)?.name ?? "—", payModel: payModelLabel(rider.payModel), ruleCount: initialCompensationRules.length })}</p>
              </section>
              {riderFormError && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-300">{riderFormError}</p>}
              <div className="flex flex-wrap justify-end gap-2 border-t border-[var(--color-border)] pt-4"><Button type="button" variant="secondary" onClick={() => setRiderDialogOpen(false)}>{t("cancel")}</Button><Button type="submit" variant="dark" disabled={!riderCreateValid || mutation.isPending}>{t("createRider", { defaultValue: "Create Rider" })}</Button></div>
            </form>
          </Dialog>
          <Dialog open={Boolean(identityEdit.id)} onOpenChange={(open) => { if (!open) { setIdentityEdit({ id: "", name: "", hubId: "" }); setRiderFormError(""); } }} title={t("editRiderIdentity", { defaultValue: "Edit Rider" })} closeLabel={t("close")}>
            <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); if (!identityEdit.name.trim() || !identityEdit.hubId || mutation.isPending) return; mutation.mutate({ path: `riders/${identityEdit.id}`, method: "PATCH", body: { name: identityEdit.name, hubId: identityEdit.hubId } }); }}>
              <label className="block text-xs font-semibold text-[var(--color-text-secondary)]">{t("name", { defaultValue: "Name" })}<input aria-label={t("name", { defaultValue: "Name" })} value={identityEdit.name} onChange={(e) => setIdentityEdit((v) => ({ ...v, name: e.target.value }))} className={`${control} mt-1`} /></label>
              <label className="block text-xs font-semibold text-[var(--color-text-secondary)]">{t("hub")}<select aria-label={t("hub")} value={identityEdit.hubId} onChange={(e) => setIdentityEdit((v) => ({ ...v, hubId: e.target.value }))} className={`${control} mt-1`}><option value="">{t("selectHub")}</option>{query.data?.hubs.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}</select></label>
              {riderFormError && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-300">{riderFormError}</p>}
              <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={() => setIdentityEdit({ id: "", name: "", hubId: "" })}>{t("cancel")}</Button><Button type="submit" variant="dark" disabled={!identityEdit.name.trim() || !identityEdit.hubId || mutation.isPending}>{t("saveRiderIdentity", { defaultValue: "Save rider" })}</Button></div>
            </form>
          </Dialog>
          <section hidden={section !== "locations"} className="rounded-2xl bg-white p-6 shadow-sm dark:bg-[#181a1d] lg:col-span-2">
            <h2 className="font-display text-lg font-bold">{t("deliveryFeeEditor")}</h2>
            <p className="mt-1 text-sm text-slate-500">{t("deliveryFeeEditorDescription")}</p>
            <div className="mt-4 grid gap-3 md:grid-cols-[2fr_1fr_auto]">
              <input aria-label={t("searchTownships")} value={feeSearch} onChange={(e) => setFeeSearch(e.target.value)} className={control} placeholder={t("searchTownships")} />
              <input aria-label={t("deliveryFee")} type="number" min={0} max={2_147_483_647} step={1} value={deliveryFee} onChange={(e) => setDeliveryFee(e.target.value)} className={control} />
              <button
                disabled={!selectedTownships.length || !/^\d+$/.test(deliveryFee) || Number(deliveryFee) > 2_147_483_647 || feeMutation.isPending}
                onClick={() => feeMutation.mutate()}
                className="rounded-xl bg-[#1598ef] px-4 text-sm font-bold text-white disabled:opacity-50"
              >
                {t("applyDeliveryFee")}
              </button>
            </div>
            <div className="mt-4 flex items-center justify-between text-sm">
              <label className="flex items-center gap-2 font-semibold">
                <input
                  type="checkbox"
                  checked={allFilteredSelected}
                  onChange={() =>
                    setSelectedTownships((current) =>
                      allFilteredSelected
                        ? current.filter((id) => !filteredTownships.some((item) => item.id === id))
                        : [...new Set([...current, ...filteredTownships.map((item) => item.id)])],
                    )
                  }
                />
                {t("selectTownships")} ({selectedTownships.length})
              </label>
            </div>
            <ul className="mt-3 max-h-80 space-y-2 overflow-auto text-sm">
              {filteredTownships.map((item) => (
                <li key={item.id} className="flex items-center justify-between rounded-lg bg-slate-50 p-3 dark:bg-white/5">
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={selectedTownships.includes(item.id)} onChange={() => toggleTownship(item.id)} />
                    <span>{townshipLabel(item)}</span>
                  </label>
                  <span className="font-bold">{item.deliveryFee == null ? "—" : `${item.deliveryFee.toLocaleString()} MMK`}</span>
                </li>
              ))}
            </ul>
          </section>
          {section === "reason-codes" && <ReasonCodesSection />}
          {section === "users" && user?.role === "SUPERADMIN" && <UserAdminSection hubs={query.data?.hubs ?? []} />}
        </div>
      )}
    </div>
  );
}
