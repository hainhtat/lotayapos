import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { LocationSuggestion, LocationSuggestionCandidate, ManifestField, ManifestPreview, ManifestPreviewRow } from "./batch-detail-types";
import { blank, manifestReviewSummary, normalizeCodAmount } from "./parcel-draft-rules";
import { ManifestFieldReview, manifestFieldInputs, manifestFields } from "./manifest-field-review";

type Props = { batchId: string; preview: ManifestPreview; suggestions: LocationSuggestion[]; suggestionPending: boolean; suggestionError: boolean; onRetrySuggestions: () => void; ignoredSuggestions: number[]; onIgnoreSuggestion: (index: number) => void; onApplyCandidate: (index: number, candidate: LocationSuggestionCandidate) => void; onApplySafe: () => void; onCancel: () => void; onApply: (rows: ManifestPreviewRow[]) => void };

export function ManifestReviewTable({ batchId, preview, suggestions, suggestionPending, suggestionError, onRetrySuggestions, ignoredSuggestions, onIgnoreSuggestion, onApplyCandidate, onApplySafe, onCancel, onApply }: Props) {
  const { t, i18n } = useTranslation();
  const [needsReviewOnly, setNeedsReviewOnly] = useState(false);
  const [edits, setEdits] = useState<Record<number, Partial<ManifestPreviewRow>>>({});
  const [extra, setExtra] = useState<ManifestPreviewRow[]>([]);
  const [manualCount, setManualCount] = useState("");
  const [manualTotal, setManualTotal] = useState("");
  const [removed, setRemoved] = useState<number[]>([]);
  const [textReviewed, setTextReviewed] = useState(false);
  const [reviewed, setReviewed] = useState<Record<number, ManifestField[]>>({});
  const [amountMeaning, setAmountMeaning] = useState<"" | "COD" | "MANUAL">("");
  const [totalMeaning, setTotalMeaning] = useState<"" | "COD" | "OTHER">("");
  const rows = [...preview.rows, ...extra].map((row, index) => ({ ...row, ...edits[index] }));
  const activeRows = rows.filter((_, index) => !removed.includes(index));
  const review = manifestReviewSummary(activeRows);
  const declaredCount = preview.reconciliation?.declaredCount ?? (manualCount ? Number(manualCount) : null);
  const declaredTotal = preview.reconciliation?.declaredTotal ?? (manualTotal ? Number(manualTotal) : null);
  const valid = activeRows.every((row) => row.customerName.trim() && row.address.trim() && /^\d+$/.test(normalizeCodAmount(row.codAmount)) && Number.isSafeInteger(Number(normalizeCodAmount(row.codAmount))) && Number(normalizeCodAmount(row.codAmount)) <= 2147483647);
  const unspecified = preview.rows.some((row) => row.evidence?.amountKind === "UNSPECIFIED");
  const unknownTotal = preview.reconciliation?.totalKind === "UNSPECIFIED";
  const fieldsReviewed = rows.every((row, index) => removed.includes(index) || !row.evidence ||
    manifestFields.every((field) => row.evidence!.fieldConfidence[field] === "high" || reviewed[index]?.includes(field)));
  const needsTextReview = activeRows.some((row) => !row.evidence && row.warnings.includes("CHECK_MYANMAR_TEXT"));
  const matches = valid && declaredCount === activeRows.length
    && (unknownTotal ? Boolean(totalMeaning) && (totalMeaning === "OTHER" || declaredTotal === review.totalCod) : declaredTotal === review.totalCod)
    && !preview.truncated && (!needsTextReview || textReviewed) && fieldsReviewed && (!unspecified || Boolean(amountMeaning));
  const compareCodTotal = !unknownTotal || totalMeaning === "COD";
  const codDiscrepancy = compareCodTotal && declaredTotal !== null && declaredTotal !== review.totalCod;
  const codReviewRows = rows.flatMap((row, index) => removed.includes(index) ? [] :
    row.evidence?.fieldConfidence.codAmount !== "high" || !row.codAmount || row.codAmount !== preview.rows[index]?.codAmount
      ? [row.evidence?.reference || String(index + 1)] : []);
  let alreadyApplied = false;
  try { alreadyApplied = Boolean(preview.fingerprint && sessionStorage.getItem(`manifest-applied:${batchId}:${preview.fingerprint}`)); } catch { /* storage unavailable */ }
  const possibleDuplicate = rows.some((row, index) => {
    if (removed.includes(index)) return false;
    const original = preview.rows[index];
    return row.warnings.includes("POSSIBLE_EXISTING_PARCEL") && original &&
      row.orderId === original.orderId && row.customerName === original.customerName &&
      row.address === original.address && row.codAmount === original.codAmount;
  });
  const duplicateIndexes = new Set<number>();
  const identities = new Map<string, number>();
  rows.forEach((row, index) => {
    if (removed.includes(index)) return;
    const key = JSON.stringify([row.orderId, row.customerName.trim(), row.address.trim(), normalizeCodAmount(row.codAmount)]);
    const prior = identities.get(key);
    const distinctSourceRows = prior !== undefined && row.evidence && rows[prior]?.evidence &&
      row.evidence.reference !== rows[prior]!.evidence!.reference;
    if (prior !== undefined && !distinctSourceRows) { duplicateIndexes.add(prior); duplicateIndexes.add(index); }
    else identities.set(key, index);
  });
  const byIndex = new Map(suggestions.map((item) => [item.index, item]));
  const counts = { safe: 0, multiple: 0, conflict: 0, none: 0 };
  for (const item of suggestions) {
    if (item.kind === "SAFE") counts.safe++;
    else if (item.kind === "MULTIPLE") counts.multiple++;
    else if (item.kind === "CONFLICT" || item.kind === "NAME_ADDRESS") counts.conflict++;
    else counts.none++;
  }
  const safeCount = suggestions.filter((item) => item.kind === "SAFE" && item.candidates.length === 1 && !preview.rows[item.index]?.townshipId && !ignoredSuggestions.includes(item.index)).length;
  const visible = rows.map((row, index) => ({ row, index, suggestion: edits[index] ? undefined : byIndex.get(index) })).filter(({ row, index, suggestion }) => !removed.includes(index) && (!needsReviewOnly || (!ignoredSuggestions.includes(index) && !row.townshipId && suggestion?.kind !== "SAFE")));
  return <section aria-label={t("manifestPreview")} className="mt-4 rounded-2xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-400/25 dark:bg-amber-400/10">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><h2 className="font-display font-bold">{t("manifestPreview")}</h2><p className="text-sm text-slate-600 dark:text-slate-300">{t("manifestPreviewSummary", { rows: preview.rows.length, pages: preview.pageCount })}</p><p className="mt-1 text-sm font-semibold">{t("manifestCodReview", { total: review.totalCod.toLocaleString(), count: review.needsReview })}</p>{preview.truncated && <p role="alert">{t("manifestTruncated")}</p>}<p className="mt-1 text-xs text-amber-700 dark:text-amber-300">{t("manifestNotSaved")}</p></div>
      <div className="flex gap-2"><button type="button" onClick={onCancel} className="rounded-lg border px-3 py-2 text-sm font-bold">{t("cancel")}</button><button type="button" disabled={!matches || alreadyApplied || possibleDuplicate || !!duplicateIndexes.size} onClick={() => onApply(rows.flatMap((row, index) => removed.includes(index) ? [] : [{ ...row, ...(row.evidence ? { evidence: { ...row.evidence, reviewedFields: reviewed[index] ?? [], ...(amountMeaning ? { amountInterpretation: amountMeaning } : {}) } } : {}) }]))} className="rounded-lg bg-[#1598ef] px-3 py-2 text-sm font-bold text-white disabled:opacity-50">{t("useEditableDraft")}</button></div>
    </div>
    <div className="mt-3 rounded-lg border p-3 text-sm">
      <p role={matches ? "status" : "alert"}>{t("manifestReconciliation", { count: declaredCount ?? t("manifestUnknown"), total: declaredTotal?.toLocaleString() ?? t("manifestUnknown"), extracted: preview.reconciliation?.extractedCount ?? preview.rows.length, extractedTotal: (preview.reconciliation?.extractedTotal ?? manifestReviewSummary(preview.rows).totalCod).toLocaleString(), validated: preview.reconciliation?.validatedCount ?? t("manifestUnknown"), rows: activeRows.length, sum: review.totalCod })}</p>
      {unspecified && <fieldset className="mt-2 space-y-1">
        <legend className="font-semibold">{t("manifestAmountMeaning")}</legend>
        {(["COD", "MANUAL"] as const).map((option) => <label key={option} className="flex gap-2"><input type="radio" name="amount-meaning" checked={amountMeaning === option} onChange={() => {
          setAmountMeaning(option);
          setReviewed({});
          setEdits((current) => Object.fromEntries(rows.map((_, index) => [index, { ...current[index], codAmount: option === "MANUAL" ? "" : preview.rows[index]?.codAmount ?? "" }])));
        }} />{t(`manifestAmount_${option}`)}</label>)}
      </fieldset>}
      {unknownTotal && <fieldset className="mt-2 space-y-1">
        <legend className="font-semibold">{t("manifestTotalMeaning")}</legend>
        {(["COD", "OTHER"] as const).map((option) => <label key={option} className="flex gap-2"><input type="radio" name="total-meaning" checked={totalMeaning === option} onChange={() => setTotalMeaning(option)} />{t(`manifestTotal_${option}`)}</label>)}
      </fieldset>}
      {!matches && <p>{t("manifestReviewSource")}</p>}
      {codDiscrepancy && <p role="alert" className="text-amber-700 dark:text-amber-300">
        {t("manifestCodDiscrepancy", { difference: Math.abs(declaredTotal! - review.totalCod).toLocaleString() })}
        {" "}{codReviewRows.length ? t("manifestCodCandidates", { rows: codReviewRows.slice(0, 30).join(", "), count: codReviewRows.length }) : t("manifestCodReviewAll")}
      </p>}
      {preview.reconciliation?.declaredCount == null && <label>{t("manifestDeclaredCount")} <input type="number" min="1" value={manualCount} onChange={(e) => setManualCount(e.target.value)} className="ml-2 w-24 border" /></label>}
      {preview.reconciliation?.declaredTotal == null && <label className="ml-2">{t("manifestDeclaredTotal")} <input type="number" min="0" value={manualTotal} onChange={(e) => setManualTotal(e.target.value)} className="ml-2 w-32 border" /></label>}
      {alreadyApplied && <p role="alert">{t("manifestAlreadyApplied")}</p>}
      {possibleDuplicate && <p role="alert">{t("manifestDuplicate")}</p>}
      {needsTextReview && <label className="block"><input type="checkbox" checked={textReviewed} onChange={(e) => setTextReviewed(e.target.checked)} /> {t("manifestTextReviewed")}</label>}
      {!!removed.length && <button type="button" className="mr-3 underline" onClick={() => setRemoved([])}>{t("manifestRestoreRows")}</button>}
      <button type="button" className="mt-2 underline" onClick={() => setExtra((current) => [...current, { ...blank(), sourcePage: 0, confidence: 0, warnings: [] }])}>{t("manifestAddRow")}</button>
    </div>
    <div className="mt-4 rounded-xl border border-amber-200 bg-white p-3 dark:border-white/10 dark:bg-[#181a1d]">
      <h3 className="text-sm font-bold">{t("locationSuggestions")}</h3>
      {suggestionPending ? <p role="status" className="mt-2 text-sm">{t("locationSuggestionsLoading")}</p> : suggestionError ? <p role="alert" className="mt-2 text-sm">{t("locationSuggestionsError")} <button type="button" onClick={onRetrySuggestions} className="font-bold text-[#0787df] underline">{t("retry")}</button></p> : <><p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{t("locationSuggestionCounts", counts)}</p><div className="mt-3 flex flex-wrap gap-2"><button type="button" disabled={!safeCount || !!Object.keys(edits).length || !!removed.length} onClick={onApplySafe} className="rounded-lg bg-[#1598ef] px-3 py-2 text-sm font-bold text-white disabled:opacity-50">{t("applySafeLocations", { count: safeCount })}</button><button type="button" aria-pressed={needsReviewOnly} onClick={() => setNeedsReviewOnly((value) => !value)} className="rounded-lg border px-3 py-2 text-sm font-bold">{needsReviewOnly ? t("showAllRows") : t("showRowsNeedingReview")}</button></div></>}
    </div>
    <div className="mt-3 max-h-[32rem] space-y-2 overflow-y-auto">
      {visible.map(({ row, index, suggestion }) => <article key={index} className="rounded-xl border border-amber-200 bg-white p-3 text-sm dark:border-white/10 dark:bg-[#181a1d]">
        <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-bold">{t("rowNumber", { number: row.evidence?.reference || index + 1 })} · {row.customerPhone || t("phoneMissingShort")}</h3><span className="text-xs text-slate-500">{t("sourcePage")} {row.sourcePage} · {row.orderId || row.customerName}</span></div>
        <p className="mt-1 font-medium">{row.customerName}</p>
        <p className="mt-1 text-slate-700 dark:text-slate-200">{row.address || t("addressMissingShort")}</p>
        <ManifestFieldReview row={row} reviewed={reviewed[index] ?? []}
          onConfirm={(field, checked) => setReviewed((current) => ({ ...current, [index]: checked ? [...(current[index] ?? []), field] : (current[index] ?? []).filter((entry) => entry !== field) }))}
          onEdit={(field, value) => {
            setReviewed((current) => ({ ...current, [index]: (current[index] ?? []).filter((entry) => entry !== field) }));
            setEdits((current) => ({ ...current, [index]: { ...current[index], [manifestFieldInputs[field]]: value } }));
          }} />
        {row.warnings.includes("CHECK_MYANMAR_TEXT") && <p className="text-amber-700">{t("manifestCheckText")}</p>}
        {(duplicateIndexes.has(index) || row.warnings.includes("POSSIBLE_EXISTING_PARCEL")) && <p role="alert">{t("manifestDuplicate")}</p>}
        <details className="mt-2"><summary className="cursor-pointer">{t("manifestReviewRow")}</summary>
          {(["orderId", "customerName", "address", "customerPhone", "codAmount"] as const).map((field) => <label key={field} className="mt-1 block">{field}
            <input className="ml-2 w-full rounded border px-2 py-1" value={row[field]} onChange={(e) => { setTextReviewed(false);
              const changed = manifestFields.find((entry) => manifestFieldInputs[entry] === field);
              if (changed) setReviewed((current) => ({ ...current, [index]: (current[index] ?? []).filter((entry) => entry !== changed) }));
              setEdits((current) => ({ ...current, [index]: { ...current[index], [field]: e.target.value } })); }} />
          </label>)}
        </details>
        <button type="button" className="mt-2 text-xs underline" onClick={() => setRemoved((current) => [...current, index])}>{t("manifestRemoveRow")}</button>
        {row.townshipId && <p className="mt-1 text-xs text-emerald-700 dark:text-emerald-300">{t("locationSelected")}</p>}
        {suggestion && !ignoredSuggestions.includes(index) && !row.townshipId && suggestion.candidates.length > 0 && <div className="mt-2 border-t pt-2 dark:border-white/10"><p className="text-xs font-semibold text-slate-500">{t(suggestion.kind === "NAME_ADDRESS" ? "possibleSecondPhoneMatch" : suggestion.kind === "CONFLICT" ? "locationConflict" : "previouslyUsedForShop")}</p><div className="mt-2 space-y-2">{suggestion.candidates.map((candidate, candidateIndex) => <div key={`${candidate.townshipId}-${candidateIndex}`} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 p-2 dark:bg-white/5"><div><p className="font-semibold">{candidate.customerName}</p><p>{candidate.address} · {candidate.township} · {candidate.regionState}</p><p className="text-xs text-slate-500">{new Intl.DateTimeFormat(i18n.resolvedLanguage === "my" ? "my-MM" : "en-GB", { dateStyle: "medium" }).format(new Date(candidate.lastUsedAt))}</p></div><button type="button" onClick={() => onApplyCandidate(index, candidate)} className="rounded-lg border border-[#1598ef] px-2 py-1 font-semibold text-[#0787df]">{t("useSuggestedLocation")}</button></div>)}</div><button type="button" onClick={() => onIgnoreSuggestion(index)} className="mt-2 text-xs font-semibold text-slate-500 underline">{t("ignoreSuggestion")}</button></div>}
        {suggestion?.kind === "NONE" && !row.townshipId && <p className="mt-2 text-xs text-slate-500">{t("noSavedLocation")}</p>}
      </article>)}
      {!visible.length && <p className="py-6 text-center text-sm text-slate-500">{t("noRowsNeedingReview")}</p>}
    </div>
  </section>;
}
