import { createHash, randomUUID } from "node:crypto";
import { prisma } from "../config/database.js";
import { ApiError } from "../utils/api-error.js";
import { previewManifestPdf } from "./manifest-import.service.js";
import { suggestParcelLocations } from "./parcel-location-suggestions.service.js";
import { bulkCreateParcels } from "./operations.service.js";
import { matchManifestTownship } from "../utils/manifest-township-match.js";
import { suspiciousText, type ManifestEvidence, type ManifestField } from "../utils/manifest-structured-parser.js";

type Actor = { id: string; role: string };
type Field = ManifestField | "townshipId";
type Issue = { field: Field; reason: string };
type Row = {
  id: string; sourcePage: number; sourceRow: number; orderId: string; customerName: string;
  customerPhone: string; address: string; codAmount: number | null; townshipId: string | null;
  status: "READY" | "NEEDS_REVIEW" | "IMPORTED" | "FAILED"; issues: Issue[];
  evidence: ManifestEvidence; reviewedFields: ManifestField[]; corrections: Array<{ actorId: string; at: string; before: Record<string, unknown>; after: Record<string, unknown> }>;
  parcelId?: string;
  manualCod?: boolean;
  locationMatch?: "SAFE_MATCH" | "MULTIPLE_MATCHES" | "NO_MATCH" | "NEEDS_CONFIRMATION";
};
type Document = { rows: Row[]; reconciliation: Awaited<ReturnType<typeof previewManifestPdf>>["reconciliation"]; amountInterpretation: "COD" | "OTHER" | null; amountDecisions?: Array<{ actorId: string; at: string; kind: "COD" | "OTHER" }> };
const fields: ManifestField[] = ["identity", "customerName", "phone", "address", "codAmount"];
const validAmount = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= 2147483647;

async function access(batchId: string, actor: Actor) {
  const user = await prisma.user.findUnique({ where: { id: actor.id }, select: { active: true, role: true, hubId: true } });
  if (!user?.active || user.role !== actor.role || !["SUPERADMIN", "OPERATIONS_MANAGER", "DISPATCHER"].includes(user.role))
    throw new ApiError(403, "FORBIDDEN", "You may not add parcels");
  const batch = await prisma.batch.findFirst({ where: { id: batchId, ...(user.role === "SUPERADMIN" ? {} : { hubId: user.hubId }) }, select: { id: true, finalizedAt: true } });
  if (!batch) throw new ApiError(404, "BATCH_NOT_FOUND", "Batch not found");
  return batch;
}
function assess(row: Row, doc: Document) {
  if (row.status === "IMPORTED") return row;
  const issues: Issue[] = [];
  const add = (field: Field, reason: string) => issues.push({ field, reason });
  if (row.orderId.length > 255 || (!row.orderId.trim() &&
      (row.evidence.fieldConfidence.identity === "high" || !row.reviewedFields.includes("identity"))))
    add("identity", "Confirm the OS Order ID or verify that the source has none");
  if (!row.customerName.trim()) add("customerName", "Customer name is missing");
  if (!row.address.trim()) add("address", "Delivery address is missing");
  if (row.customerPhone.length > 50) add("phone", "Phone exceeds 50 characters");
  if (!validAmount(row.codAmount)) add("codAmount", "A valid COD amount is required, including explicit zero");
  if (row.evidence.amountKind === "UNSPECIFIED" && doc.amountInterpretation !== "COD" && !row.manualCod)
    add("codAmount", doc.amountInterpretation === "OTHER" ? "Enter the actual COD amount" : "Confirm the Amount column as COD or enter the actual COD");
  if (!row.townshipId) add("townshipId", "Select a recognized township for parcel creation");
  for (const field of fields) {
    if (row.reviewedFields.includes(field)) continue;
    if (row.evidence.fieldConfidence[field] === "review") {
      if (field === "codAmount" && row.evidence.amountKind === "UNSPECIFIED" && doc.amountInterpretation === "COD") {
        // Generic column semantics are resolved document-wide, but spatial uncertainty is retained.
        if (row.evidence.amountAssociation !== "high") add(field, "Amount association is uncertain; verify its row");
      } else add(field, row.evidence.fieldReasons?.[field] ?? (field === "codAmount" && row.evidence.amountKind === "UNSPECIFIED"
        ? "Confirm whether the Amount column represents COD" : "Extracted value is uncertain; verify this field"));
    }
  }
  row.issues = issues;
  row.status = issues.length ? "NEEDS_REVIEW" : "READY";
  return row;
}
function output(id: string, revision: number, doc: Document) { return { id, revision, ...doc }; }

export async function createManifestDraft(batchId: string, pdf: Buffer, actor: Actor) {
  const batch = await access(batchId, actor);
  if (batch.finalizedAt) throw new ApiError(409, "BATCH_FINALIZED", "A finalized batch cannot accept parcels");
  const fingerprint = createHash("sha256").update(pdf).digest("hex");
  const existing = await prisma.parcelManifestDraft.findUnique({ where: { batchId_fingerprint: { batchId, fingerprint } } });
  if (existing) return getManifestDraft(batchId, existing.id, actor);
  const preview = await previewManifestPdf(batchId, pdf, actor);
  const townships = await prisma.township.findMany({ select: { id: true, nameEn: true, nameMy: true } });
  const suggestions = await suggestParcelLocations(batchId, preview.rows.map(r => ({ customerName: r.customerName, customerPhone: r.customerPhone, address: r.address })), actor);
  const doc: Document = {
    reconciliation: preview.reconciliation, amountInterpretation: null,
    rows: preview.rows.map((r, index) => {
      const match = matchManifestTownship(r.address, townships);
      return assess({ id: randomUUID(), sourcePage: r.sourcePage, sourceRow: r.evidence.sourceRowIndex,
        orderId: r.orderId, customerName: r.customerName, customerPhone: r.customerPhone, address: r.address,
        codAmount: r.codAmount, townshipId: match.kind === "MATCH" ? match.townshipId : null,
        status: "NEEDS_REVIEW", issues: [], evidence: r.evidence, reviewedFields: [], corrections: [],
        locationMatch: suggestions.rows[index]?.kind === "SAFE" ? "SAFE_MATCH" : suggestions.rows[index]?.kind === "MULTIPLE" ? "MULTIPLE_MATCHES" : suggestions.rows[index]?.kind === "NONE" ? "NO_MATCH" : "NEEDS_CONFIRMATION" },
      { rows: [], reconciliation: preview.reconciliation, amountInterpretation: null });
    }),
  };
  try {
    const saved = await prisma.parcelManifestDraft.create({ data: { batchId, fingerprint: preview.fingerprint, documentJson: JSON.stringify(doc), createdBy: actor.id } });
    return output(saved.id, saved.revision, doc);
  } catch (error) {
    if ((error as { code?: string }).code !== "P2002") throw error;
    const saved = await prisma.parcelManifestDraft.findUniqueOrThrow({ where: { batchId_fingerprint: { batchId, fingerprint: preview.fingerprint } } });
    return getManifestDraft(batchId, saved.id, actor);
  }
}

export async function listManifestDrafts(batchId: string, actor: Actor) {
  await access(batchId, actor);
  return prisma.parcelManifestDraft.findMany({ where: { batchId }, orderBy: { createdAt: "desc" }, select: { id: true, createdAt: true, updatedAt: true }, take: 100 });
}
async function load(batchId: string, id: string, actor: Actor) {
  await access(batchId, actor);
  const saved = await prisma.parcelManifestDraft.findFirst({ where: { id, batchId } });
  if (!saved) throw new ApiError(404, "DRAFT_NOT_FOUND", "Import draft not found");
  const doc = JSON.parse(saved.documentJson) as Document;
  // Older drafts may predate the glyph checks. Recheck pending text on
  // reopening, while preserving reviewed values and imported records.
  for (const row of doc.rows) {
    if (row.status === "IMPORTED") continue;
    for (const field of ["customerName", "address"] as const) {
      if (row.reviewedFields.includes(field) || !suspiciousText(row[field])) continue;
      row.evidence.fieldConfidence[field] = "review";
      (row.evidence.fieldReasons ??= {})[field] = `Possible damaged text glyph in ${field === "address" ? "address" : "customer name"}`;
    }
  }
  // Re-evaluate pending drafts with the current matcher. Never replace a
  // selected township or override an explicit user correction. Changes are
  // persisted with the next explicit draft action, using the revision guard.
  const unresolved = doc.rows.filter(row => row.status !== "IMPORTED" && !row.townshipId &&
    !row.corrections.some(correction => Object.hasOwn(correction.after, "townshipId")));
  if (unresolved.length) {
    const townships = await prisma.township.findMany({ select: { id: true, nameEn: true, nameMy: true } });
    for (const row of unresolved) {
      const match = matchManifestTownship(row.address, townships);
      if (match.kind === "MATCH") row.townshipId = match.townshipId;
    }
  }
  doc.rows.forEach(row => assess(row, doc));
  return { saved, doc };
}
export async function getManifestDraft(batchId: string, id: string, actor: Actor) {
  const { saved, doc } = await load(batchId, id, actor);
  return output(id, saved.revision, doc);
}
async function save(id: string, revision: number, doc: Document) {
  const result = await prisma.parcelManifestDraft.updateMany({ where: { id, revision }, data: { documentJson: JSON.stringify(doc), revision: { increment: 1 } } });
  if (!result.count) throw new ApiError(409, "DRAFT_CHANGED", "Draft changed; reload and retry");
  return output(id, revision + 1, doc);
}
export async function setManifestAmountKind(batchId: string, id: string, kind: unknown, actor: Actor) {
  if (kind !== "COD" && kind !== "OTHER") throw new ApiError(400, "INVALID_AMOUNT_KIND", "Choose COD or OTHER");
  const { saved, doc } = await load(batchId, id, actor);
  if (doc.rows.some(row => row.status === "IMPORTED") && doc.amountInterpretation !== kind)
    throw new ApiError(409, "DRAFT_IMPORTED", "Amount interpretation cannot change after importing rows");
  doc.amountInterpretation = kind;
  (doc.amountDecisions ??= []).push({ actorId: actor.id, at: new Date().toISOString(), kind });
  doc.rows.forEach(row => assess(row, doc));
  return save(id, saved.revision, doc);
}
export async function editManifestDraft(batchId: string, id: string, rowId: string, body: { values?: Record<string, unknown>; reviewedFields?: unknown }, actor: Actor) {
  const { saved, doc } = await load(batchId, id, actor);
  const row = doc.rows.find(r => r.id === rowId);
  if (!row) throw new ApiError(404, "DRAFT_ROW_NOT_FOUND", "Draft row not found");
  if (row.status === "IMPORTED") throw new ApiError(409, "DRAFT_IMPORTED", "Imported rows cannot be edited");
  const values = body.values ?? {};
  if (!values || typeof values !== "object" || Array.isArray(values)) throw new ApiError(400, "INVALID_DRAFT", "Invalid draft values");
  const allowed = ["orderId", "customerName", "customerPhone", "address", "codAmount", "townshipId"] as const;
  const before: Record<string, unknown> = {};
  const after: Record<string, unknown> = {};
  const originalAddress = row.address;
  for (const [key, value] of Object.entries(values)) {
    if (!(allowed as readonly string[]).includes(key)) throw new ApiError(400, "INVALID_DRAFT", "Unknown draft field");
    if (key === "codAmount" ? value !== null && !validAmount(value) : key === "townshipId" ? value !== null && (typeof value !== "string" || value.length > 255) : typeof value !== "string" || value.length > 2000)
      throw new ApiError(400, "INVALID_DRAFT", "Invalid draft value");
    const k = key as typeof allowed[number];
    if (key === "orderId" && typeof value === "string" && value.length > 255 || key === "customerPhone" && typeof value === "string" && value.length > 50) throw new ApiError(400, "INVALID_DRAFT", "Field exceeds maximum length");
    before[k] = row[k]; after[k] = value;
    Object.assign(row, { [k]: typeof value === "string" ? value.trim() : value });
    if (key === "codAmount") row.manualCod = validAmount(value);
  }
  if (row.address !== originalAddress && !("townshipId" in values)) {
    before.townshipId = row.townshipId;
    const townships = await prisma.township.findMany({ select: { id: true, nameEn: true, nameMy: true } });
    const match = matchManifestTownship(row.address, townships);
    row.townshipId = match.kind === "MATCH" ? match.townshipId : null;
    after.townshipId = row.townshipId;
  }
  if (row.townshipId && !await prisma.township.findUnique({ where: { id: row.townshipId }, select: { id: true } }))
    throw new ApiError(400, "INVALID_TOWNSHIP", "Township not found");
  const reviewed = body.reviewedFields ?? [];
  if (!Array.isArray(reviewed) || reviewed.some(f => !fields.includes(f))) throw new ApiError(400, "INVALID_DRAFT", "Invalid reviewed fields");
  row.reviewedFields = [...new Set([...row.reviewedFields, ...reviewed])];
  row.corrections.push({ actorId: actor.id, at: new Date().toISOString(), before, after: { ...after, reviewedFields: reviewed } });
  assess(row, doc);
  return save(id, saved.revision, doc);
}

export async function confirmManifestDraft(batchId: string, id: string, rowIds: unknown, actor: Actor) {
  const { saved, doc } = await load(batchId, id, actor);
  if (rowIds !== undefined && (!Array.isArray(rowIds) || rowIds.length > 500 || rowIds.some(r => typeof r !== "string")))
    throw new ApiError(400, "INVALID_DRAFT", "Invalid row selection");
  const requested = rowIds as string[] | undefined;
  if (requested?.some(r => !doc.rows.some(row => row.id === r))) throw new ApiError(404, "DRAFT_ROW_NOT_FOUND", "Draft row not found");
  const selected = doc.rows.filter(r => r.status === "READY" && (!requested || requested.includes(r.id)));
  if (requested?.some(r => doc.rows.some(row => row.id === r && row.status === "NEEDS_REVIEW")))
    throw new ApiError(409, "DRAFT_NEEDS_REVIEW", "Selected rows need review");
  if (!selected.length) return output(id, saved.revision, doc);
  const parcels = selected.map(row => {
    const reviewed = row.reviewedFields;
    return { orderId: row.orderId || null, customerName: row.customerName, customerPhone: row.customerPhone,
      address: row.address, codAmount: row.codAmount!, townshipId: row.townshipId!, manifestImported: true,
      manifestSource: { ...row.evidence, fingerprint: saved.fingerprint,
        amountInterpretation: row.manualCod ? "MANUAL" : "COD",
        reviewedFields: reviewed } };
  });
  await bulkCreateParcels(batchId, { parcels }, actor, {
    draftAcceptance: selected.map(row => ({ documentCod: doc.amountInterpretation === "COD" || row.manualCod === true, optionalPhone: !row.customerPhone })),
    before: async tx => {
      const lock = await tx.parcelManifestDraft.updateMany({ where: { id, revision: saved.revision }, data: { revision: { increment: 1 } } });
      if (!lock.count) throw new ApiError(409, "DRAFT_CHANGED", "Draft changed; reload and retry");
    },
    after: async (tx, created) => {
      selected.forEach((row, index) => { row.status = "IMPORTED"; row.parcelId = created[index]!.id; });
      await tx.parcelManifestDraft.update({ where: { id }, data: { documentJson: JSON.stringify(doc) } });
    },
  });
  return output(id, saved.revision + 1, doc);
}
