import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import type { Township } from "./batch-detail-types";
import { confirmManifestDraft, getManifestDraft, listManifestDrafts, setManifestAmountKind, updateManifestDraftRow, uploadManifestDraft, type ManifestDraft, type ManifestDraftRow } from "./manifest-draft-api";
import { TownshipSelect } from "../../../components/township-select";
import { ManifestUploadControl } from "./manifest-import";

const fieldKeys = ["customerName", "customerPhone", "address", "codAmount", "orderId", "townshipId"] as const;
type Field = typeof fieldKeys[number];
const issueField = (field: string): Field | null => ({
  identity: "orderId", phone: "customerPhone", customerName: "customerName", address: "address",
  codAmount: "codAmount", orderId: "orderId", townshipId: "townshipId",
} as Record<string, Field>)[field] ?? null;
const storageKey = (batchId: string) => `manifest-draft:${batchId}`;
function savedId(batchId: string) { try { return localStorage.getItem(storageKey(batchId)) ?? ""; } catch { return ""; } }
function remember(batchId: string, id: string) { try { localStorage.setItem(storageKey(batchId), id); } catch { /* storage unavailable */ } }

export function ManifestDraftWorkspace({ batchId, townships }: { batchId: string; townships: Township[] }) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const [id, setId] = useState(() => savedId(batchId));
  const [filter, setFilter] = useState<"ALL" | "READY" | "NEEDS_REVIEW" | "IMPORTED">("ALL");
  const [review, setReview] = useState(false);
  const [reviewIndex, setReviewIndex] = useState(0);
  const [closed, setClosed] = useState(false);
  const key = ["manifest-draft", batchId, id];
  const history = useQuery({ queryKey: ["manifest-drafts", batchId], queryFn: () => listManifestDrafts(batchId), retry: false });
  const query = useQuery({ queryKey: key, queryFn: () => getManifestDraft(batchId, id), enabled: !!id && !closed, retry: false });
  const accept = (draft: ManifestDraft) => {
    remember(batchId, draft.id); setId(draft.id); setClosed(false);
    void client.invalidateQueries({ queryKey: ["manifest-drafts", batchId] });
    client.setQueryData(["manifest-draft", batchId, draft.id], draft);
  };
  const upload = useMutation({ mutationFn: (file: File) => uploadManifestDraft(batchId, file), onSuccess: accept });
  const action = useMutation({
    mutationFn: (kind: "confirm" | "COD" | "OTHER") => kind === "confirm" ? confirmManifestDraft(batchId, id) : setManifestAmountKind(batchId, id, kind),
    onSuccess: async (draft, kind) => {
      accept(draft);
      if (kind === "confirm") await Promise.all([client.invalidateQueries({ queryKey: ["batch", batchId] }), client.invalidateQueries({ queryKey: ["parcels"] })]);
    },
  });
  const edit = useMutation({
    mutationFn: ({ rowId, values, fields }: { rowId: string; values: Record<string, unknown>; fields: string[] }) =>
      updateManifestDraftRow(batchId, id, rowId, values, fields),
    onSuccess: accept,
  });
  const draft = query.data;
  const busy = upload.isPending || action.isPending || edit.isPending;
  const counts = { READY: 0, NEEDS_REVIEW: 0, IMPORTED: 0, FAILED: 0 };
  draft?.rows.forEach(row => counts[row.status]++);
  const codTotal = draft?.rows.reduce((sum, row) => sum + (row.codAmount ?? 0), 0) ?? 0;
  const codIncomplete = draft?.rows.some(row => row.codAmount === null ||
    (row.evidence?.amountKind === "UNSPECIFIED" && draft.amountInterpretation !== "COD" && !row.manualCod)) ?? true;
  const totalMismatch = draft?.reconciliation?.totalKind === "COD" && draft.reconciliation.declaredTotal !== null &&
    !codIncomplete && codTotal !== draft.reconciliation.declaredTotal;
  const amountRows = draft?.rows.filter(row => row.codAmount === null || row.manualCod).map(row => row.sourceRow) ?? [];
  const matching = draft?.rows.filter(row => (filter === "ALL" || row.status === filter) && (!review || row.status === "NEEDS_REVIEW")) ?? [];
  const currentReview = Math.min(reviewIndex, Math.max(0, matching.length - 1));
  const visible = review ? matching.slice(currentReview, currentReview + 1) : matching;
  const error = upload.error || action.error || edit.error || query.error;
  return <section className="mt-4 space-y-3">
    <div className="flex flex-wrap items-center gap-3"><ManifestUploadControl pending={upload.isPending} onUpload={file => upload.mutate(file)} /></div>
    {!!history.data?.length && <div className="flex flex-wrap items-center gap-2 border-t pt-3 text-sm">
      <span className="font-semibold">{t("manifestDraftHistory")}</span>
      {history.data.map(item => <button key={item.id} type="button" className="rounded border px-2 py-1" onClick={() => { remember(batchId, item.id); setId(item.id); setClosed(false); setReview(false); setFilter("ALL"); }}>
        {new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(item.createdAt))}
      </button>)}
    </div>}
    {closed && id && <button type="button" className="rounded border px-3 py-2 text-sm" onClick={() => setClosed(false)}>{t("manifestDraftResume")}</button>}
    {error && <p role="alert" className="text-sm text-rose-700">{error.message}</p>}
    {!closed && id && query.isPending && <p role="status">{t("loading")}</p>}
    {!closed && draft && <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-[#181a1d]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display font-bold">{t("manifestPreview")}</h2>
        <button type="button" className="rounded border px-3 py-1 text-sm" onClick={() => setClosed(true)}>{t("close")}</button>
      </div>
      <p role="status" className="mt-2 text-sm">{t("manifestDraftSummary", { total: draft.rows.length, ready: counts.READY, review: counts.NEEDS_REVIEW, failed: counts.FAILED, imported: counts.IMPORTED })}</p>
      {draft.reconciliation && <div className="mt-2 space-y-1 text-xs text-slate-500">
        <p>{t("manifestDraftReconciliation", { count: draft.reconciliation.declaredCount ?? "—", total: draft.reconciliation.declaredTotal ?? "—", extracted: draft.reconciliation.extractedTotal })}</p>
        <p>{t("manifestDraftCountStatus")} {t(draft.reconciliation.declaredCount === null ? "manifestDraftUnknown" :
          draft.reconciliation.declaredCount === draft.rows.length ? "manifestDraftMatched" : "manifestDraftMismatch")}</p>
        <p>{t(draft.reconciliation.totalKind === "COD" ? "manifestDraftTotalStatus" : "manifestDraftDeclaredCodStatus")} {t(draft.reconciliation.totalKind !== "COD" || draft.reconciliation.declaredTotal === null ? "manifestDraftUnknown" :
          codIncomplete ? "manifestDraftIncomplete" : totalMismatch ? "manifestDraftMismatch" : "manifestDraftMatched")}</p>
        {!codIncomplete && <p>{t("manifestDraftExtractedCod", { amount: codTotal.toLocaleString() })}</p>}
        {totalMismatch && <p className="text-amber-700 dark:text-amber-300">{t("manifestDraftDifference", { amount: (codTotal - (draft.reconciliation.declaredTotal ?? 0)).toLocaleString() })}</p>}
        {draft.reconciliation.totalKind === "COD" && !!amountRows.length && <p>{t("manifestDraftAmountRows", { rows: amountRows.join(", ") })}</p>}
        {totalMismatch && !amountRows.length && <p>{t("manifestDraftUnattributed")}</p>}
      </div>}
      {draft.rows.some(row => row.evidence?.amountKind === "UNSPECIFIED") && <div className="mt-3 flex flex-wrap items-center gap-2">
        <span className="text-sm">{t(draft.amountInterpretation === "COD" ? "manifestDraftCodConfirmed" : draft.amountInterpretation === "OTHER" ? "manifestDraftOtherAmount" : "manifestAmountMeaning")}</span>
        <button type="button" aria-pressed={draft.amountInterpretation === "COD"} disabled={busy || !!counts.IMPORTED || draft.amountInterpretation === "COD"} className="rounded border px-2 py-1 text-sm aria-pressed:bg-slate-100 aria-pressed:text-slate-900" onClick={() => action.mutate("COD")}>{t("manifestAmount_COD")}</button>
        <button type="button" aria-pressed={draft.amountInterpretation === "OTHER"} disabled={busy || !!counts.IMPORTED || draft.amountInterpretation === "OTHER"} className="rounded border px-2 py-1 text-sm aria-pressed:bg-slate-100 aria-pressed:text-slate-900" onClick={() => action.mutate("OTHER")}>{t("manifestDraftOtherAmount")}</button>
      </div>}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {(["ALL", "READY", "NEEDS_REVIEW", "IMPORTED"] as const).map(value => <button key={value} type="button" aria-pressed={filter === value && !review} className={`rounded-lg border px-3 py-1 text-sm ${filter === value && !review ? "bg-slate-100 text-slate-900" : ""}`} onClick={() => { setFilter(value); setReview(false); }}>{t(`manifestDraft_${value}`)}</button>)}
        <button type="button" aria-pressed={review} className="rounded-lg border px-3 py-1 text-sm" onClick={() => { setReview(!review); setReviewIndex(0); setFilter("ALL"); }}>{t("manifestDraftExceptions")}</button>
        <button type="button" disabled={busy || !counts.READY} className="rounded-lg bg-[#171b23] px-3 py-2 text-sm font-semibold text-white disabled:opacity-50" onClick={() => action.mutate("confirm")}>{t("manifestDraftConfirm", { count: counts.READY })}</button>
      </div>
      {review && matching.length > 0 && <div className="mt-3 flex items-center gap-3 text-sm">
        <button type="button" disabled={currentReview === 0} className="rounded border px-2 py-1 disabled:opacity-50" onClick={() => setReviewIndex(currentReview - 1)}>{t("manifestDraftPrevious")}</button>
        <span>{currentReview + 1} / {matching.length}</span>
        <button type="button" disabled={currentReview >= matching.length - 1} className="rounded border px-2 py-1 disabled:opacity-50" onClick={() => setReviewIndex(currentReview + 1)}>{t("manifestDraftNext")}</button>
      </div>}
      <div className="mt-3 space-y-2">
        {visible.map(row => <DraftRow key={`${review ? "review" : "list"}:${row.id}`} row={row} openForReview={review} townships={townships} busy={busy} onSave={(values, fields) => edit.mutate({ rowId: row.id, values, fields })} />)}
        {!visible.length && <p className="py-3 text-sm text-slate-500">{t("empty")}</p>}
      </div>
    </div>}
  </section>;
}

function DraftRow({ row, townships, busy, openForReview, onSave }: { row: ManifestDraftRow; townships: Township[]; busy: boolean; openForReview: boolean; onSave: (values: Record<string, unknown>, fields: string[]) => void }) {
  const { t } = useTranslation();
  const [mode, setMode] = useState<"issues" | "all" | null>(openForReview ? "issues" : null);
  const [invalidAmount, setInvalidAmount] = useState(false);
  const [reviewed, setReviewed] = useState<Field[]>([]);
  const [values, setValues] = useState<Record<Field, string>>(() => Object.fromEntries(fieldKeys.map(field => [field, String(row[field] ?? "")])) as Record<Field, string>);
  useEffect(() => {
    setValues(Object.fromEntries(fieldKeys.map(field => [field, String(row[field] ?? "")])) as Record<Field, string>);
    setMode(openForReview ? "issues" : null);
    setReviewed([]);
    setInvalidAmount(false);
  }, [row, openForReview]);
  const fields = mode === "all" ? fieldKeys : [...new Set(row.issues.map(issue => issueField(issue.field)).filter((field): field is Field => !!field))];
  const changed = (field: Field) => values[field] !== String(row[field] ?? "");
  const updated = fields.filter(field => changed(field) || reviewed.includes(field));
  const save = () => {
    const payload: Record<string, unknown> = {};
    for (const field of updated) {
      if (field === "codAmount") {
        if (!/^\d+$/.test(values[field]) || Number(values[field]) > 2147483647) { setInvalidAmount(true); return; }
        setInvalidAmount(false);
        payload[field] = Number(values[field]);
      } else payload[field] = field === "townshipId" ? values[field] || null : values[field];
    }
    onSave(payload, updated.filter(field => field !== "townshipId").map(field => field === "customerPhone" ? "phone" : field === "orderId" ? "identity" : field));
  };
  return <article className="rounded-lg border border-slate-200 p-3 text-sm dark:border-white/10">
    <div className="flex flex-wrap justify-between gap-2">
      <div><span className="font-semibold">{row.customerName || t("empty")}</span><span className="ml-2 text-xs text-slate-500">#{row.orderId || "—"} · {t("manifestDraftSourceRow", { page: row.sourcePage, row: row.sourceRow })}</span></div>
      <span className="text-xs font-medium text-slate-500">{t(`manifestDraft_${row.status}`)}</span>
    </div>
    <p className="mt-1 line-clamp-2 text-slate-600 dark:text-slate-300">{row.customerPhone || "—"} · {row.address || "—"} · {row.codAmount === null ? "—" : row.codAmount.toLocaleString()}</p>
    {row.evidence?.sourceText && <details className="mt-2 text-xs text-slate-500"><summary className="cursor-pointer">{t("manifestSourceText")}</summary><pre className="whitespace-pre-wrap break-words">{row.evidence.sourceText}</pre>
      {row.locationMatch && <p>{t("manifestDraftLocationMatch")} {t(`manifestDraftLocation_${row.locationMatch}`)}</p>}
    </details>}
    {row.status !== "IMPORTED" && <><div className="mt-2 flex gap-3">
      <button type="button" className="text-xs font-semibold text-[#0787df] underline" onClick={() => setMode(mode ? null : row.issues.length ? "issues" : "all")}>{t(mode ? "cancel" : row.issues.length ? "manifestDraftReview" : "edit")}</button>
      {mode === "issues" && <button type="button" className="text-xs font-semibold underline" onClick={() => setMode("all")}>{t("edit")}</button>}
    </div>
      {mode && <div className="mt-2 space-y-2">
        {mode === "issues" && row.issues.map((issue, i) => <p key={i} className="text-xs text-amber-700 dark:text-amber-300">{issue.reason}</p>)}
        {fields.map(field => <div key={field}><div className="block text-xs font-semibold">{t(`manifestDraftField_${field}`)}
          {field === "townshipId" ? <TownshipSelect label={t("township")} options={townships} value={values[field]} onChange={value => setValues({ ...values, [field]: value })} /> : <input aria-label={t(`manifestDraftField_${field}`)} className="mt-1 block w-full rounded border bg-transparent p-2" value={values[field]} inputMode={field === "codAmount" ? "numeric" : undefined} onChange={e => setValues({ ...values, [field]: e.target.value })} />}
        </div>
          {field !== "townshipId" && row.issues.some(issue => issueField(issue.field) === field) && <label className="mt-1 inline-flex items-center gap-2 text-xs">
            <input type="checkbox" checked={reviewed.includes(field)} onChange={e => setReviewed(current => e.target.checked ? [...current, field] : current.filter(f => f !== field))} />
            {t(field === "orderId" && !values.orderId ? "manifestDraftNoOrderId" : "manifestDraftFieldReviewed")}
          </label>}
        </div>)}
        {invalidAmount && <p role="alert" className="text-xs text-rose-700">{t("manifestDraftInvalidAmount")}</p>}
        {!!fields.length && <button type="button" disabled={busy || !updated.length} className="rounded border px-3 py-1 font-semibold disabled:opacity-50" onClick={save}>{t("manifestDraftSaveReview")}</button>}
      </div>}
    </>}
  </article>;
}
