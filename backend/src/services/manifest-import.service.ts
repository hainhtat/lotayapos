import { createHash, randomUUID } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { prisma } from "../config/database.js";
import { ApiError } from "../utils/api-error.js";
import { MAX_MANIFEST_ROWS, myanmarDigitsToAscii } from "../utils/manifest-text-parser.js";
import { parseStructuredManifest } from "../utils/manifest-structured-parser.js";
import { extractPdfTextItems, itemsHaveReadableText } from "../utils/pdf-text.js";
import { manifestIdentityFromAudit, manifestSourceIdentity } from "../utils/manifest-source.js";

export { parseDeliveryManifestText } from "../utils/manifest-text-parser.js";

export const MAX_MANIFEST_BYTES = 10 * 1024 * 1024;
export const MAX_MANIFEST_PAGES = 50;
const ACTOR_WINDOW_MS = 60_000;
const ACTOR_MAX_ATTEMPTS = 5;
type Actor = { id: string; role: string };

let activeExtractions = 0;
const actorAttempts = new Map<string, number[]>();
const MAX_CONCURRENT_EXTRACTIONS = 2;

export function manifestDeclarations(items: Array<{ str: string }>) {
  const text = myanmarDigitsToAscii(items.map((item) => item.str).join(" ").slice(0, 8000));
  const count = /\b(\d{1,5})\s+orders?\b/i.exec(text);
  const codTotal = /\b(?:total\s+cod|cod\s+total)\s*:\s*([\d,]+)\s*MMK\b/i.exec(text);
  const total = codTotal ?? /\btotal\s*:\s*([\d,]+)\s*MMK\b/i.exec(text);
  return {
    declaredCount: count ? Number(count[1]) : null,
    declaredTotal: total ? Number(total[1]!.replace(/,/g, "")) : null,
    totalKind: codTotal ? "COD" as const : total ? "UNSPECIFIED" as const : null,
  };
}

function acquireExtraction(actorId: string) {
  const now = Date.now();
  const recent = (actorAttempts.get(actorId) ?? []).filter((value) => now - value < ACTOR_WINDOW_MS);
  if (recent.length >= ACTOR_MAX_ATTEMPTS) throw new ApiError(429, "PDF_RATE_LIMITED", "Too many PDF previews; retry shortly");
  if (activeExtractions >= MAX_CONCURRENT_EXTRACTIONS) throw new ApiError(503, "PDF_EXTRACTOR_BUSY", "PDF preview capacity is temporarily busy");
  recent.push(now);
  actorAttempts.set(actorId, recent);
  activeExtractions += 1;
  return () => {
    activeExtractions = Math.max(0, activeExtractions - 1);
  };
}

export async function previewManifestPdf(batchId: string, pdf: Buffer, actor: Actor) {
  if (!pdf.length || pdf.length > MAX_MANIFEST_BYTES) throw new ApiError(413, "PDF_TOO_LARGE", "PDF must be 10 MB or smaller");
  if (pdf.subarray(0, 5).toString("ascii") !== "%PDF-") throw new ApiError(400, "INVALID_PDF", "The uploaded file is not a valid PDF");
  const user = await prisma.user.findUnique({ where: { id: actor.id } });
  if (!user?.active || user.role !== actor.role || !["SUPERADMIN", "OPERATIONS_MANAGER", "DISPATCHER"].includes(user.role)) {
    throw new ApiError(403, "FORBIDDEN", "You may not import parcel manifests");
  }
  const batch = await prisma.batch.findUnique({ where: { id: batchId }, select: { hubId: true } });
  if (!batch) throw new ApiError(404, "BATCH_NOT_FOUND", "Batch not found");
  if (user.role !== "SUPERADMIN" && user.hubId !== batch.hubId) throw new ApiError(403, "FORBIDDEN", "Batch is outside your hub scope");

  const release = acquireExtraction(actor.id);
  let work: string | undefined;
  try {
    work = await mkdtemp(join(tmpdir(), "lotaya-manifest-"));
    await writeFile(join(work, `${randomUUID()}.pdf`), pdf, { flag: "wx", mode: 0o600 });
    let extracted;
    try {
      extracted = await extractPdfTextItems(pdf, MAX_MANIFEST_PAGES);
    } catch {
      throw new ApiError(422, "INVALID_PDF", "The PDF is corrupt, encrypted, or cannot be read");
    }
    if (extracted.pageLimitExceeded) throw new ApiError(400, "PDF_PAGE_LIMIT", `PDF may contain at most ${MAX_MANIFEST_PAGES} pages`);
    if (!itemsHaveReadableText(extracted.items)) {
      throw new ApiError(422, "OCR_REQUIRED", "This appears to be a scanned PDF. OCR is required; no customer data was transmitted or guessed.");
    }
    let parsed;
    try { parsed = parseStructuredManifest(extracted.items); }
    catch { throw new ApiError(422, "AMBIGUOUS_MANIFEST_ROWS", "The PDF row boundaries are ambiguous; use the editable import grid."); }
    if (!parsed.length) throw new ApiError(422, "MANIFEST_FORMAT_UNRECOGNIZED", "No manifest rows could be recognized. Review the PDF columns or use the editable paste grid.");
    const existing = await prisma.parcel.findMany({
      where: { batchId, status: { not: "VOIDED" } },
      select: { orderId: true, customerName: true, address: true, codAmount: true },
    });
    const identity = (row: { orderId?: string | null; customerName: string; address: string; codAmount: number | null }) =>
      JSON.stringify([row.orderId ?? "", row.customerName.trim(), row.address.trim(), row.codAmount]);
    const existingKeys = new Set(existing.map(identity));
    const fingerprint = createHash("sha256").update(pdf).digest("hex");
    const audits = await prisma.parcelFieldAudit.findMany({
      where: { parcel: { batchId, status: { not: "VOIDED" } } }, select: { afterJson: true },
    });
    const existingSources = new Set(audits.map((audit) => manifestIdentityFromAudit(audit.afterJson)).filter(Boolean));
    const rows = parsed.map((row) => ({
      ...row,
      // Only the confirmed issuer/layout maps No. to the existing parcel orderId.
      orderId: row.orderId,
      customerPhone: row.phone ?? "",
      townshipId: "",
      districtId: "",
      regionStateId: "",
      zoneId: "",
      confidence: 0.55,
      warnings: [...(!row.phone ? ["PHONE_MISSING"] : []), "TOWNSHIP_NOT_MATCHED",
        ...(existingKeys.has(identity(row)) || existingSources.has(manifestSourceIdentity({ fingerprint, reference: row.reference })) ? ["POSSIBLE_EXISTING_PARCEL"] : []),
        ...( /[\u1000-\u109f]/u.test(row.customerName + row.address) && /[A-Za-z#<=>;]/u.test(row.address) ? ["CHECK_MYANMAR_TEXT"] : [])],
    }));
    return {
      rows, pageCount: extracted.pageCount, truncated: parsed.length >= MAX_MANIFEST_ROWS,
      extraction: "LOCAL_TEXT" as const, saved: false,
      reconciliation: { ...manifestDeclarations(extracted.items), extractedCount: rows.length,
        validatedCount: rows.filter((row) => row.customerName.trim() && row.address.trim() && row.codAmount !== null).length,
        extractedTotal: rows.reduce((sum, row) => sum + (row.codAmount ?? 0), 0),
        missingAmountCount: rows.filter((row) => row.codAmount === null).length },
      fingerprint,
    };
  } finally {
    if (work) await rm(work, { recursive: true, force: true });
    release();
  }
}
