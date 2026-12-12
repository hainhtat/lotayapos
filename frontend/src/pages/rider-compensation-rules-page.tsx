import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Coins } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ApiError, api } from "@/lib/api";
import { useAuth } from "@/app/auth";
import { CompensationTownshipPicker } from "./compensation-township-picker";
import { hubBusinessDate } from "@/lib/business-date";
import { formControl, formError, formHelper, formLabel } from "@/lib/form-control-styles";
import { Link, useSearchParams } from "react-router-dom";

type Method = "PERCENTAGE" | "FIXED" | "HYBRID";
type Rule = {
  id: string; riderId: string; townshipId: string; version: number; method: Method;
  fixedUnit?: string | null; baseAmount?: number | null; additionalParcelAmount?: number | null;
  percentageRateBps?: number | null; effectiveFrom: string; effectiveTo?: string | null;
  status: string; active: boolean; createdAt: string; updatedAt: string;
  createdBy?: { name?: string } | null; updatedBy?: { name?: string } | null;
  rider: { id: string; payModel: string; variableCompensationEnabled: boolean; user: { name: string } };
  township: { id: string; code: string; nameEn: string; nameMy: string; district?: { nameEn?: string; regionState?: { nameEn?: string } } };
};
type Rider = { id: string; payModel: string; monthlySalary?: number; variableCompensationEnabled: boolean; user?: { name: string } };
type Township = { id: string; code: string; nameEn: string; nameMy: string | null };
type Values = { riderId: string; townshipId: string; method: Method; fixedUnit: string; baseAmount: string; additionalParcelAmount: string; percentageRateBps: string; effectiveFrom: string; effectiveTo: string };
type Preview = { selectedRule?: { method: Method } | null; rider: { id: string; name: string }; township: Township; previewDate: string; eligibleParcelCount: number; feeBase: number; fixedComponent: number; percentageComponent: number; finalAmount: number; rounding: { method: string; [key: string]: unknown }; nonPosting: true; financialSideEffects: false };
type HistoryEntry = Rule & { audits?: Array<{ action?: string; createdAt?: string; actor?: { name?: string; role?: string } }> };
type SalaryHistory = { action: string; createdAt: string; actor?: { name?: string; role?: string } };
const emptyValues = (): Values => ({ riderId: "", townshipId: "", method: "PERCENTAGE", fixedUnit: "PER_DELIVERY", baseAmount: "", additionalParcelAmount: "", percentageRateBps: "", effectiveFrom: hubBusinessDate(), effectiveTo: "" });
const managers = ["SUPERADMIN", "FINANCE"];
const optInRoles = [...managers, "OPERATIONS_MANAGER"];
const panel = "rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5 shadow-sm shadow-slate-900/[.04]";
const control = formControl.base;
export function RiderCompensationRulesPage() {
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const [searchParams] = useSearchParams();
  const riderContextId = searchParams.get("riderId") ?? "";
  const queryClient = useQueryClient();
  const role = user?.role ?? "";
  const canManage = managers.includes(role);
  const canOptIn = optInRoles.includes(role);
  const [values, setValues] = useState<Values>(() => ({ ...emptyValues(), riderId: riderContextId }));
  const [versionFor, setVersionFor] = useState<Rule | null>(null);
  const [historyId, setHistoryId] = useState("");
  const [salaryHistoryRiderId, setSalaryHistoryRiderId] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [previewDate, setPreviewDate] = useState(hubBusinessDate());
  const [previewCount, setPreviewCount] = useState("1");
  const [previewFeeBase, setPreviewFeeBase] = useState("10000");
  const [feedback, setFeedback] = useState("");
  const rulesQuery = useQuery({ queryKey: ["rider-compensation-rules"], queryFn: () => api<Rule[]>("/finance/rider-compensation-rules").then(r => r.data) });
  const mastersQuery = useQuery({ queryKey: ["master-data", "compensation-riders"], enabled: role !== "AUDITOR", queryFn: () => api<{ riders: Rider[] }>("/master-data").then(r => r.data.riders ?? []) });
  const townshipsQuery = useQuery({ queryKey: ["townships", "compensation"], queryFn: () => api<Township[]>("/master-data/locations/townships").then(r => r.data) });
  const allRules = rulesQuery.data ?? [];
  const rules = useMemo(() => allRules.filter(rule => !riderContextId || rule.riderId === riderContextId), [allRules, riderContextId]);
  const riders = useMemo(() => {
    const masterRiders = mastersQuery.data ?? [];
    if (masterRiders.length) return masterRiders;
    return [...new Map(allRules.map(rule => [rule.riderId, { id: rule.riderId, payModel: rule.rider.payModel, variableCompensationEnabled: rule.rider.variableCompensationEnabled, user: rule.rider.user }])).values()];
  }, [mastersQuery.data, allRules]);
  const contextualRider = riders.find(rider => rider.id === riderContextId);
  const salaryRiders = riders.filter(rider => rider.payModel === "SALARY" && (!riderContextId || rider.id === riderContextId));
  useEffect(() => {
    setValues(current => versionFor ? current : { ...current, riderId: riderContextId });
  }, [riderContextId, versionFor]);
  const historyQuery = useQuery({ queryKey: ["rider-compensation-rule-history", historyId], enabled: Boolean(historyId), queryFn: () => api<HistoryEntry[]>(`/finance/rider-compensation-rules/${historyId}/history`).then(r => r.data) });
  const salaryHistoryQuery = useQuery({ queryKey: ["rider-variable-compensation-history", salaryHistoryRiderId], enabled: Boolean(salaryHistoryRiderId), queryFn: () => api<SalaryHistory[]>(`/finance/rider-compensation-rules/riders/${salaryHistoryRiderId}/variable-compensation/history`).then(r => r.data) });
  const refreshRules = () => queryClient.invalidateQueries({ queryKey: ["rider-compensation-rules"] });
  const saveMutation = useMutation({ mutationFn: ({ path, body }: { path: string; body: Record<string, unknown> }) => api(path, { method: "POST", body: JSON.stringify(body) }), onSuccess: () => { void refreshRules(); setFeedback(t("compRuleSaved")); setVersionFor(null); setValues({ ...emptyValues(), riderId: riderContextId }); } });
  const deactivateMutation = useMutation({ mutationFn: (id: string) => api(`/finance/rider-compensation-rules/${id}/deactivate`, { method: "POST" }), onSuccess: () => { void refreshRules(); setFeedback(t("compRuleDeactivated")); } });
  const previewMutation = useMutation({ mutationFn: (body: Record<string, unknown>) => api<Preview>("/finance/rider-compensation-rules/preview", { method: "POST", body: JSON.stringify(body) }).then(r => r.data), onSuccess: result => setPreview(result) });
  const optInMutation = useMutation({ mutationFn: ({ riderId, enabled }: { riderId: string; enabled: boolean }) => api(`/finance/rider-compensation-rules/riders/${riderId}/variable-compensation`, { method: "PATCH", body: JSON.stringify({ enabled }) }), onSuccess: () => { void queryClient.invalidateQueries({ queryKey: ["master-data", "compensation-riders"] }); void refreshRules(); setFeedback(t("compSalaryUpdated")); } });
  const errorText = (error: unknown) => {
    if (!(error instanceof ApiError)) return t("compActionError");
    if (error.status === 403) return t("compForbidden");
    if (error.code === "INVALID_SUCCESSOR_EFFECTIVE_DATE") return t("compSuccessorDateError");
    if (error.code === "COMPENSATION_RULE_OVERLAP") return t("compRuleOverlapError");
    return t("compActionError");
  };
  const setField = (key: keyof Values, value: string) => setValues(current => ({ ...current, [key]: value }));
  const beginVersion = (rule: Rule) => {
    setVersionFor(rule);
    setValues({ riderId: rule.riderId, townshipId: rule.townshipId, method: rule.method, fixedUnit: rule.fixedUnit ?? "PER_DELIVERY", baseAmount: rule.baseAmount == null ? "" : String(rule.baseAmount), additionalParcelAmount: rule.additionalParcelAmount == null ? "" : String(rule.additionalParcelAmount), percentageRateBps: rule.percentageRateBps == null ? "" : String(rule.percentageRateBps / 100), effectiveFrom: hubBusinessDate(), effectiveTo: "" });
  };
  const formBody = (current: Values) => ({ riderId: current.riderId, townshipId: current.townshipId, method: current.method, ...(current.method !== "PERCENTAGE" ? { fixedUnit: current.fixedUnit, baseAmount: Number(current.baseAmount), ...(current.fixedUnit === "BASE_PLUS_ADDITIONAL" ? { additionalParcelAmount: Number(current.additionalParcelAmount) } : {}) } : {}), ...(current.method !== "FIXED" ? { percentageRateBps: Math.round(Number(current.percentageRateBps) * 100) } : {}), effectiveFrom: current.effectiveFrom, ...(current.effectiveTo ? { effectiveTo: current.effectiveTo } : {}) });
  const submitRule = (event: FormEvent) => { event.preventDefault(); setFeedback(""); const path = versionFor ? `/finance/rider-compensation-rules/${versionFor.id}/versions` : "/finance/rider-compensation-rules"; const body = formBody(values); saveMutation.mutate({ path, body }); };
  const previewInputsValid = Number.isInteger(Number(previewCount)) && Number(previewCount) > 0 && Number.isInteger(Number(previewFeeBase)) && Number(previewFeeBase) >= 0;
  const previewRule = (rule?: Rule) => {
    const body = rule ? { riderId: rule.riderId, townshipId: rule.townshipId, previewDate, eligibleParcelCount: Number(previewCount), feeBase: Number(previewFeeBase), ruleId: rule.id } : { ...formBody(values), previewDate, eligibleParcelCount: Number(previewCount), feeBase: Number(previewFeeBase) };
    previewMutation.mutate(body);
  };
  const money = (amount: number) => new Intl.NumberFormat(i18n.language === "my" ? "my-MM" : "en-US").format(amount);
  const townshipName = (township: Township | Rule["township"]) => (i18n.language === "my" && township.nameMy) || township.nameEn;

  return <section className="space-y-6" aria-labelledby="compensation-title">
    <header className="flex items-start gap-3"><span aria-hidden="true" className="mt-0.5 grid size-11 shrink-0 place-items-center rounded-xl bg-[var(--color-accent-cyan-subtle)] text-[var(--color-accent-cyan)] ring-1 ring-inset ring-[var(--color-accent-cyan)]/15"><Coins size={19} strokeWidth={1.9}/></span><div><p className="text-xs font-bold uppercase tracking-[.12em] text-[var(--color-accent-cyan)]">{t(riderContextId ? "riders" : "finance")}</p><h1 id="compensation-title" className="mt-1 font-display text-2xl font-bold tracking-tight">{t("compRulesTitle")}</h1><p className="mt-2 max-w-3xl text-sm text-[var(--color-text-muted)]">{t("compRulesDescription")}</p></div></header>
    {riderContextId && <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--color-brand)]/15 bg-[var(--color-brand-subtle)] px-4 py-3 text-sm">
      <p className="font-semibold text-[var(--color-brand-strong)]">{t("compManagingRider", { name: contextualRider?.user?.name ?? riderContextId })}</p>
      <Link to="/finance/rider-compensation-rules" className="rounded-lg px-2 py-1 font-semibold text-[var(--color-brand-strong)] underline-offset-2 hover:underline">{t("compViewAllRiders")}</Link>
    </div>}
    {feedback && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">{feedback}</p>}
    {rulesQuery.isLoading ? <div role="status" className={panel}>{t("compLoading")}</div> : rulesQuery.isError ? <div className={panel}><p role="alert">{t("compLoadError")}</p><Button variant="primary" className="mt-3" onClick={() => void rulesQuery.refetch()}>{t("retry")}</Button></div> : <>
      {canManage && <form onSubmit={submitRule} className={`${panel} space-y-4`}>
        <div><h2 className="text-lg font-bold">{versionFor ? t("compCreateVersion") : t("compCreateRule")}</h2><p className="text-sm text-[var(--color-text-muted)]">{t("compRuleFormHint")}</p></div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <label className={formLabel.standard}>{t("rider")}<select required className={control} value={values.riderId} disabled={Boolean(versionFor) || Boolean(riderContextId) || mastersQuery.isLoading || mastersQuery.isError} onChange={e => setField("riderId", e.target.value)}><option value="">{mastersQuery.isLoading ? t("compLoading") : t("compSelectRider")}</option>{riders.map(r => <option key={r.id} value={r.id}>{r.user?.name ?? r.id}</option>)}</select></label>
          <CompensationTownshipPicker options={townshipsQuery.data ?? []} value={values.townshipId} onChange={id => setField("townshipId", id)} disabled={Boolean(versionFor) || townshipsQuery.isLoading || townshipsQuery.isError} />
          <label className={formLabel.standard}>{t("compMethod")}<select className={control} value={values.method} onChange={e => setField("method", e.target.value)}><option value="PERCENTAGE">{t("compMethodPercentage")}</option><option value="FIXED">{t("compMethodFixed")}</option><option value="HYBRID">{t("compMethodHybrid")}</option></select></label>
          {values.method !== "PERCENTAGE" && <>
            <label className={formLabel.standard}>{t("compFixedUnit")}<select className={control} value={values.fixedUnit} onChange={e => setField("fixedUnit", e.target.value)}><option value="PER_DELIVERY">{t("compPerDelivery")}</option><option value="PER_PARCEL">{t("compPerParcel")}</option><option value="BASE_PLUS_ADDITIONAL">{t("compBaseAdditional")}</option></select></label>
            <label className={formLabel.standard}>{t("compBaseAmount")}<input required type="number" min="0" step="1" className={control} value={values.baseAmount} onChange={e => setField("baseAmount", e.target.value)} /></label>
            {values.fixedUnit === "BASE_PLUS_ADDITIONAL" && <label className={formLabel.standard}>{t("compAdditionalAmount")}<input required type="number" min="0" step="1" className={control} value={values.additionalParcelAmount} onChange={e => setField("additionalParcelAmount", e.target.value)} /></label>}
          </>}
          {values.method !== "FIXED" && <label className={formLabel.standard}>{t("compRatePercent")}<input required type="number" min="0" step="0.01" className={control} value={values.percentageRateBps} onChange={e => setField("percentageRateBps", e.target.value)} /><span className={formHelper}>{t("compRateHint")}</span></label>}
          <label className={formLabel.standard}>{t("compEffectiveFrom")}<input required type="date" className={control} value={values.effectiveFrom} onChange={e => setField("effectiveFrom", e.target.value)} /></label>
          <label className={formLabel.standard}>{t("compEffectiveTo")}<input type="date" min={values.effectiveFrom} className={control} value={values.effectiveTo} onChange={e => setField("effectiveTo", e.target.value)} /></label>
        </div>
        {(saveMutation.isError || (townshipsQuery.isError && !townshipsQuery.isLoading) || (mastersQuery.isError && role !== "AUDITOR")) && <p role="alert" className={formError}>{saveMutation.isError ? errorText(saveMutation.error) : t("compSelectorsError")}</p>}
        <div className="flex flex-wrap gap-2"><Button type="submit" variant="primary" disabled={saveMutation.isPending || !values.riderId || !values.townshipId}>{saveMutation.isPending ? t("compSaving") : versionFor ? t("compSaveVersion") : t("compSaveRule")}</Button><Button type="button" variant="outlined" onClick={() => previewRule()} disabled={!values.riderId || !values.townshipId || previewMutation.isPending || !previewDate || !previewInputsValid}>{t("compPreviewProposed")}</Button>{versionFor && <Button type="button" variant="outlined" onClick={() => { setVersionFor(null); setValues(emptyValues()); }}>{t("cancel")}</Button>}</div>
      </form>}
      {townshipsQuery.isError && <p role="alert" className={panel}>{t("compSelectorsError")} <Button size="compact" variant="outlined" className="ml-2" onClick={() => void townshipsQuery.refetch()}>{t("retry")}</Button></p>}
      {mastersQuery.isError && role !== "AUDITOR" && <p role="alert" className={panel}>{t("compSelectorsError")} <Button size="compact" variant="outlined" className="ml-2" onClick={() => void mastersQuery.refetch()}>{t("retry")}</Button></p>}
      {rules.length === 0 ? <div className={panel}><h2 className="font-semibold">{t("compNoRules")}</h2><p className="mt-1 text-sm text-[var(--color-text-muted)]">{t("compNoRulesHint")}</p></div> : <div className={panel}><h2 className="mb-4 text-lg font-bold">{t("compRulesList")}</h2><div className="space-y-3">{rules.map(rule => <article key={rule.id} className="rounded-xl border border-[var(--color-border)] p-4 dark:border-[var(--color-border)]"><div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="font-semibold">{rule.rider.user?.name ?? rule.riderId} <span className="font-normal text-[var(--color-text-muted)]">· {townshipName(rule.township)}</span></h3><p className="mt-1 text-sm text-[var(--color-text-muted)]">{t(`compMethod${rule.method === "PERCENTAGE" ? "Percentage" : rule.method === "FIXED" ? "Fixed" : "Hybrid"}`)} · {t("versionNumber", { version: rule.version })} · {t(`compStatus${rule.status}`)}</p><p className="mt-1 text-sm">{rule.method !== "PERCENTAGE" && <>{t("compBaseAmount")}: {rule.baseAmount} MMK · {t(`compUnit_${rule.fixedUnit ?? "PER_DELIVERY"}`)} · </>}{rule.method !== "FIXED" && <>{t("compRatePercent")}: {(rule.percentageRateBps ?? 0) / 100}% · </>}{rule.fixedUnit === "BASE_PLUS_ADDITIONAL" && <>{t("compAdditionalAmount")}: {rule.additionalParcelAmount} MMK · </>}</p><p className="mt-1 text-xs text-[var(--color-text-muted)]">{rule.effectiveFrom} – {rule.effectiveTo ?? t("compOpenEnded")} · {t("compAuditCreated", { name: rule.createdBy?.name ?? t("unknown") })} · {t("compAuditUpdated", { name: rule.updatedBy?.name ?? t("unknown") })}</p></div><div className="flex flex-wrap gap-2"><Button type="button" size="compact" variant="ghost" onClick={() => setHistoryId(historyId === rule.id ? "" : rule.id)}>{t("compHistory")}</Button><Button type="button" size="compact" variant="outlined" onClick={() => previewRule(rule)} disabled={previewMutation.isPending || !previewDate || !previewInputsValid}>{t("compPreview")}</Button>{canManage && rule.active && <><Button type="button" size="compact" variant="secondary" onClick={() => beginVersion(rule)}>{t("compNewVersion")}</Button><Button type="button" size="compact" variant="danger" onClick={() => { if (window.confirm(t("compDeactivateConfirm"))) deactivateMutation.mutate(rule.id); }} disabled={deactivateMutation.isPending}>{t("compDeactivate")}</Button></>}</div></div>
        {historyId === rule.id && <div className="mt-4 border-t pt-3 dark:border-[var(--color-border)]"><h4 className="font-semibold">{t("compVersionHistory")}</h4>{historyQuery.isLoading ? <p role="status">{t("compLoading")}</p> : historyQuery.isError ? <p role="alert">{t("compHistoryError")} <Button type="button" size="compact" variant="outlined" onClick={() => void historyQuery.refetch()}>{t("retry")}</Button></p> : <ul className="mt-2 space-y-2 text-sm">{(historyQuery.data ?? []).map(entry => <li key={entry.id} className="rounded-lg bg-[var(--color-surface-raised)] p-3 dark:bg-white/5">{t("versionNumber", { version: entry.version })} · {t(`compStatus${entry.status}`)} · {entry.effectiveFrom} – {entry.effectiveTo ?? t("compOpenEnded")}<span className="block text-xs text-[var(--color-text-muted)]">{t("compAuditUpdated", { name: entry.updatedBy?.name ?? t("unknown") })} · {new Date(entry.updatedAt).toLocaleString(i18n.language === "my" ? "my-MM" : "en-US")}</span>{entry.audits?.map((audit, index) => <span key={`${audit.createdAt}-${index}`} className="block text-xs text-[var(--color-text-muted)]">{t(audit.action === "CREATED" ? "compAuditCreatedAction" : audit.action === "VERSION_CREATED" ? "compAuditVersionAction" : audit.action === "DEACTIVATED" ? "compAuditDeactivatedAction" : "compAuditChangedAction")} · {audit.actor?.name ?? audit.actor?.role ?? t("unknown")} · {audit.createdAt ? new Date(audit.createdAt).toLocaleString(i18n.language === "my" ? "my-MM" : "en-US") : ""}</span>)}</li>)}</ul>}</div>}
      </article>)}</div>{deactivateMutation.isError && <p role="alert" className="mt-3 text-sm text-[var(--color-danger)]">{errorText(deactivateMutation.error)}</p>}</div>}
    {canOptIn && <section className={`${panel} space-y-3`} aria-labelledby="salary-optin-title"><div><h2 id="salary-optin-title" className="text-lg font-bold">{t("compSalaryOptIn")}</h2><p className="text-sm text-[var(--color-text-muted)]">{t("compSalaryDescription")}</p></div>{salaryRiders.length === 0 ? <p className="text-sm text-[var(--color-text-muted)]">{t("compNoSalaryRiders")}</p> : <ul className="divide-y dark:divide-white/10">{salaryRiders.map(r => <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-3"><span className="font-medium">{r.user?.name ?? r.id}</span><div className="flex items-center gap-3"><label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-sky-600" checked={r.variableCompensationEnabled} onChange={e => optInMutation.mutate({ riderId: r.id, enabled: e.target.checked })} disabled={optInMutation.isPending} />{t("compEnableVariable")}</label><Button type="button" size="compact" variant="ghost" onClick={() => setSalaryHistoryRiderId(salaryHistoryRiderId === r.id ? "" : r.id)}>{t("compHistory")}</Button></div>{salaryHistoryRiderId === r.id && <div className="basis-full text-sm">{salaryHistoryQuery.isLoading ? t("compLoading") : salaryHistoryQuery.isError ? <span role="alert">{t("compHistoryError")} <Button type="button" size="compact" variant="outlined" onClick={() => void salaryHistoryQuery.refetch()}>{t("retry")}</Button></span> : (salaryHistoryQuery.data ?? []).length ? <ul>{salaryHistoryQuery.data?.map((item, index) => <li key={`${item.createdAt}-${index}`}>{t(item.action.endsWith("ENABLED") ? "compOptInEnabled" : "compOptInDisabled")} · {new Date(item.createdAt).toLocaleString(i18n.language === "my" ? "my-MM" : "en-US")} · {item.actor?.name ?? item.actor?.role ?? t("unknown")}</li>)}</ul> : t("compNoHistory")}</div>}</li>)}</ul>}{optInMutation.isError && <p role="alert" className="text-sm text-[var(--color-danger)]">{errorText(optInMutation.error)}</p>}</section>}
    </>}
    <section className={`${panel} grid gap-4 sm:grid-cols-2 lg:grid-cols-3`} aria-label={t("compPreviewInputs")}><label className={formLabel.standard}>{t("compPreviewDate")}<input type="date" className={control} value={previewDate} onChange={e => setPreviewDate(e.target.value)} /></label><label className={formLabel.standard}>{t("compParcelCount")}<input type="number" min="1" step="1" className={control} value={previewCount} onChange={e => setPreviewCount(e.target.value)} /></label><label className={formLabel.standard}>{t("compFeeBase")}<input type="number" min="0" step="1" className={control} value={previewFeeBase} onChange={e => setPreviewFeeBase(e.target.value)} /></label></section>
    {previewMutation.isError && <p role="alert" className={`${panel} text-[var(--color-danger)]`}>{errorText(previewMutation.error)}</p>}
    {preview && <section className={`${panel} border-[var(--color-accent-cyan)]/30`} aria-labelledby="comp-preview-title"><h2 id="comp-preview-title" className="text-lg font-bold">{t("compPreviewResult")}</h2><p className="mt-2 text-sm text-[var(--color-text-muted)]">{preview.rider.name} · {townshipName(preview.township)} · {preview.previewDate} · {t("compParcelCount")}: {preview.eligibleParcelCount} · {t("compFeeBase")}: {money(preview.feeBase)} MMK</p><p className="mt-1 text-sm font-semibold text-[var(--color-warning)]">{t("compPreviewNoPosting")}</p><p className="mt-1 text-xs text-[var(--color-text-muted)]">{t("compMethod")}: {t(`compMethod${(preview.selectedRule?.method ?? values.method) === "PERCENTAGE" ? "Percentage" : (preview.selectedRule?.method ?? values.method) === "FIXED" ? "Fixed" : "Hybrid"}`)}</p><dl className="mt-4 grid gap-3 sm:grid-cols-3"><div><dt className="text-sm text-[var(--color-text-muted)]">{t("compFixedComponent")}</dt><dd className="font-semibold">{money(preview.fixedComponent)} MMK</dd></div><div><dt className="text-sm text-[var(--color-text-muted)]">{t("compPercentageComponent")}</dt><dd className="font-semibold">{money(preview.percentageComponent)} MMK</dd></div><div><dt className="text-sm text-[var(--color-text-muted)]">{t("compFinalAmount")}</dt><dd className="font-bold">{money(preview.finalAmount)} MMK</dd></div></dl><p className="mt-2 text-xs text-[var(--color-text-muted)]">{t("compRounding")}: {t("compRoundingHalfUp")}</p></section>}
  </section>;
}
