import { useTranslation } from "react-i18next";
import type { ManifestField, ManifestPreviewRow } from "./batch-detail-types";

export const manifestFieldInputs = {
  identity: "orderId", customerName: "customerName", phone: "customerPhone",
  address: "address", codAmount: "codAmount",
} as const;
export const manifestFields = Object.keys(manifestFieldInputs) as ManifestField[];

export function ManifestFieldReview({ row, reviewed, onConfirm, onEdit }: {
  row: ManifestPreviewRow; reviewed: ManifestField[];
  onConfirm: (field: ManifestField, checked: boolean) => void;
  onEdit: (field: ManifestField, value: string) => void;
}) {
  const { t } = useTranslation();
  if (!row.evidence) return null;
  return <div className="mt-2 space-y-2">
    {row.evidence.sourceTrackingNumber && <p>{t("manifestSourceTracking")}: {row.evidence.sourceTrackingNumber}</p>}
    {manifestFields.filter((field) => row.evidence!.fieldConfidence[field] !== "high").map((field) => {
      const input = manifestFieldInputs[field];
      return <div key={field} className="rounded border border-amber-300 p-2">
        <label className="block font-semibold">{t(`manifestField_${field}`)} · {t(`manifestConfidence_${row.evidence!.fieldConfidence[field]}`)}</label>
        <input aria-label={t(`manifestField_${field}`)} className="mt-1 w-full rounded border px-2 py-1" value={row[input]}
          onChange={(event) => onEdit(field, event.target.value)} />
        <label className="mt-1 flex items-center gap-2"><input type="checkbox" checked={reviewed.includes(field)}
          onChange={(event) => onConfirm(field, event.target.checked)} /> {t("manifestFieldConfirmed")}</label>
      </div>;
    })}
    <details><summary className="cursor-pointer">{t("manifestSourceText")}</summary>
      <pre className="whitespace-pre-wrap break-words text-xs">{row.evidence.sourceText}</pre>
      <pre className="whitespace-pre-wrap break-words text-xs">{row.evidence.rawText}</pre>
    </details>
  </div>;
}
