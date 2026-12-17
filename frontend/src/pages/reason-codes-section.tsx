import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { api } from "@/lib/api";

type Outcome = "PARTIAL" | "FAILED" | "REJECTED";
type ReasonCode = {
  id: string;
  code: string;
  labelEn: string;
  labelMy: string;
  outcome: Outcome;
  noteRequired: boolean;
  active: boolean;
};

const control = "min-h-10 min-w-0 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none transition focus:border-[#0098FF] focus:ring-2 focus:ring-[#0098FF]/15 dark:border-white/10 dark:bg-[#121416]";
const action = "inline-flex min-h-10 items-center justify-center rounded-lg bg-[#171B23] px-4 text-sm font-semibold text-white transition hover:bg-[#252b36] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0098FF] disabled:cursor-not-allowed disabled:opacity-50";
const initialForm = { code: "", labelEn: "", labelMy: "", outcome: "PARTIAL" as Outcome, noteRequired: false };

export function ReasonCodesSection() {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const [form, setForm] = useState(initialForm);
  const reasons = useQuery({
    queryKey: ["reason-codes"],
    queryFn: () => api<ReasonCode[]>("/master-data/reason-codes").then((response) => response.data),
  });
  const createReason = useMutation({
    mutationFn: () => api("/master-data/reason-codes", { method: "POST", body: JSON.stringify(form) }),
    onSuccess: async () => {
      setForm(initialForm);
      await queryClient.invalidateQueries({ queryKey: ["reason-codes"] });
    },
  });
  const toggleReason = useMutation({
    mutationFn: (reason: ReasonCode) => api(`/master-data/reason-codes/${reason.id}`, {
      method: "PATCH",
      body: JSON.stringify({ active: !reason.active }),
    }),
    onSuccess: async () => queryClient.invalidateQueries({ queryKey: ["reason-codes"] }),
  });
  const valid = form.code.trim().length >= 2 && form.labelEn.trim().length >= 2 && form.labelMy.trim().length >= 1;

  return <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-white/10 dark:bg-[#181a1d] lg:col-span-2">
    <h2 className="font-display text-lg font-bold">{t("reasonCodeManagement")}</h2>
    <p className="mt-1 text-sm text-slate-500">{t("reasonCodeManagementDescription")}</p>
    <form className="mt-4 grid gap-2 md:grid-cols-6" onSubmit={(event) => { event.preventDefault(); if (valid) createReason.mutate(); }}>
      <input aria-label={t("reasonCode")} value={form.code} onChange={(event) => setForm((value) => ({ ...value, code: event.target.value.toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_+|_+$/g, "") }))} className={control} placeholder={t("reasonCode")} />
      <input aria-label={t("reasonLabelEnglish")} value={form.labelEn} onChange={(event) => setForm((value) => ({ ...value, labelEn: event.target.value }))} className={control} placeholder={t("reasonLabelEnglish")} />
      <input aria-label={t("reasonLabelMyanmar")} value={form.labelMy} onChange={(event) => setForm((value) => ({ ...value, labelMy: event.target.value }))} className={control} placeholder={t("reasonLabelMyanmar")} />
      <select aria-label={t("reasonOutcome")} value={form.outcome} onChange={(event) => setForm((value) => ({ ...value, outcome: event.target.value as Outcome }))} className={control}>
        <option value="PARTIAL">{t("partial")}</option><option value="FAILED">{t("failed")}</option><option value="REJECTED">{t("rejected")}</option>
      </select>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.noteRequired} onChange={(event) => setForm((value) => ({ ...value, noteRequired: event.target.checked }))} />{t("noteRequired")}</label>
      <button disabled={!valid || createReason.isPending} className={action}>{t("addReasonCode")}</button>
    </form>
    {reasons.isLoading ? <p className="mt-5">{t("loading")}</p> : reasons.isError ? <button className={`${control} mt-5`} onClick={() => void reasons.refetch()}>{t("retry")}</button> : <ul className="mt-5 grid gap-2 md:grid-cols-2">{reasons.data?.map((reason) => <li key={reason.id} className="flex min-w-0 items-center justify-between gap-3 rounded-lg border border-slate-100 bg-slate-50/70 p-3 text-sm dark:border-white/5 dark:bg-white/[0.03]"><span className="min-w-0"><b className="block truncate">{i18n.resolvedLanguage === "my" ? reason.labelMy : reason.labelEn}</b><span className="text-xs text-slate-500">{reason.code} · {t(reason.outcome.toLowerCase())}</span></span><button aria-label={t(reason.active ? "deactivateReason" : "activateReason", { reason: reason.code })} disabled={toggleReason.isPending} onClick={() => toggleReason.mutate(reason)} className="inline-flex min-h-8 shrink-0 items-center rounded-md border border-slate-200 bg-white px-2.5 text-xs font-semibold hover:bg-slate-50 dark:border-white/10 dark:bg-[#181a1d]">{t(reason.active ? "active" : "inactive")}</button></li>)}</ul>}
  </section>;
}
