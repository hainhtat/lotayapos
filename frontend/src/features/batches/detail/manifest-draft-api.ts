import { api, apiRaw } from "@/lib/api";

export type DraftIssue = { field: string; reason: string };
export type ManifestDraftRow = {
  id: string; sourcePage: number; sourceRow: number; orderId: string | null;
  customerName: string; customerPhone: string | null; address: string;
  codAmount: number | null; townshipId: string | null;
  status: "READY" | "NEEDS_REVIEW" | "IMPORTED" | "FAILED";
  issues: DraftIssue[]; evidence?: { sourceText?: string; rawText?: string; amountKind?: string };
  manualCod?: boolean; locationMatch?: "SAFE_MATCH" | "MULTIPLE_MATCHES" | "NO_MATCH" | "NEEDS_CONFIRMATION";
};
export type ManifestDraft = {
  id: string; revision: number; amountInterpretation: "COD" | "OTHER" | null; rows: ManifestDraftRow[];
  reconciliation?: { declaredCount: number | null; declaredTotal: number | null; totalKind?: string | null; extractedCount: number; extractedTotal: number };
};
const base = (batchId: string) => `/operations/batches/${encodeURIComponent(batchId)}/manifest-drafts`;
export async function uploadManifestDraft(batchId: string, file: File) {
  const response = await apiRaw(base(batchId), { method: "POST", headers: { "content-type": "application/pdf" }, body: file });
  return (await response.json() as { data: ManifestDraft }).data;
}
export const getManifestDraft = (batchId: string, id: string) => api<ManifestDraft>(`${base(batchId)}/${encodeURIComponent(id)}`).then(r => r.data);
export const updateManifestDraftRow = (batchId: string, id: string, rowId: string, values: Record<string, unknown>, reviewedFields: string[]) =>
  api<ManifestDraft>(`${base(batchId)}/${encodeURIComponent(id)}/rows/${encodeURIComponent(rowId)}`, { method: "PATCH", body: JSON.stringify({ values, reviewedFields }) }).then(r => r.data);
export const confirmManifestDraft = (batchId: string, id: string) =>
  api<ManifestDraft>(`${base(batchId)}/${encodeURIComponent(id)}/confirm`, { method: "POST", body: JSON.stringify({}) }).then(r => r.data);
export const setManifestAmountKind = (batchId: string, id: string, kind: "COD" | "OTHER") =>
  api<ManifestDraft>(`${base(batchId)}/${encodeURIComponent(id)}/amount-kind`, { method: "POST", body: JSON.stringify({ kind }) }).then(r => r.data);
export const listManifestDrafts = (batchId: string) => api<Array<{ id: string; createdAt: string; updatedAt: string }>>(base(batchId)).then(r => r.data);
