import { ApiError } from "./api-error.js";

export function manifestSourceIdentity(value: unknown) {
  if (!value || typeof value !== "object") return null;
  const source = value as Record<string, unknown>;
  return typeof source.fingerprint === "string" && typeof source.reference === "string"
    ? JSON.stringify([source.fingerprint, source.reference]) : null;
}

export function manifestIdentityFromAudit(afterJson: string) {
  try { return manifestSourceIdentity(JSON.parse(afterJson)?.manifestSource); }
  catch { return null; }
}

export function validatedManifestSource(value: unknown, draftAcceptance?: { documentCod: boolean; optionalPhone: boolean }) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new ApiError(400, "INVALID_MANIFEST_SOURCE", "Invalid manifest source evidence");
  const source = value as Record<string, unknown>;
  const fields = ["identity", "customerName", "phone", "address", "codAmount"] as const;
  const confidence = source.fieldConfidence as Record<string, unknown> | undefined;
  const reasons = source.fieldReasons as Record<string, unknown> | undefined;
  const reviewed = source.reviewedFields;
  if (typeof source.reference !== "string" || source.reference.length > 255 ||
      typeof source.sourceText !== "string" || source.sourceText.length > 20000 ||
      typeof source.rawText !== "string" || source.rawText.length > 20000 ||
      (source.originalAddress !== undefined && (typeof source.originalAddress !== "string" || source.originalAddress.length > 20000)) ||
      (source.sourcePage !== undefined && (!Number.isInteger(source.sourcePage) || Number(source.sourcePage) < 1 || Number(source.sourcePage) > 50)) ||
      (source.sourceRowIndex !== undefined && (!Number.isInteger(source.sourceRowIndex) || Number(source.sourceRowIndex) < 1 || Number(source.sourceRowIndex) > 500)) ||
      (source.sourceTrackingNumber !== undefined && (typeof source.sourceTrackingNumber !== "string" || source.sourceTrackingNumber.length > 255)) ||
      typeof source.fingerprint !== "string" || !/^[a-f0-9]{64}$/.test(source.fingerprint) ||
      !Array.isArray(source.sourcePages) || !source.sourcePages.length || source.sourcePages.length > 50 ||
      source.sourcePages.some((page) => !Number.isInteger(page) || page < 1 || page > 50) ||
      !["COD", "UNSPECIFIED"].includes(String(source.amountKind)) || !confidence ||
      (source.fieldReasons !== undefined && (!reasons || typeof reasons !== "object" || Array.isArray(reasons) ||
        Object.entries(reasons).some(([field, reason]) => !fields.includes(field as typeof fields[number]) || typeof reason !== "string" || reason.length > 500))) ||
      (source.amountAssociation !== undefined && !["high", "review", "missing"].includes(String(source.amountAssociation))) ||
      (source.amountKind === "UNSPECIFIED" && !["COD", "MANUAL"].includes(String(source.amountInterpretation))) ||
      !fields.every((field) => ["high", "review", "missing"].includes(String(confidence[field]))) ||
      !Array.isArray(reviewed) || reviewed.some((field) => !fields.includes(field)) ||
      fields.some((field) => confidence[field] !== "high" && !reviewed.includes(field) && !(draftAcceptance?.documentCod && field === "codAmount") && !(draftAcceptance?.optionalPhone && field === "phone" && confidence[field] === "missing"))) {
    throw new ApiError(400, "INVALID_MANIFEST_SOURCE", "Manifest source evidence requires complete field review");
  }
  return {
    reference: source.reference, sourcePages: source.sourcePages, sourceText: source.sourceText, rawText: source.rawText,
    ...(source.originalAddress === undefined ? {} : { originalAddress: source.originalAddress }),
    ...(source.sourcePage === undefined ? {} : { sourcePage: source.sourcePage }),
    ...(source.sourceRowIndex === undefined ? {} : { sourceRowIndex: source.sourceRowIndex }),
    ...(source.sourceTrackingNumber === undefined ? {} : { sourceTrackingNumber: source.sourceTrackingNumber }),
    fingerprint: source.fingerprint, amountKind: source.amountKind, amountInterpretation: source.amountInterpretation ?? "COD",
    ...(reasons ? { fieldReasons: reasons } : {}),
    ...(source.amountAssociation ? { amountAssociation: source.amountAssociation } : {}),
    ...(draftAcceptance ? { draftAcceptance } : {}),
    fieldConfidence: Object.fromEntries(fields.map((field) => [field, confidence[field]])), reviewedFields: reviewed,
  };
}
