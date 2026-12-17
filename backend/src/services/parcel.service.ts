import { prisma } from "../config/database.js";
import { isDateChangeReason } from "../domain/exception-reasons.js";
import { ApiError } from "../utils/api-error.js";
import { env } from "../config/env.js";
import { businessDateUtcBoundary, nextCalendarDate } from "../utils/business-date.js";
import { resolveCommissionRateBps } from "../utils/commission.js";
import { caseInsensitiveTextCondition } from "../utils/string-filters.js";
import { normalizeMyanmarPhone } from "../utils/phone.js";
import { Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { acquireBatchMutationLock } from "./operations.service.js";
import { assertCashbookOpen } from "./finance/cashbook-policy.js";
import { assertBalancedLines, buildPartialReturnAdjustmentLines, buildPartialReturnCollectionLines, calculateLinkedDeliveryAmounts, calculatePartialReturnAmounts, reverseJournalEntryInTx } from "./ledger.service.js";
import { accountRows, buildCutoverAdjustmentLines } from "./os-account.service.js";

export { resolveCommissionRateBps };

const transitions: Record<string, string[]> = { CREATED: ["PICKED_UP"], PICKED_UP: ["ASSIGNED"], ASSIGNED: ["OUT_FOR_DELIVERY"], OUT_FOR_DELIVERY: ["DELIVERED", "PARTIAL", "FAILED", "REJECTED"], PARTIAL: ["PENDING_RETURN"], FAILED: ["PENDING_RETURN"], REJECTED: ["PENDING_RETURN"], PENDING_RETURN: ["RETURNED"] };
export const ALL_STATUSES = ["CREATED", "PICKED_UP", "ASSIGNED", "OUT_FOR_DELIVERY", "DELIVERED", "PARTIAL", "FAILED", "REJECTED", "PENDING_RETURN", "RETURNED"] as const;
export const MONEY_BEARING_STATUSES = ["DELIVERED", "PARTIAL"] as const;
export const MONEY_POSTED_SOURCE_TYPES = ["RIDER_COMMISSION", "RIDER_RECEIVABLE_RECOGNITION", "OS_PAID_TO_OS_FEE_RECEIVABLE", "OS_PAID_TO_OS_COMMISSION_OFFSET", "PARTIAL_RETURN_COLLECTION", "OS_PARTIAL_RETURN_ADJUSTMENT", "DELIVERY_COLLECTION", "OS_PAID_TO_OS_CREDIT"] as const;
export const LINKED_MONEY_POSTED_SOURCE_TYPES = ["LINKED_RIDER_RECEIVABLE_RECOGNITION", "LINKED_RIDER_RECEIVABLE_COD", "LINKED_RIDER_RECEIVABLE_FEE", "LINKED_DELIVERY_COLLECTION", "LINKED_RIDER_COMMISSION", "LINKED_OS_SHORTFALL"] as const;
export function isAllowedTransition(fromStatus: string, toStatus: string) { return transitions[fromStatus]?.includes(toStatus) ?? false; }
export function canOverrideStatus(role: string) { return ["SUPERADMIN", "OPERATIONS_MANAGER", "DISPATCHER"].includes(role); }
export function requiresOverrideNote(fromStatus: string, toStatus: string) { return !isAllowedTransition(fromStatus, toStatus); }
export function requirePendingReturnReason(status: string, note?: string | null) {
  if (status === "PENDING_RETURN" && (!note?.trim() || note.trim().length < 3)) {
    throw new ApiError(400, "RETURN_REASON_REQUIRED", "A return reason of at least 3 characters is required");
  }
}
export function calculateCommissionAmount(deliveryFee: number, rateBps: number) { return Math.round(deliveryFee * rateBps / 10000); }
export function overrideLeavesMoneyBearingStatus(fromStatus: string, toStatus: string, isOverride: boolean) {
  return isOverride && (MONEY_BEARING_STATUSES as readonly string[]).includes(fromStatus) && fromStatus !== toStatus;
}
function hubToday() {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: env.hubTimezone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const get = (kind: string) => parts.find((part) => part.type === kind)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** True when a journal has no LEDGER_REVERSAL whose sourceId is the original entry id. */
export async function journalEntryIsUnreversed(tx: Prisma.TransactionClient, entryId: string) {
  const reversal = await tx.journalEntry.findUnique({
    where: { sourceType_sourceId: { sourceType: "LEDGER_REVERSAL", sourceId: entryId } },
    select: { id: true },
  });
  return !reversal;
}

/** Active (unreversed) money journals that block leaving DELIVERED/PARTIAL via ERP override. */
export async function findUnreversedMoneyPostedEntry(
  tx: Prisma.TransactionClient,
  input: { parcelId: string; linkGroupId?: string | null },
) {
  const groupScopedLinkedTypes = LINKED_MONEY_POSTED_SOURCE_TYPES.filter(
    (sourceType) => sourceType !== "LINKED_RIDER_RECEIVABLE_COD",
  );
  const candidates = await tx.journalEntry.findMany({
    where: {
      OR: [
        {
          sourceType: { in: [...MONEY_POSTED_SOURCE_TYPES] },
          OR: [{ sourceId: input.parcelId }, { sourceId: { startsWith: `${input.parcelId}:` } }],
        },
        {
          // Linked COD is keyed by parcel id (including versioned `:uuid` suffixes).
          sourceType: "LINKED_RIDER_RECEIVABLE_COD",
          OR: [{ sourceId: input.parcelId }, { sourceId: { startsWith: `${input.parcelId}:` } }],
        },
        ...(input.linkGroupId
          ? [
              {
                sourceType: { in: [...groupScopedLinkedTypes] },
                OR: [
                  { sourceId: input.linkGroupId },
                  { sourceId: { startsWith: `${input.linkGroupId}:` } },
                ],
              },
            ]
          : []),
      ],
    },
    select: { id: true },
  });
  for (const entry of candidates) {
    if (await journalEntryIsUnreversed(tx, entry.id)) return entry;
  }
  return null;
}

/** Allocate a free RIDER_COMMISSION sourceId so re-delivery after reversal can post again. */
export async function nextRiderCommissionSourceId(tx: Prisma.TransactionClient, parcelId: string) {
  return nextVersionedJournalSourceId(tx, "RIDER_COMMISSION", parcelId);
}

/** Allocate a free RIDER_RECEIVABLE_RECOGNITION sourceId after reversal. */
export async function nextRiderReceivableSourceId(tx: Prisma.TransactionClient, parcelId: string) {
  return nextVersionedJournalSourceId(tx, "RIDER_RECEIVABLE_RECOGNITION", parcelId);
}

/** Allocate a free journal sourceId: base id if unused; null if live; versioned after reversal. */
export async function nextVersionedJournalSourceId(
  tx: Prisma.TransactionClient,
  sourceType: string,
  baseId: string,
) {
  const candidates = await tx.journalEntry.findMany({
    where: {
      sourceType,
      OR: [{ sourceId: baseId }, { sourceId: { startsWith: `${baseId}:` } }],
    },
    select: { id: true, sourceId: true },
    orderBy: { createdAt: "desc" },
  });
  for (const entry of candidates) {
    if (await journalEntryIsUnreversed(tx, entry.id)) return null;
  }
  return candidates.some((entry) => entry.sourceId === baseId) ? `${baseId}:${randomUUID()}` : baseId;
}

async function findActiveReceivableRecognition(tx: Prisma.TransactionClient, parcelId: string) {
  const entries = await tx.journalEntry.findMany({
    where: {
      sourceType: "RIDER_RECEIVABLE_RECOGNITION",
      OR: [{ sourceId: parcelId }, { sourceId: { startsWith: `${parcelId}:` } }],
    },
    orderBy: { createdAt: "desc" },
    select: { id: true, sourceId: true },
  });
  for (const entry of entries) {
    if (!entry.sourceId || !(await journalEntryIsUnreversed(tx, entry.id))) continue;
    const recognition = await tx.riderReceivableRecognition.findUnique({
      where: { sourceType_sourceId: { sourceType: "RIDER_RECEIVABLE_RECOGNITION", sourceId: entry.sourceId } },
    });
    if (recognition) return { entry, recognition };
  }
  return null;
}

async function recordRiderReceivableCorrection(
  tx: Prisma.TransactionClient,
  input: {
    sourceId: string;
    riderId: string;
    hubId: string;
    businessDate: Date;
    codAmount: number;
    deliveryFee: number;
    commissionAmount: number;
    receivableAmount: number;
  },
) {
  return tx.riderReceivableRecognition.create({
    data: {
      sourceType: "RIDER_RECEIVABLE_CORRECTION",
      sourceId: input.sourceId,
      riderId: input.riderId,
      hubId: input.hubId,
      businessDate: input.businessDate,
      codAmount: -input.codAmount,
      deliveryFee: -input.deliveryFee,
      commissionAmount: -input.commissionAmount,
      receivableAmount: -input.receivableAmount,
    },
  });
}
export function buildRiderCommissionLines(commissionAmount: number) {
  if (!Number.isInteger(commissionAmount) || commissionAmount <= 0) throw new ApiError(400, "INVALID_COMMISSION", "Commission must be a positive integer");
  return [{ account: "RIDER_COMMISSION_EXPENSE", debit: commissionAmount, credit: 0 }, { account: "RIDER_COMMISSION_PAYABLE", debit: 0, credit: commissionAmount }];
}
export function buildRiderReceivableRecognitionLines(codAmount: number, deliveryFee: number, commissionAmount: number) {
  const receivableAmount = codAmount + deliveryFee - commissionAmount;
  if ([codAmount, deliveryFee, commissionAmount, receivableAmount].some((amount) => !Number.isInteger(amount) || amount < 0)) {
    throw new ApiError(400, "INVALID_RIDER_RECEIVABLE", "Rider receivable components must be non-negative integers");
  }
  const lines = [
    { account: "RIDER_RECEIVABLE", debit: receivableAmount, credit: 0 },
    ...(commissionAmount ? [{ account: "RIDER_COMMISSION_PAYABLE", debit: commissionAmount, credit: 0 }] : []),
    ...(codAmount ? [{ account: "CUSTOMER_COD_RECEIVABLE", debit: 0, credit: codAmount }] : []),
    ...(deliveryFee ? [{ account: "DELIVERY_FEE_REVENUE", debit: 0, credit: deliveryFee }] : []),
  ];
  assertBalancedLines(lines);
  return { receivableAmount, lines };
}

async function recognizeRiderReceivable(tx: Prisma.TransactionClient, input: { sourceType: string; sourceId: string; riderId: string; hubId: string; businessDate: Date; codAmount: number; deliveryFee: number; commissionAmount: number; description: string }) {
  const recognition = buildRiderReceivableRecognitionLines(input.codAmount, input.deliveryFee, input.commissionAmount);
  const existing = await tx.riderReceivableRecognition.findUnique({ where: { sourceType_sourceId: { sourceType: input.sourceType, sourceId: input.sourceId } } });
  if (existing) return existing;
  await assertCashbookOpen(tx, input.businessDate, input.hubId);
  await tx.journalEntry.create({ data: { sourceType: input.sourceType, sourceId: input.sourceId, hubId: input.hubId, businessDate: input.businessDate, description: input.description, lines: { create: recognition.lines } } });
  return tx.riderReceivableRecognition.create({ data: { sourceType: input.sourceType, sourceId: input.sourceId, riderId: input.riderId, hubId: input.hubId, businessDate: input.businessDate, codAmount: input.codAmount, deliveryFee: input.deliveryFee, commissionAmount: input.commissionAmount, receivableAmount: recognition.receivableAmount } });
}

async function offsetPaidToOsCommission(tx: Prisma.TransactionClient, input: { parcelId: string; trackingNumber: string; riderId: string; hubId: string; businessDate: Date; commissionAmount: number }) {
  if (input.commissionAmount <= 0) return;
  const sourceType = "OS_PAID_TO_OS_COMMISSION_OFFSET";
  const sourceId = await nextVersionedJournalSourceId(tx, sourceType, input.parcelId);
  if (!sourceId) return;
  await assertCashbookOpen(tx, input.businessDate, input.hubId);
  await tx.journalEntry.create({ data: {
    sourceType, sourceId, hubId: input.hubId, businessDate: input.businessDate,
    description: `Apply paid-to-OS rider commission for ${input.trackingNumber} to rider balance`,
    lines: { create: [
      { account: "RIDER_COMMISSION_PAYABLE", debit: input.commissionAmount, credit: 0 },
      { account: "RIDER_RECEIVABLE", debit: 0, credit: input.commissionAmount },
    ] },
  } });
  await tx.riderReceivableRecognition.create({ data: {
    sourceType, sourceId, riderId: input.riderId, hubId: input.hubId, businessDate: input.businessDate,
    codAmount: 0, deliveryFee: 0, commissionAmount: input.commissionAmount,
    receivableAmount: -input.commissionAmount,
  } });
}
export function validateConfiguredReason(reason: { code: string; outcome: string; noteRequired: boolean; active: boolean } | null, outcome: string, note?: string) {
  if (!reason || !reason.active || reason.outcome !== outcome) throw new ApiError(400, "INVALID_REASON_CODE", "Reason code is not active for this outcome");
  if (reason.noteRequired && !note?.trim()) throw new ApiError(400, "REASON_NOTE_REQUIRED", "A note is required for this reason code");
  return reason.code;
}
type Actor = { id: string; role: string };
type ActorScope = { id: string; role: string; hubId: string | null; riderId: string | null };
type ParcelResource = { batchHubId: string | null; riderUserId: string | null };
export type ParcelListFilters = {
  sortBy?: "orderId" | "trackingNumber" | "pickupDate" | "shopName" | "customerName" | "township" | "deliveryFee" | "codAmount" | "riderName" | "status";
  sortDirection?: "asc" | "desc";
  queue?: "to-assign" | "with-riders" | "rescheduled" | "return-to-os" | "overdue";
  excludeVoided?: boolean;
  excludeCompleted?: boolean;
  batchId?: string;
  riderId?: string;
  assignmentStatus?: "ASSIGNED" | "UNASSIGNED";
  zone?: string;
  township?: string;
  townshipId?: string;
  townshipIds?: string[];
  districtId?: string;
  regionStateId?: string;
  dateFrom?: string;
  dateTo?: string;
  trackingNumber?: string;
  orderId?: string;
  customerName?: string;
  search?: string;
  shopId?: string;
  status?: string;
  reasonCode?: string;
  page?: number;
  pageSize?: number;
};

const parcelReadRoles = ["SUPERADMIN", "OPERATIONS_MANAGER", "FINANCE", "DISPATCHER", "RIDER", "AUDITOR"];
const parcelStatusRoles = ["SUPERADMIN", "OPERATIONS_MANAGER", "DISPATCHER", "RIDER"];

const searchTextFields = ["trackingNumber", "orderId", "customerName", "township", "address"] as const;
const burmeseDigitMap: Record<string, string> = { "၀": "0", "၁": "1", "၂": "2", "၃": "3", "၄": "4", "၅": "5", "၆": "6", "၇": "7", "၈": "8", "၉": "9" };
const asciiDigits = (value: string) => value.replace(/[၀-၉]/g, (digit) => burmeseDigitMap[digit] ?? digit);
const normalizedSearchText = (value: string) => value.trim().replace(/\s+/g, " ").toLocaleLowerCase();

function parcelSearchPhoneVariants(value: string) {
  const ascii = asciiDigits(value.trim());
  if (!/^[+\d\s().-]+$/.test(ascii)) return { variants: [] as string[], pairs: [] as string[] };
  const digits = ascii.replace(/\D/g, "");
  if (digits.length < 4) return { variants: [] as string[], pairs: [] as string[] };
  const localDigits = digits.startsWith("95") ? `0${digits.slice(2)}` : digits;
  const canonical = normalizeMyanmarPhone(ascii.replace(/[().]/g, ""))
    ?? normalizeMyanmarPhone(localDigits);
  const variants = [ascii, digits, localDigits, canonical ?? "", canonical?.replace(/^\+95/, "0") ?? ""];
  // Matching pairs also handles existing phone values stored with different
  // spacing, for example 09123456789 vs 09 123 456 789.
  const pairs = localDigits.match(/.{1,2}/g) ?? [];
  return { variants: [...new Set(variants.map((item) => item.trim()).filter(Boolean))], pairs };
}

function searchTextCondition(field: (typeof searchTextFields)[number], value: string): Prisma.ParcelWhereInput {
  const tokens = [...new Set(value.trim().replace(/\s+/g, " ").split(" ").filter(Boolean))];
  const conditions = tokens.map((token) => caseInsensitiveTextCondition(field, token));
  return conditions.length === 1 ? conditions[0]! : { AND: conditions };
}

export function buildUnifiedParcelSearchWhere(value: string): Prisma.ParcelWhereInput | null {
  const search = value.trim().replace(/\s+/g, " ");
  if (!search) return null;
  const conditions: Prisma.ParcelWhereInput[] = searchTextFields.map((field) => searchTextCondition(field, search));
  const phone = parcelSearchPhoneVariants(search);
  if (phone) {
    conditions.push(...phone.variants.map((variant) => ({ customerPhone: { contains: variant } })));
    if (phone.pairs.length > 1) conditions.push({ AND: phone.pairs.map((part) => ({ customerPhone: { contains: part } })) });
  }
  return { OR: conditions };
}

type ParcelSearchRankField = (typeof searchTextFields)[number] | "customerPhone";
type ParcelSearchRank = { field: ParcelSearchRankField; condition: Prisma.ParcelWhereInput };

const nullableSearchRankFields = new Set<ParcelSearchRankField>(["orderId", "township", "customerPhone"]);

function excludeSearchRank(rank: ParcelSearchRank): Prisma.ParcelWhereInput {
  const notMatch = { NOT: rank.condition } as Prisma.ParcelWhereInput;
  return nullableSearchRankFields.has(rank.field)
    ? { OR: [{ [rank.field]: null }, notMatch] } as Prisma.ParcelWhereInput
    : notMatch;
}

function buildSearchRankConditions(query: string): ParcelSearchRank[] {
  const normalized = query.trim().replace(/\s+/g, " ");
  const phone = parcelSearchPhoneVariants(normalized);
  const phoneConditions: Prisma.ParcelWhereInput[] = phone.variants.map((variant) => ({ customerPhone: { contains: variant } }));
  if (phone && phone.pairs.length > 1) phoneConditions.push({ AND: phone.pairs.map((part) => ({ customerPhone: { contains: part } })) });
  const textFields = ["trackingNumber", "orderId", "customerName", "township", "address"] as const;
  const contains = (field: (typeof textFields)[number], value: string) => caseInsensitiveTextCondition(field, value);
  const exactPhone = phone?.variants.map(canonicalPhone).find(Boolean);
  const exactText = (field: "trackingNumber" | "orderId" | "customerName", value: string): Prisma.ParcelWhereInput => {
    const variants = [...new Set([value, value.toLowerCase(), value.toUpperCase(), value.charAt(0).toUpperCase() + value.slice(1).toLowerCase()])];
    return { OR: variants.map((variant) => ({ [field]: { equals: variant } })) };
  };
  return [
    { field: "trackingNumber", condition: exactText("trackingNumber", normalized) },
    { field: "orderId", condition: exactText("orderId", normalized) },
    ...(exactPhone ? [{ field: "customerPhone" as const, condition: { OR: [
      { customerPhone: { equals: exactPhone } },
      { customerPhone: { equals: exactPhone.replace(/^\+95/, "0") } },
    ] } }] : []),
    { field: "customerName", condition: exactText("customerName", normalized) },
    { field: "trackingNumber", condition: contains("trackingNumber", normalized) },
    { field: "orderId", condition: contains("orderId", normalized) },
    ...phoneConditions.map((condition) => ({ field: "customerPhone" as const, condition })),
    { field: "customerName", condition: contains("customerName", normalized) },
    { field: "township", condition: contains("township", normalized) },
    { field: "address", condition: contains("address", normalized) },
    // Keep the ranked query union equivalent to buildUnifiedParcelSearchWhere.
    // Multiword searches may match every token in a field without containing
    // the complete phrase; these matches must still be paged and counted.
    ...searchTextFields.map((field) => ({ field, condition: searchTextCondition(field, normalized) })),
  ];
}

function canonicalPhone(value: string | null | undefined) {
  if (!value) return "";
  const ascii = asciiDigits(value.trim());
  return normalizeMyanmarPhone(ascii) ?? normalizeMyanmarPhone(ascii.replace(/[().]/g, "")) ?? "";
}

export function buildParcelScope(scope: Pick<ActorScope, "role" | "hubId" | "riderId">, assignedToMe = false): Prisma.ParcelWhereInput | undefined {
  if (assignedToMe && scope.role !== "RIDER") throw new ApiError(403, "FORBIDDEN", "Only riders may request assigned parcels");
  if (scope.role === "RIDER" || assignedToMe) {
    if (!scope.riderId) throw new ApiError(403, "FORBIDDEN", "Rider profile required");
    // Assignment is a plan. A rider's route begins only after office handover.
    return { riderId: scope.riderId, status: { notIn: ["CREATED", "PICKED_UP", "ASSIGNED", "VOIDED"] } };
  }
  if (scope.role === "SUPERADMIN") return undefined;
  if (!scope.hubId) throw new ApiError(403, "FORBIDDEN", "A hub scope is required for this action");
  return { batch: { hubId: scope.hubId } };
}

export function assertParcelAccess(scope: Pick<ActorScope, "id" | "role" | "hubId" | "riderId">, parcel: ParcelResource) {
  if (!parcelStatusRoles.includes(scope.role)) throw new ApiError(403, "FORBIDDEN", "You may not update parcel status");
  if (scope.role === "SUPERADMIN") return;
  if (!scope.hubId || parcel.batchHubId !== scope.hubId) throw new ApiError(403, "FORBIDDEN", "Parcel is outside your hub scope");
  if (scope.role === "RIDER" && (!scope.riderId || parcel.riderUserId !== scope.id)) throw new ApiError(403, "FORBIDDEN", "You may only update assigned parcels");
}

async function actorScope(actor: Actor): Promise<ActorScope> {
  const user = await prisma.user.findUnique({ where: { id: actor.id }, select: { role: true, active: true, hubId: true, rider: { select: { id: true, hubId: true } } } });
  if (!user || !user.active) throw new ApiError(403, "FORBIDDEN", "Active user scope required");
  const role = user.role;
  const hubId = user.hubId ?? user.rider?.hubId ?? null;
  if (role === "RIDER" && !user.rider) throw new ApiError(403, "FORBIDDEN", "Rider profile required");
  return { id: actor.id, role, hubId, riderId: user.rider?.id ?? null };
}

function parseDateBoundary(value: string | undefined, field: string, endOfDay = false) {
  if (!value) return undefined;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new ApiError(400, "INVALID_DATE", `${field} must be a valid date`);
  if (endOfDay && /^\d{4}-\d{2}-\d{2}$/.test(value)) date.setUTCDate(date.getUTCDate() + 1);
  return date;
}

async function serializableTransaction<T>(work: (tx: Prisma.TransactionClient) => Promise<T>) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await prisma.$transaction(work, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if ((error as { code?: string }).code !== "P2034") throw error;
      if (attempt === 2) throw new ApiError(409, "TRANSACTION_CONFLICT", "Concurrent parcel update; retry the request");
    }
  }
  throw new ApiError(409, "TRANSACTION_CONFLICT", "Concurrent parcel update; retry the request");
}

export function buildParcelListWhere(scope: ActorScope, assignedToMe = false, filters: ParcelListFilters = {}): Prisma.ParcelWhereInput {
  const base = buildParcelScope(scope, assignedToMe);
  if (filters.riderId && scope.role === "RIDER" && filters.riderId !== scope.riderId) {
    throw new ApiError(403, "FORBIDDEN", "Riders may only filter their own assignments");
  }
  if (filters.assignmentStatus === "UNASSIGNED" && (assignedToMe || scope.role === "RIDER")) {
    throw new ApiError(400, "INVALID_ASSIGNMENT_FILTER", "A rider cannot request unassigned parcels");
  }
  const dateFrom = parseDateBoundary(filters.dateFrom, "dateFrom");
  const dateTo = parseDateBoundary(filters.dateTo, "dateTo", true);
  if (dateFrom && dateTo && dateFrom >= dateTo) throw new ApiError(400, "INVALID_DATE_RANGE", "dateFrom must be before dateTo");
  const conditions: Prisma.ParcelWhereInput[] = [];
  if (base) conditions.push(base);
  if (filters.excludeVoided) conditions.push({ status: { not: "VOIDED" } });
  if (filters.excludeCompleted) conditions.push({ status: { notIn: ["DELIVERED", "RETURNED"] } });
  if (filters.queue) {
    const rescheduleCodes = ["DATE_CHANGE", "DELIVERY_DATE_CHANGE", "RESCHEDULE"];
    const notRescheduled = { OR: [{ reasonCode: null }, { reasonCode: { notIn: rescheduleCodes } }] };
    if (filters.queue === "to-assign") conditions.push({ status: { in: ["CREATED", "PICKED_UP", "FAILED", "PARTIAL"] }, ...notRescheduled });
    if (filters.queue === "with-riders") conditions.push({ status: "OUT_FOR_DELIVERY" });
    if (filters.queue === "rescheduled") conditions.push({ status: { notIn: ["DELIVERED", "RETURNED", "PENDING_RETURN", "VOIDED"] }, reasonCode: { in: rescheduleCodes } });
    if (filters.queue === "return-to-os") conditions.push({ status: { in: ["PENDING_RETURN", "REJECTED"] } });
    if (filters.queue === "overdue") conditions.push({ status: { notIn: ["DELIVERED", "RETURNED", "VOIDED"] }, createdAt: { lte: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000) } });
  }
  if (filters.batchId) conditions.push({ batchId: filters.batchId });
  if (filters.riderId) conditions.push({ riderId: filters.riderId });
  if (filters.assignmentStatus === "ASSIGNED") conditions.push({ riderId: { not: null } });
  if (filters.assignmentStatus === "UNASSIGNED") conditions.push({ riderId: null });
  if (filters.zone) conditions.push({ zone: filters.zone });
  if (filters.township) conditions.push(caseInsensitiveTextCondition("township", filters.township));
  if (filters.townshipId) conditions.push({ townshipId: filters.townshipId });
  if (filters.townshipIds?.length) conditions.push({ townshipId: { in: filters.townshipIds } });
  if (filters.districtId) conditions.push({ townshipRelation: { districtId: filters.districtId } });
  if (filters.regionStateId) conditions.push({ townshipRelation: { district: { regionStateId: filters.regionStateId } } });
  if (filters.trackingNumber) conditions.push(caseInsensitiveTextCondition("trackingNumber", filters.trackingNumber));
  if (filters.orderId) conditions.push(caseInsensitiveTextCondition("orderId", filters.orderId));
  if (filters.customerName) conditions.push(caseInsensitiveTextCondition("customerName", filters.customerName));
  if (filters.search?.trim()) conditions.push(buildUnifiedParcelSearchWhere(filters.search)!);
  if (filters.shopId) conditions.push({ batch: { shopId: filters.shopId } });
  if (filters.status) conditions.push({ status: filters.status });
  if (filters.reasonCode) conditions.push({ reasonCode: filters.reasonCode });
  if (dateFrom || dateTo) conditions.push({ batch: { pickupDate: { ...(dateFrom ? { gte: dateFrom } : {}), ...(dateTo ? { lt: dateTo } : {}) } } });
  return conditions.length === 1 ? conditions[0] : { AND: conditions };
}

export async function listParcels(actor: Actor, assignedToMe = false, filters: ParcelListFilters = {}) {
  const scope = await actorScope(actor);
  if (!parcelReadRoles.includes(scope.role)) throw new ApiError(403, "FORBIDDEN", "You may not view parcels");
  const where = buildParcelListWhere(scope, assignedToMe, filters);
  const page = filters.page ?? 1;
  const pageSize = filters.pageSize ?? 50;
  const direction = filters.sortDirection ?? "asc";
  const include = { batch: { include: { shop: true } }, townshipRelation: { include: { district: { include: { regionState: true } } } }, zoneRelation: true, rider: { include: { user: { select: { id: true, email: true, name: true, role: true, locale: true } } } }, linkGroup: { select: { id: true, address: true, baseDeliveryFee: true, totalDeliveryFee: true, _count: { select: { parcels: true } } } } } satisfies Prisma.ParcelInclude;
  if (filters.sortBy === "orderId" && !filters.search?.trim()) {
    // Order IDs can contain digits and text. Prisma's text sort puts "162" before "2".
    // Sort the filtered IDs before slicing so pagination follows the visible order.
    const keys = await prisma.parcel.findMany({ where, select: { id: true, orderId: true } });
    const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
    keys.sort((a, b) => {
      const left = a.orderId?.trim() ?? "";
      const right = b.orderId?.trim() ?? "";
      if (!left || !right) return left ? -1 : right ? 1 : a.id.localeCompare(b.id);
      const comparison = collator.compare(left, right);
      return comparison ? (direction === "desc" ? -comparison : comparison) : a.id.localeCompare(b.id);
    });
    const pageIds = keys.slice((page - 1) * pageSize, page * pageSize).map((key) => key.id);
    const pageItems = pageIds.length ? await prisma.parcel.findMany({ where: { id: { in: pageIds } }, include }) : [];
    const byId = new Map(pageItems.map((item) => [item.id, item]));
    return { items: pageIds.map((id) => byId.get(id)!).filter(Boolean), total: keys.length, page, pageSize };
  }
  const sortOrders: Record<NonNullable<ParcelListFilters["sortBy"]>, Prisma.ParcelOrderByWithRelationInput> = {
    orderId: { orderId: direction },
    trackingNumber: { trackingSequence: { sort: direction, nulls: "last" } },
    pickupDate: { batch: { pickupDate: direction } },
    shopName: { batch: { shop: { name: direction } } },
    customerName: { customerName: direction },
    township: { township: direction },
    deliveryFee: { deliveryFee: direction },
    codAmount: { codAmount: direction },
    riderName: { rider: { user: { name: direction } } },
    status: { status: direction },
  };
  const orderBy: Prisma.ParcelOrderByWithRelationInput[] = filters.sortBy
    ? [sortOrders[filters.sortBy], ...(filters.sortBy === "trackingNumber" ? [{ trackingNumber: direction } satisfies Prisma.ParcelOrderByWithRelationInput] : []), { id: "asc" }]
    : [{ updatedAt: "desc" }, { id: "asc" }];
  if (filters.search?.trim()) {
    const rankConditions = buildSearchRankConditions(filters.search);
    const exclusiveConditions = rankConditions.map((rank, index) => ({
      AND: [where, rank.condition, ...rankConditions.slice(0, index).map(excludeSearchRank)],
    }) as Prisma.ParcelWhereInput);
    const counts = await Promise.all(exclusiveConditions.map((condition) => prisma.parcel.count({ where: condition })));
    const total = await prisma.parcel.count({ where });
    let offset = (page - 1) * pageSize;
    let remaining = pageSize;
    const pageIds: string[] = [];
    // Query relevance tiers separately so pagination remains server-side and
    // broad searches never materialize every matching parcel in application memory.
    for (let index = 0; index < rankConditions.length && remaining > 0; index += 1) {
      const preceding = counts.slice(0, index).reduce((sum, count) => sum + count, 0);
      const duplicateCount = counts[index] ?? 0;
      const skipped = Math.max(0, offset - preceding);
      if (skipped >= duplicateCount) continue;
      const take = Math.min(remaining, duplicateCount - skipped);
      const rows = await prisma.parcel.findMany({ where: exclusiveConditions[index], select: { id: true }, orderBy, skip: skipped, take });
      pageIds.push(...rows.map((row) => row.id));
      remaining -= rows.length;
    }
    const uniquePageIds = [...new Set(pageIds)].slice(0, pageSize);
    const pageItems = uniquePageIds.length ? await prisma.parcel.findMany({ where: { id: { in: uniquePageIds } }, include }) : [];
    const byId = new Map(pageItems.map((item) => [item.id, item]));
    return { items: uniquePageIds.map((id) => byId.get(id)!).filter(Boolean), total, page, pageSize };
  }
  const [items, total] = await Promise.all([
    prisma.parcel.findMany({ where, orderBy, include, skip: (page - 1) * pageSize, take: pageSize }),
    prisma.parcel.count({ where }),
  ]);
  return { items, total, page, pageSize };
}

export async function getParcelHistory(id: string, actor: Actor) {
  const scope = await actorScope(actor);
  if (!parcelReadRoles.includes(scope.role)) throw new ApiError(403, "FORBIDDEN", "You may not view parcel history");
  const accessScope = buildParcelScope(scope);
  const parcel = await prisma.parcel.findFirst({ where: { id, ...(accessScope ?? {}) }, select: { id: true } });
  if (!parcel) throw new ApiError(404, "PARCEL_NOT_FOUND", "Parcel not found");
  return prisma.statusHistory.findMany({ where: { parcelId: parcel.id }, orderBy: { createdAt: "asc" } });
}

export async function rescheduleParcels(input: { parcelIds: string[]; plannedDeliveryDate: string; reason: string }, actor: Actor) {
  const scope = await actorScope(actor);
  if (!["SUPERADMIN", "OPERATIONS_MANAGER", "DISPATCHER"].includes(scope.role)) throw new ApiError(403, "FORBIDDEN", "You may not reschedule parcels");
  const ids = [...new Set(input.parcelIds)].sort();
  if (!ids.length || ids.length > 50 || ids.length !== input.parcelIds.length) throw new ApiError(400, "INVALID_PARCEL_SELECTION", "Select between 1 and 50 distinct parcels");
  const date = new Date(`${input.plannedDeliveryDate}T00:00:00.000Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== input.plannedDeliveryDate || input.reason.trim().length < 3) throw new ApiError(400, "INVALID_RESCHEDULE", "A valid delivery date and reason are required");
  return serializableTransaction(async tx => {
    const parcels = await tx.parcel.findMany({ where: { id: { in: ids }, ...(buildParcelScope(scope) ?? {}) } });
    if (parcels.length !== ids.length) throw new ApiError(404, "PARCEL_NOT_FOUND", "Some parcels are unavailable in your hub");
    for (const parcel of parcels) {
      if (["DELIVERED", "RETURNED", "PENDING_RETURN", "PARTIAL", "VOIDED"].includes(parcel.status) || parcel.linkGroupId) throw new ApiError(409, "PARCEL_NOT_RESCHEDULABLE", "Resolve financial outcomes, OS returns, or unlink the group before rescheduling");
      if (parcel.status === "PICKED_UP" && parcel.reasonCode === "RESCHEDULE" && parcel.plannedDeliveryDate?.getTime() === date.getTime()) continue;
      const updated = await tx.parcel.updateMany({ where: { id: parcel.id, updatedAt: parcel.updatedAt, status: parcel.status }, data: { status: "PICKED_UP", riderId: null, reasonCode: "RESCHEDULE", plannedDeliveryDate: date } });
      if (updated.count !== 1) throw new ApiError(409, "STATUS_CONFLICT", "Parcel changed; refresh and retry");
      await tx.deliveryWay.updateMany({ where: { parcelId: parcel.id, completedAt: null }, data: { completedAt: new Date(), outcome: "RESCHEDULED" } });
      await tx.packageAssignment.updateMany({ where: { parcelId: parcel.id, endedAt: null }, data: { endedAt: new Date(), endedById: actor.id, reason: input.reason.trim() } });
      await tx.statusHistory.create({ data: { parcelId: parcel.id, actorId: actor.id, fromStatus: parcel.status, toStatus: "PICKED_UP", reasonCode: "RESCHEDULE", note: `${input.plannedDeliveryDate}: ${input.reason.trim()}` } });
    }
    return { updatedCount: ids.length, parcels: await tx.parcel.findMany({ where: { id: { in: ids } } }) };
  });
}

export async function getParcelFieldHistory(id: string, actor: Actor) {
  const scope = await actorScope(actor);
  if (!parcelReadRoles.includes(scope.role)) throw new ApiError(403, "FORBIDDEN", "You may not view parcel history");
  const accessScope = buildParcelScope(scope);
  const parcel = await prisma.parcel.findFirst({ where: { id, ...(accessScope ?? {}) }, select: { id: true } });
  if (!parcel) throw new ApiError(404, "PARCEL_NOT_FOUND", "Parcel not found");
  const rows = await prisma.parcelFieldAudit.findMany({
    where: { parcelId: parcel.id },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    include: { actor: { select: { id: true, name: true, role: true } } },
  });
  return rows.map(({ beforeJson, afterJson, ...row }) => ({
    ...row,
    before: JSON.parse(beforeJson) as Record<string, unknown>,
    after: JSON.parse(afterJson) as Record<string, unknown>,
  }));
}

const correctDeliveredRiderRoles = ["SUPERADMIN", "OPERATIONS_MANAGER", "DISPATCHER"];

export async function correctDeliveredRider(id: string, input: { riderId: string; reason: string }, actor: Actor) {
  const scope = await actorScope(actor);
  if (!correctDeliveredRiderRoles.includes(scope.role)) throw new ApiError(403, "FORBIDDEN", "You may not correct delivered rider assignments");
  const accessScope = buildParcelScope(scope);
  const parcel = await prisma.parcel.findFirst({
    where: { id, ...(accessScope ?? {}) },
    include: {
      batch: { select: { hubId: true } },
      rider: { select: { id: true, user: { select: { name: true } } } },
    },
  });
  if (!parcel) throw new ApiError(404, "PARCEL_NOT_FOUND", "Parcel not found");
  if (parcel.status !== "DELIVERED") throw new ApiError(409, "PARCEL_NOT_DELIVERED", "Correct rider is only available for delivered parcels");
  if (!parcel.riderId) throw new ApiError(409, "PARCEL_UNASSIGNED", "Parcel has no rider to correct");
  if (parcel.linkGroupId) throw new ApiError(409, "PARCEL_LINKED", "Unlink the parcel before correcting its rider");
  if (parcel.riderId === input.riderId) throw new ApiError(409, "SAME_RIDER", "Choose a different rider");
  if (!parcel.batch.hubId) throw new ApiError(409, "PARCEL_HUB_REQUIRED", "Parcel batch must belong to a hub");
  const hubId = parcel.batch.hubId;
  const newRider = await prisma.rider.findUnique({
    where: { id: input.riderId },
    select: { id: true, hubId: true, payModel: true, commissionRateBps: true, user: { select: { name: true, active: true, role: true } } },
  });
  if (!newRider || !newRider.user.active || newRider.user.role !== "RIDER") throw new ApiError(404, "RIDER_NOT_FOUND", "Active rider not found");
  if (newRider.hubId !== hubId) throw new ApiError(409, "HUB_MISMATCH", "Parcel and rider must belong to the same hub");

  return serializableTransaction(async (tx) => {
    const collections = await tx.journalEntry.findMany({
      where: {
        sourceType: "DELIVERY_COLLECTION",
        OR: [{ sourceId: id }, { sourceId: { startsWith: `${id}:` } }],
      },
      select: { id: true },
    });
    for (const entry of collections) {
      if (await journalEntryIsUnreversed(tx, entry.id)) {
        throw new ApiError(409, "MONEY_POSTED", "Finance collection is already posted; reverse it before correcting the rider");
      }
    }

    const activeReceivable = await findActiveReceivableRecognition(tx, id);
    if (!activeReceivable) throw new ApiError(409, "RECOGNITION_NOT_FOUND", "Rider receivable must be posted and unreversed before correction");
    const { entry: receivableEntry, recognition } = activeReceivable;

    const businessDate = recognition.businessDate;
    const oldRiderId = parcel.riderId!;
    const riderSettled = await tx.settlement.findFirst({
      where: {
        riderId: { in: [oldRiderId, input.riderId] },
        businessDate,
      },
      select: { id: true, riderId: true },
    });
    if (riderSettled) {
      throw new ApiError(409, "MONEY_POSTED", "A rider settlement already exists for this delivery date; reverse it before correcting the rider");
    }

    const reason = `Correct rider: ${input.reason.trim()}`;
    const oldRiderName = parcel.rider?.user.name ?? oldRiderId;
    const receivableSourceId = receivableEntry.sourceId!;

    await reverseJournalEntryInTx(tx, { sourceType: "RIDER_RECEIVABLE_RECOGNITION", sourceId: receivableSourceId, businessDate, reason });
    await recordRiderReceivableCorrection(tx, {
      sourceId: `${id}:reverse:${randomUUID()}`,
      riderId: recognition.riderId,
      hubId: recognition.hubId,
      businessDate,
      codAmount: recognition.codAmount,
      deliveryFee: recognition.deliveryFee,
      commissionAmount: recognition.commissionAmount,
      receivableAmount: recognition.receivableAmount,
    });

    const commissionEntries = await tx.journalEntry.findMany({
      where: { sourceType: "RIDER_COMMISSION", OR: [{ sourceId: id }, { sourceId: { startsWith: `${id}:` } }] },
    });
    for (const entry of commissionEntries) {
      if (entry.sourceId && await journalEntryIsUnreversed(tx, entry.id)) {
        await reverseJournalEntryInTx(tx, { sourceType: "RIDER_COMMISSION", sourceId: entry.sourceId, businessDate, reason });
      }
    }

    const changed = await tx.parcel.updateMany({ where: { id, riderId: oldRiderId, status: "DELIVERED" }, data: { riderId: newRider.id } });
    if (changed.count !== 1) throw new ApiError(409, "ASSIGNMENT_CONFLICT", "Parcel assignment changed; refresh and retry");

    await tx.packageAssignment.updateMany({ where: { parcelId: id, endedAt: null }, data: { endedAt: new Date(), endedById: actor.id, reason } });
    await tx.packageAssignment.create({ data: { parcelId: id, riderId: newRider.id, assignedById: actor.id } });

    const commissionRateBps = resolveCommissionRateBps({ payModel: newRider.payModel, commissionRateBps: newRider.commissionRateBps });
    const commissionAmount = calculateCommissionAmount(parcel.deliveryFee ?? 0, commissionRateBps);

    const deliveredWay = await tx.deliveryWay.findFirst({
      where: { parcelId: id, outcome: "DELIVERED" },
      orderBy: [{ completedAt: "desc" }, { startedAt: "desc" }],
      select: { id: true },
    });
    if (deliveredWay) {
      await tx.deliveryWay.update({
        where: { id: deliveredWay.id },
        data: { riderId: newRider.id, commissionRate: commissionRateBps, commissionAmount },
      });
    }

    if (commissionAmount > 0) {
      await assertCashbookOpen(tx, businessDate, hubId);
      const commissionSourceId = await nextRiderCommissionSourceId(tx, id);
      if (commissionSourceId) {
        await tx.journalEntry.create({
          data: {
            sourceType: "RIDER_COMMISSION",
            sourceId: commissionSourceId,
            hubId,
            businessDate,
            description: `Rider commission for ${parcel.trackingNumber} (corrected rider)`,
            lines: { create: buildRiderCommissionLines(commissionAmount) },
          },
        });
      }
    }

    const receivableRepostSourceId = await nextRiderReceivableSourceId(tx, id);
    if (!receivableRepostSourceId) throw new ApiError(409, "RECOGNITION_CONFLICT", "An active rider receivable already exists for this parcel");
    await recognizeRiderReceivable(tx, {
      sourceType: "RIDER_RECEIVABLE_RECOGNITION",
      sourceId: receivableRepostSourceId,
      riderId: newRider.id,
      hubId,
      businessDate,
      codAmount: parcel.codAmount,
      deliveryFee: parcel.deliveryFee ?? 0,
      commissionAmount,
      description: `Rider receivable for ${parcel.trackingNumber} (corrected rider)`,
    });

    await tx.statusHistory.create({
      data: {
        parcelId: id,
        fromStatus: "DELIVERED",
        toStatus: "DELIVERED",
        actorId: actor.id,
        note: `${reason} | ${oldRiderName} -> ${newRider.user.name}`,
      },
    });

    return tx.parcel.findUniqueOrThrow({
      where: { id },
      include: { rider: { include: { user: { select: { name: true } } } } },
    });
  });
}

export async function getParcelDetail(id: string, actor: Actor) {
  const scope = await actorScope(actor);
  if (!parcelReadRoles.includes(scope.role)) throw new ApiError(403, "FORBIDDEN", "You may not view parcels");
  const accessScope = buildParcelScope(scope);
  const parcel = await prisma.parcel.findFirst({
    where: { id, ...(accessScope ?? {}) },
    include: {
      batch: { include: { shop: true } },
      rider: { include: { user: { select: { id: true, name: true } } } },
      linkGroup: { include: { parcels: { select: { id: true, trackingNumber: true, status: true } } } },
      assignments: { orderBy: { assignedAt: "desc" }, select: { id: true, riderId: true, assignedAt: true, endedAt: true, reason: true } },
      statusHistory: { orderBy: { createdAt: "asc" } },
      ways: { orderBy: { startedAt: "desc" } },
    },
  });
  if (!parcel) throw new ApiError(404, "PARCEL_NOT_FOUND", "Parcel not found");
  return parcel;
}

/** Retire a parcel that the OS never handed over, preserving its record and batch ledger. */
export async function voidParcel(id: string, input: { reason: string; idempotencyKey: string }, actor: Actor) {
  const scope = await actorScope(actor);
  if (!["SUPERADMIN", "OPERATIONS_MANAGER"].includes(scope.role)) throw new ApiError(403, "FORBIDDEN", "You may not void parcels");
  const reason = input.reason.trim();
  if (reason.length < 3 || reason.length > 500) throw new ApiError(400, "VOID_REASON_REQUIRED", "A reason of 3 to 500 characters is required");
  return serializableTransaction(async (tx) => {
    const parcel = await tx.parcel.findFirst({
      where: { id, ...(buildParcelScope(scope) ?? {}) },
      include: { batch: { select: { id: true, hubId: true, shopId: true, automaticAccounting: true, finalizedAt: true, historicalOsSettlement: { select: { id: true } }, osObligation: true } } },
    });
    if (!parcel) throw new ApiError(404, "PARCEL_NOT_FOUND", "Parcel not found");
    if (!parcel.batch.hubId) throw new ApiError(409, "PARCEL_HUB_REQUIRED", "Parcel batch must belong to a hub");
    await acquireBatchMutationLock(tx, parcel.batchId);
    const previous = await tx.statusHistory.findFirst({ where: { parcelId: id, toStatus: "VOIDED" }, orderBy: { createdAt: "desc" } });
    if (parcel.status === "VOIDED") {
      if (previous?.reasonCode !== "ENTERED_IN_ERROR" || previous.note !== `${reason} [request ${input.idempotencyKey}]`) throw new ApiError(409, "PARCEL_ALREADY_VOIDED", "Parcel was already voided with a different request");
      const row = parcel.batch.osObligation ? (await accountRows(tx, { shopId: parcel.batch.shopId, hubId: parcel.batch.hubId })).find((item) => item.batchId === parcel.batchId) : null;
      return { parcelId: id, status: "VOIDED", reversedCod: parcel.batch.finalizedAt ? parcel.codAmount : 0, remainingOsBalance: row?.outstanding ?? null, replay: true };
    }
    if (!["CREATED", "PICKED_UP", "ASSIGNED"].includes(parcel.status) || parcel.linkGroupId || parcel.riderId) throw new ApiError(409, "PARCEL_VOID_REQUIRES_RECONCILIATION", "Resolve delivery, rider assignment, or linked parcel activity before voiding");
    const [assignmentCount, wayCount, creditCount, postedMoney, legacyAdvance] = await Promise.all([
      tx.packageAssignment.count({ where: { parcelId: id } }),
      tx.deliveryWay.count({ where: { parcelId: id } }),
      tx.osReturnCredit.count({ where: { parcelId: id } }),
      findUnreversedMoneyPostedEntry(tx, { parcelId: id }),
      tx.journalEntry.findMany({ where: { sourceType: "BATCH_PICKUP_ADVANCE", OR: [{ sourceId: parcel.batchId }, { sourceId: { startsWith: `${parcel.batchId}:` } }] }, select: { id: true } }),
    ]);
    if (assignmentCount || wayCount || creditCount || postedMoney || parcel.batch.historicalOsSettlement) throw new ApiError(409, "PARCEL_VOID_REQUIRES_RECONCILIATION", "Parcel has operational or financial activity requiring reconciliation");
    if (!parcel.batch.finalizedAt && !parcel.batch.automaticAccounting && legacyAdvance.length) {
      for (const entry of legacyAdvance) if (await journalEntryIsUnreversed(tx, entry.id)) throw new ApiError(409, "ADVANCE_POSTED", "Reverse the legacy batch advance before voiding this parcel");
    }
    let remainingOsBalance: number | null = null;
    if (parcel.batch.finalizedAt) {
      const obligation = parcel.batch.osObligation;
      if (!obligation) throw new ApiError(409, "OS_OBLIGATION_REQUIRED", "Reconcile the finalized batch obligation before voiding");
      const row = (await accountRows(tx, { shopId: parcel.batch.shopId, hubId: parcel.batch.hubId })).find((item) => item.batchId === parcel.batchId);
      if (!row || row.outstanding < parcel.codAmount || obligation.originalCod < parcel.codAmount) throw new ApiError(409, "OS_BALANCE_RECONCILIATION_REQUIRED", "Existing advance, credit, or payment allocations must be reconciled before reducing this batch obligation");
      if (parcel.codAmount > 0) {
        const businessDate = businessDateUtcBoundary(hubToday(), env.hubTimezone);
        await assertCashbookOpen(tx, businessDate, parcel.batch.hubId);
        await tx.journalEntry.create({ data: { sourceType: "PARCEL_ENTERED_IN_ERROR", sourceId: id, hubId: parcel.batch.hubId, businessDate, description: `Entered-in-error parcel ${parcel.trackingNumber}; actor ${actor.id}; ${reason}`, lines: { create: buildCutoverAdjustmentLines(-parcel.codAmount) } } });
        await tx.osBatchObligation.update({ where: { id: obligation.id }, data: { originalCod: { decrement: parcel.codAmount } } });
      }
      remainingOsBalance = row.outstanding - parcel.codAmount;
    }
    const updated = await tx.parcel.updateMany({ where: { id, updatedAt: parcel.updatedAt, status: parcel.status }, data: { status: "VOIDED", reasonCode: "ENTERED_IN_ERROR", returnDueAt: null, plannedDeliveryDate: null } });
    if (updated.count !== 1) throw new ApiError(409, "PARCEL_EDIT_CONFLICT", "Parcel changed; refresh and retry");
    await tx.statusHistory.create({ data: { parcelId: id, fromStatus: parcel.status, toStatus: "VOIDED", actorId: actor.id, reasonCode: "ENTERED_IN_ERROR", note: `${reason} [request ${input.idempotencyKey}]` } });
    return { parcelId: id, status: "VOIDED", reversedCod: parcel.batch.finalizedAt ? parcel.codAmount : 0, remainingOsBalance, replay: false };
  });
}

export async function previewParcelVoid(id: string, actor: Actor) {
  const scope = await actorScope(actor);
  if (!["SUPERADMIN", "OPERATIONS_MANAGER"].includes(scope.role)) throw new ApiError(403, "FORBIDDEN", "You may not void parcels");
  const parcel = await prisma.parcel.findFirst({ where: { id, ...(buildParcelScope(scope) ?? {}) }, include: { batch: { select: { hubId: true, shopId: true, finalizedAt: true, osObligation: true } } } });
  if (!parcel) throw new ApiError(404, "PARCEL_NOT_FOUND", "Parcel not found");
  if (!parcel.batch.hubId) throw new ApiError(409, "PARCEL_HUB_REQUIRED", "Parcel batch must belong to a hub");
  const row = parcel.batch.osObligation ? (await accountRows(prisma, { shopId: parcel.batch.shopId, hubId: parcel.batch.hubId })).find((item) => item.batchId === parcel.batchId) : null;
  const fieldAudits = await prisma.parcelFieldAudit.findMany({ where: { parcelId: id }, orderBy: { createdAt: "desc" }, select: { beforeJson: true, afterJson: true, createdAt: true } });
  const lastZeroing = fieldAudits.flatMap((audit) => {
    const before = JSON.parse(audit.beforeJson) as Record<string, unknown>;
    const after = JSON.parse(audit.afterJson) as Record<string, unknown>;
    if (after.codAmount !== 0 && after.deliveryFee !== 0) return [];
    return [{ changedAt: audit.createdAt, codBefore: typeof before.codAmount === "number" && after.codAmount === 0 ? before.codAmount : null, feeBefore: typeof before.deliveryFee === "number" && after.deliveryFee === 0 ? before.deliveryFee : null }];
  }).find((audit) => audit.codBefore !== null || audit.feeBefore !== null) ?? null;
  return { parcelId: id, trackingNumber: parcel.trackingNumber, status: parcel.status, currentCod: parcel.codAmount, currentDeliveryFee: parcel.deliveryFee ?? 0, finalized: Boolean(parcel.batch.finalizedAt), proposedObligationReduction: parcel.batch.finalizedAt ? parcel.codAmount : 0, currentOsBalance: row?.outstanding ?? null, projectedOsBalance: row && row.outstanding >= parcel.codAmount ? row.outstanding - parcel.codAmount : null, advancePaid: row?.advancePaid ?? null, availableOsCredit: row?.creditAvailable ?? null, lastZeroing };
}

const editableStatuses = new Set(["CREATED", "PICKED_UP", "ASSIGNED"]);

export async function updateParcel(
  id: string,
  input: {
    orderId?: string | null;
    customerName?: string;
    customerPhone?: string | null;
    address?: string;
    codAmount?: number;
    deliveryFee?: number;
    townshipId?: string;
    zoneId?: string | null;
  },
  actor: Actor,
) {
  const scope = await actorScope(actor);
  if (!["SUPERADMIN", "OPERATIONS_MANAGER", "DISPATCHER"].includes(scope.role)) throw new ApiError(403, "FORBIDDEN", "You may not edit parcels");
  const accessScope = buildParcelScope(scope);
  const parcel = await prisma.parcel.findFirst({
    where: { id, ...(accessScope ?? {}) },
    include: { batch: { select: { id: true, hubId: true, automaticAccounting: true, finalizedAt: true } } },
  });
  if (!parcel) throw new ApiError(404, "PARCEL_NOT_FOUND", "Parcel not found");
  if (parcel.status === "VOIDED") throw new ApiError(409, "PARCEL_VOIDED", "Voided parcels cannot change status");
  const changesDeliveryAttributes = input.codAmount !== undefined || input.deliveryFee !== undefined || input.townshipId !== undefined || input.zoneId !== undefined;
  const changesLockedFinancialAttributes = input.codAmount !== undefined || input.deliveryFee !== undefined || input.townshipId !== undefined;
  if (changesLockedFinancialAttributes && parcel.batch.finalizedAt) throw new ApiError(409, "BATCH_FINALIZED", "COD, delivery fee, and township cannot be changed after batch finalization");
  if (changesDeliveryAttributes && !editableStatuses.has(parcel.status)) throw new ApiError(409, "PARCEL_NOT_EDITABLE", "COD, delivery fee, township, and zone may only be edited for Created, Picked up, or Assigned parcels");
  if (changesDeliveryAttributes && parcel.linkGroupId) throw new ApiError(409, "PARCEL_LINKED", "Unlink the parcel before editing delivery attributes");
  if (!parcel.batch.automaticAccounting && (input.codAmount !== undefined || input.townshipId !== undefined || input.deliveryFee !== undefined)) {
    const advanceEntries = await prisma.journalEntry.findMany({
      where: {
        sourceType: "BATCH_PICKUP_ADVANCE",
        OR: [{ sourceId: parcel.batchId }, { sourceId: { startsWith: `${parcel.batchId}:` } }],
      },
      select: { id: true },
    });
    let advancePosted = false;
    for (const entry of advanceEntries) {
      if (await journalEntryIsUnreversed(prisma, entry.id)) {
        advancePosted = true;
        break;
      }
    }
    if (advancePosted) {
      if (input.codAmount !== undefined) throw new ApiError(409, "ADVANCE_POSTED", "COD cannot be edited after the batch pickup advance is posted");
      if (input.townshipId !== undefined) throw new ApiError(409, "ADVANCE_POSTED", "Township cannot be edited after the batch pickup advance is posted");
      throw new ApiError(409, "ADVANCE_POSTED", "Delivery fee cannot be edited after the batch pickup advance is posted");
    }
  }

  let townshipName = parcel.township;
  let deliveryFee = parcel.deliveryFee;
  if (input.townshipId) {
    const township = await prisma.township.findUnique({ where: { id: input.townshipId }, select: { id: true, nameEn: true, deliveryFee: true } });
    if (!township) throw new ApiError(400, "INVALID_TOWNSHIP", "Township is invalid");
    townshipName = township.nameEn;
    deliveryFee = input.deliveryFee ?? township.deliveryFee;
  } else if (input.deliveryFee !== undefined) {
    deliveryFee = input.deliveryFee;
  }
  const nextTownshipId = input.townshipId ?? parcel.townshipId;
  let zoneName = parcel.zone;
  let zoneId = parcel.zoneId;
  if (input.zoneId === null) {
    zoneName = null;
    zoneId = null;
  } else if (input.zoneId) {
    if (!nextTownshipId) throw new ApiError(400, "INVALID_ZONE", "Zone requires a township");
    const zone = await prisma.zone.findUnique({ where: { id: input.zoneId }, select: { id: true, name: true, townshipId: true, hubId: true } });
    if (!zone || zone.townshipId !== nextTownshipId || zone.hubId !== parcel.batch.hubId) throw new ApiError(400, "INVALID_ZONE", "Zone must belong to the selected township and batch hub");
    zoneName = zone.name;
    zoneId = zone.id;
  }

  const data = {
    ...(input.orderId !== undefined ? { orderId: input.orderId?.trim() || null } : {}),
    ...(input.customerName !== undefined ? { customerName: input.customerName.trim() } : {}),
    ...(input.customerPhone !== undefined ? { customerPhone: input.customerPhone?.trim() || null } : {}),
    ...(input.address !== undefined ? { address: input.address.trim() } : {}),
    ...(input.codAmount !== undefined ? { codAmount: input.codAmount } : {}),
    ...(input.townshipId !== undefined ? { townshipId: input.townshipId, township: townshipName } : {}),
    ...(input.deliveryFee !== undefined || input.townshipId !== undefined ? { deliveryFee } : {}),
    ...(input.zoneId !== undefined ? { zoneId, zone: zoneName } : {}),
  };
  const beforeValues: Record<string, string | number | null> = {
    orderId: parcel.orderId,
    customerName: parcel.customerName,
    customerPhone: parcel.customerPhone,
    address: parcel.address,
    codAmount: parcel.codAmount,
    deliveryFee: parcel.deliveryFee,
    townshipId: parcel.townshipId,
    township: parcel.township,
    zoneId: parcel.zoneId,
    zone: parcel.zone,
  };
  const afterValues: Record<string, string | number | null> = { ...beforeValues, ...data };
  const changedFields = Object.keys(afterValues).filter((key) => beforeValues[key] !== afterValues[key]);

  return serializableTransaction(async (tx) => {
    await acquireBatchMutationLock(tx, parcel.batchId);
    if (changesLockedFinancialAttributes && await tx.batch.findFirst({ where: { id: parcel.batchId, finalizedAt: { not: null } }, select: { id: true } })) throw new ApiError(409, "BATCH_FINALIZED", "COD, delivery fee, and township cannot be changed after batch finalization");
    if (input.codAmount !== undefined && await tx.osHistoricalSettlement.findUnique({ where: { batchId: parcel.batchId } })) throw new ApiError(409, "HISTORICAL_BATCH_LOCKED", "Historically settled batch COD cannot be changed");
    if (changedFields.length > 0) {
      const result = await tx.parcel.updateMany({ where: { id, updatedAt: parcel.updatedAt, ...(changesDeliveryAttributes ? {status: { in: [...editableStatuses] }} : {}) }, data });
      if (result.count !== 1) throw new ApiError(409, "PARCEL_EDIT_CONFLICT", "Parcel changed; refresh and retry");
      await tx.parcelFieldAudit.create({
        data: {
          parcelId: id,
          actorId: actor.id,
          beforeJson: JSON.stringify(Object.fromEntries(changedFields.map((key) => [key, beforeValues[key]]))),
          afterJson: JSON.stringify(Object.fromEntries(changedFields.map((key) => [key, afterValues[key]]))),
        },
      });
    }
    return tx.parcel.findUniqueOrThrow({
      where: { id },
      include: { townshipRelation: { include: { district: { include: { regionState: true } } } }, zoneRelation: true },
    });
  });
}
type StatusUpdateInput = {
  parcelId: string;
  status: string;
  reasonCode?: string;
  note?: string;
  actualCodCollected?: number;
  collectionWallet?: "CASH" | "KBZ_PAY" | "WAVE_PAY";
  collectionMode?: "PAID_BY_OS" | "CASH_RECEIPT_EXCEPTION";
  paidToOsIncludeDeliveryFee?: boolean;
  returnToOs?: boolean;
};

async function updateStatusInTransaction(
  tx: Prisma.TransactionClient,
  input: StatusUpdateInput,
  actor: Actor,
  scope: ActorScope,
) {
  const { parcelId: id, status: toStatus, note, actualCodCollected } = input;
  let { reasonCode } = input;
  const parcel = await tx.parcel.findUnique({
    where: { id },
    include: {
      rider: { select: { userId: true, payModel: true, commissionRateBps: true } },
      batch: { select: { hubId: true, shopId: true, automaticAccounting: true, shop: { select: { includeDeliveryFeeInOsCredit: true } } } },
    },
  });
  if (!parcel) throw new ApiError(404, "PARCEL_NOT_FOUND", "Parcel not found");
  if (!parcel.batch.hubId) throw new ApiError(409, "PARCEL_HUB_REQUIRED", "Parcel batch must belong to a hub");
  if (parcel.status === "VOIDED") throw new ApiError(409, "PARCEL_VOIDED", "Voided parcels cannot change status");
  const parcelHubId = parcel.batch.hubId;
  assertParcelAccess(scope, { batchHubId: parcel.batch.hubId, riderUserId: parcel.rider?.userId ?? null });
  if (scope.role === "RIDER" && (parcel.status !== "OUT_FOR_DELIVERY" || !["DELIVERED", "PARTIAL", "FAILED", "REJECTED"].includes(toStatus))) {
    throw new ApiError(409, "RIDER_HANDOVER_REQUIRED", "Rider outcomes require office handover and an out-for-delivery parcel");
  }
  if (!(ALL_STATUSES as readonly string[]).includes(toStatus)) {
    throw new ApiError(400, "INVALID_STATUS", "Status is not a valid parcel lifecycle status");
  }
  if (parcel.status === "FAILED" && toStatus === "PENDING_RETURN") {
    throw new ApiError(409, "FAILED_DECISION_REQUIRED", "Use the failed-decision action to send a failed parcel to return to OS");
  }
  if (input.returnToOs && toStatus !== "REJECTED") throw new ApiError(400, "INVALID_RETURN_TO_OS", "returnToOs is only valid when recording a rejected/cancelled parcel");
  requirePendingReturnReason(toStatus, note);
  if (input.returnToOs && !canOverrideStatus(scope.role)) throw new ApiError(403, "FORBIDDEN", "Only operations may send a cancelled parcel to return to OS");
  const allowedTransition = isAllowedTransition(parcel.status, toStatus);
  const overrideTransition = !allowedTransition && canOverrideStatus(scope.role);
  if (!allowedTransition && !overrideTransition) {
    throw new ApiError(409, "INVALID_STATUS_TRANSITION", `Cannot move parcel from ${parcel.status} to ${toStatus}`);
  }
  if (overrideTransition && requiresOverrideNote(parcel.status, toStatus) && !note?.trim()) {
    throw new ApiError(400, "OVERRIDE_NOTE_REQUIRED", "A note is required when overriding the normal status transition");
  }
  if (["PARTIAL", "FAILED", "REJECTED"].includes(toStatus) && !reasonCode) throw new ApiError(400, "REASON_REQUIRED", "A reason code is required for this outcome");
  if (["PARTIAL", "FAILED", "REJECTED"].includes(toStatus)) {
    const configuredReason = await tx.reasonCode.findUnique({ where: { code: reasonCode!.trim().toUpperCase() }, select: { code: true, outcome: true, noteRequired: true, active: true } });
    reasonCode = validateConfiguredReason(configuredReason, toStatus, note);
  }
  const partialReturn = toStatus === "PARTIAL"
    ? actualCodCollected === undefined
      ? (() => { throw new ApiError(400, "ACTUAL_COD_REQUIRED", "Actual COD collected is required for a partial return"); })()
      : calculatePartialReturnAmounts({ codAmount: parcel.codAmount, advanceAmount: parcel.advanceAmount, actualCodCollected })
    : null;
  if (partialReturn && partialReturn.actualCodCollected > 0 && !parcel.riderId) {
    throw new ApiError(409, "RIDER_REQUIRED", "A rider must be assigned to record COD collected for a Partial parcel");
  }
  const returnDueAt = toStatus === "PENDING_RETURN" || input.returnToOs ? businessDateUtcBoundary(nextCalendarDate(nextCalendarDate(nextCalendarDate(nextCalendarDate(hubToday())))), env.hubTimezone) : undefined;
  const businessDate = new Date();
  businessDate.setUTCHours(0, 0, 0, 0);
  const commissionRateBps = resolveCommissionRateBps(
    parcel.rider ? { payModel: parcel.rider.payModel, commissionRateBps: parcel.rider.commissionRateBps } : null,
  );
  const collectionMode = input.collectionMode ?? parcel.collectionMode as "PAID_BY_OS" | "CASH_RECEIPT_EXCEPTION";
  if (toStatus === "DELIVERED" && !["PAID_BY_OS", "CASH_RECEIPT_EXCEPTION"].includes(collectionMode)) {
    throw new ApiError(400, "INVALID_COLLECTION_MODE", "Delivery collection mode must be paid by OS or cash receipt exception");
  }
  if (toStatus !== "DELIVERED" && (input.collectionMode !== undefined || input.paidToOsIncludeDeliveryFee !== undefined)) {
    throw new ApiError(400, "INVALID_COLLECTION_MODE", "Collection mode may only be recorded for a delivered parcel");
  }
  const paidToOsFeeIncluded = collectionMode === "PAID_BY_OS" && (input.paidToOsIncludeDeliveryFee ?? parcel.batch.shop.includeDeliveryFeeInOsCredit);
  if (toStatus === "DELIVERED" && collectionMode === "PAID_BY_OS") {
    if (scope.role === "RIDER") {
      throw new ApiError(403, "FORBIDDEN", "Paid-to-OS delivery may only be recorded from the ERP");
    }
    if (parcel.linkGroupId && paidToOsFeeIncluded) {
      throw new ApiError(400, "LINKED_PAID_TO_OS_FEE_UNSUPPORTED", "A linked parcel may be paid to OS for COD only; the shared group delivery fee stays with the rider");
    }
    if (!paidToOsFeeIncluded && !parcel.riderId && (parcel.deliveryFee ?? 0) > 0) {
      throw new ApiError(400, "RIDER_REQUIRED_FOR_FEE", "Assign a rider before paid-to-OS when the delivery fee is not included in OS credit");
    }
  }
  const reclassifyLinkedDeliveredToPaidToOs = parcel.status === "DELIVERED"
    && toStatus === "DELIVERED"
    && Boolean(parcel.linkGroupId)
    && parcel.collectionMode !== "PAID_BY_OS"
    && input.collectionMode === "PAID_BY_OS";
  if (reclassifyLinkedDeliveredToPaidToOs) {
    const candidates = await tx.journalEntry.findMany({
      where: {
        sourceType: "LINKED_RIDER_RECEIVABLE_COD",
        OR: [{ sourceId: parcel.id }, { sourceId: { startsWith: `${parcel.id}:` } }],
      },
      include: { lines: true },
      orderBy: { createdAt: "desc" },
    });
    let original = null as (typeof candidates)[number] | null;
    for (const candidate of candidates) {
      if (await journalEntryIsUnreversed(tx, candidate.id)) { original = candidate; break; }
    }
    if (!original?.sourceId) throw new ApiError(409, "RECOGNITION_NOT_FOUND", "The linked rider COD posting could not be found for correction");
    await reverseJournalEntryInTx(tx, {
      sourceType: original.sourceType,
      sourceId: original.sourceId,
      businessDate,
      reason: `Reclassified ${parcel.trackingNumber} from rider collection to Paid to OS: ${note!.trim()}`,
    });
    const projection = await tx.riderReceivableRecognition.findUnique({
      where: { sourceType_sourceId: { sourceType: original.sourceType, sourceId: original.sourceId } },
    });
    if (!projection) throw new ApiError(409, "RECOGNITION_NOT_FOUND", "The linked rider COD recognition could not be found for correction");
    await tx.riderReceivableRecognition.create({ data: {
      sourceType: "RIDER_RECEIVABLE_CORRECTION",
      sourceId: `${original.id}:paid-to-os`,
      riderId: projection.riderId,
      hubId: projection.hubId,
      businessDate,
      codAmount: -projection.codAmount,
      deliveryFee: 0,
      commissionAmount: 0,
      receivableAmount: -projection.receivableAmount,
    } });
    await tx.parcel.update({ where: { id: parcel.id }, data: { collectionMode: "PAID_BY_OS", paidToOsFeeIncluded: false } });
    await tx.statusHistory.create({ data: {
      parcelId: parcel.id,
      fromStatus: "DELIVERED",
      toStatus: "DELIVERED",
      actorId: actor.id,
      reasonCode: "PAID_TO_OS_CORRECTION",
      note: note!.trim(),
    } });
    return tx.parcel.findUniqueOrThrow({ where: { id: parcel.id } });
  }
  if (parcel.status === "DELIVERED" && toStatus === "DELIVERED") {
    if (input.collectionMode === undefined || parcel.collectionMode === input.collectionMode) {
      return tx.parcel.findUniqueOrThrow({ where: { id: parcel.id } });
    }
    throw new ApiError(409, "DELIVERY_COLLECTION_CORRECTION_REQUIRED", "This delivered parcel's collection method cannot be changed automatically");
  }
  if (overrideLeavesMoneyBearingStatus(parcel.status, toStatus, overrideTransition)) {
      const postedMoney = await findUnreversedMoneyPostedEntry(tx, {
        parcelId: id,
        linkGroupId: parcel.linkGroupId,
      });
      if (postedMoney) {
        throw new ApiError(409, "MONEY_POSTED", "Finance must reverse posted entries before correcting status");
      }
    }
    const result = await tx.parcel.updateMany({ where: { id, status: parcel.status }, data: { status: (input.returnToOs ? "PENDING_RETURN" : toStatus) as never, reasonCode, returnDueAt, ...(toStatus === "DELIVERED" ? { collectionMode, paidToOsFeeIncluded } : {}) } });
    if (result.count !== 1) throw new ApiError(409, "STATUS_CONFLICT", "Parcel status changed; refresh and retry");
    if (partialReturn) {
      await tx.parcel.update({ where: { id }, data: { actualCodCollected: partialReturn.actualCodCollected, partialReturnShortfall: partialReturn.shortfall } });
      const collectionLines = buildPartialReturnCollectionLines(partialReturn.actualCodCollected);
      if (collectionLines.length > 0) {
        await assertCashbookOpen(tx, businessDate, parcelHubId);
        const collectionSourceId = await nextVersionedJournalSourceId(tx, "PARTIAL_RETURN_COLLECTION", id);
        if (collectionSourceId) {
          await tx.journalEntry.create({
            data: {
              sourceType: "PARTIAL_RETURN_COLLECTION",
              sourceId: collectionSourceId,
              hubId: parcelHubId,
              businessDate,
              description: `Partial return collection for ${parcel.trackingNumber}`,
              lines: { create: collectionLines },
            },
          });
          await tx.riderReceivableRecognition.create({ data: {
            sourceType: "PARTIAL_RETURN_COLLECTION",
            sourceId: collectionSourceId,
            riderId: parcel.riderId!,
            hubId: parcelHubId,
            businessDate,
            codAmount: partialReturn.actualCodCollected,
            deliveryFee: 0,
            commissionAmount: 0,
            receivableAmount: partialReturn.actualCodCollected,
          } });
        }
      }
      // This bounded offset belongs only to the pre-cutover legacy settlement
      // flow. Automatic batches use batch advance + confirmed physical return
      // credits, so staging the same shortfall would duplicate those components.
      if (!parcel.batch.automaticAccounting && partialReturn.settlementOffset > 0) {
        await assertCashbookOpen(tx, businessDate, parcelHubId);
        const adjustmentSourceId = await nextVersionedJournalSourceId(tx, "OS_PARTIAL_RETURN_ADJUSTMENT", id);
        if (adjustmentSourceId) {
          await tx.journalEntry.create({
            data: {
              sourceType: "OS_PARTIAL_RETURN_ADJUSTMENT",
              sourceId: adjustmentSourceId,
              hubId: parcelHubId,
              businessDate,
              description: `Partial return adjustment for ${parcel.trackingNumber}`,
              lines: { create: buildPartialReturnAdjustmentLines(partialReturn.settlementOffset) },
            },
          });
        }
      }
    }
    await tx.statusHistory.create({ data: { parcelId: id, fromStatus: parcel.status as never, toStatus: toStatus as never, actorId: actor.id, reasonCode, note } });
    if (input.returnToOs) await tx.statusHistory.create({ data: { parcelId: id, fromStatus: "REJECTED", toStatus: "PENDING_RETURN", actorId: actor.id, reasonCode: "RETURN_TO_OS", note: note?.trim() || "Cancelled parcel routed to return to OS" } });
    if (["PARTIAL", "FAILED"].includes(toStatus)) {
      const dateChange = isDateChangeReason(reasonCode);
      await tx.alert.create({
        data: {
          type: dateChange ? "DATE_CHANGE" : toStatus,
          message: dateChange
            ? `Parcel ${parcel.trackingNumber} — customer requested delivery on another day${note?.trim() ? `: ${note.trim()}` : ""}`
            : `Parcel ${parcel.trackingNumber} requires operations review`,
          parcelId: id,
        },
      });
    }
    if (toStatus === "OUT_FOR_DELIVERY" && parcel.riderId) {
      const openWays = await tx.deliveryWay.findMany({
        where: { parcelId: id, completedAt: null },
        orderBy: { startedAt: "asc" },
        select: { id: true, riderId: true },
      });
      let keepId = openWays.find((way) => way.riderId === parcel.riderId)?.id ?? openWays[0]?.id;
      if (!keepId) {
        const created = await tx.deliveryWay.create({
          data: { parcelId: id, riderId: parcel.riderId, commissionRate: commissionRateBps },
          select: { id: true },
        });
        keepId = created.id;
      } else {
        await tx.deliveryWay.update({
          where: { id: keepId },
          data: { riderId: parcel.riderId, commissionRate: commissionRateBps },
        });
        const extraIds = openWays.filter((way) => way.id !== keepId).map((way) => way.id);
        if (extraIds.length) {
          await tx.deliveryWay.updateMany({
            where: { id: { in: extraIds }, completedAt: null },
            data: { completedAt: new Date(), outcome: "SUPERSEDED" },
          });
        }
      }
    }
    if (["DELIVERED", "PARTIAL", "FAILED", "REJECTED"].includes(toStatus) && parcel.riderId) {
      const commissionAmount = toStatus === "DELIVERED" && !parcel.linkGroupId ? calculateCommissionAmount(parcel.deliveryFee ?? 0, commissionRateBps) : 0;
      // Complete exactly one open way (prefer current rider, else oldest). Supersede extras.
      // Create a completed way when none exists (legacy / missing start).
      const openWays = await tx.deliveryWay.findMany({
        where: { parcelId: id, completedAt: null },
        orderBy: { startedAt: "asc" },
        select: { id: true, riderId: true },
      });
      const primaryWay =
        openWays.find((way) => way.riderId === parcel.riderId) ?? openWays[0] ?? null;
      if (primaryWay) {
        await tx.deliveryWay.update({
          where: { id: primaryWay.id },
          data: {
            riderId: parcel.riderId,
            commissionRate: commissionRateBps,
            commissionAmount,
            outcome: toStatus,
            completedAt: new Date(),
          },
        });
        const extraIds = openWays.filter((way) => way.id !== primaryWay.id).map((way) => way.id);
        if (extraIds.length) {
          await tx.deliveryWay.updateMany({
            where: { id: { in: extraIds }, completedAt: null },
            data: { completedAt: new Date(), outcome: "SUPERSEDED" },
          });
        }
      } else {
        await tx.deliveryWay.create({
          data: {
            parcelId: id,
            riderId: parcel.riderId,
            commissionRate: commissionRateBps,
            commissionAmount,
            outcome: toStatus,
            completedAt: new Date(),
          },
        });
      }
      if (toStatus === "DELIVERED" && !parcel.linkGroupId && commissionAmount > 0) {
        await assertCashbookOpen(tx, businessDate, parcelHubId);
        const commissionSourceId = await nextRiderCommissionSourceId(tx, parcel.id);
        if (commissionSourceId) {
          await tx.journalEntry.create({
            data: {
              sourceType: "RIDER_COMMISSION",
              sourceId: commissionSourceId,
              hubId: parcelHubId,
              businessDate,
              description: `Rider commission for ${parcel.trackingNumber}`,
              lines: { create: buildRiderCommissionLines(commissionAmount) },
            },
          });
        }
      }
      if (toStatus === "DELIVERED" && collectionMode === "PAID_BY_OS") {
        // Fee stays with the rider when OS credit is COD-only (non-linked, assigned).
        if (!parcel.linkGroupId && !paidToOsFeeIncluded && (parcel.deliveryFee ?? 0) > 0) {
          const feeReceivableSourceId = await nextVersionedJournalSourceId(tx, "OS_PAID_TO_OS_FEE_RECEIVABLE", parcel.id);
          if (feeReceivableSourceId) {
            await recognizeRiderReceivable(tx, {
              sourceType: "OS_PAID_TO_OS_FEE_RECEIVABLE",
              sourceId: feeReceivableSourceId,
              riderId: parcel.riderId,
              hubId: parcelHubId,
              businessDate,
              codAmount: 0,
              deliveryFee: parcel.deliveryFee ?? 0,
              commissionAmount,
              description: `Paid-to-OS fee receivable for ${parcel.trackingNumber}`,
            });
          }
        }
        if (!parcel.linkGroupId && paidToOsFeeIncluded) {
          await offsetPaidToOsCommission(tx, {
            parcelId: parcel.id, trackingNumber: parcel.trackingNumber,
            riderId: parcel.riderId, hubId: parcelHubId, businessDate, commissionAmount,
          });
        }
      }
      if (toStatus === "DELIVERED" && collectionMode === "CASH_RECEIPT_EXCEPTION" && !parcel.linkGroupId) {
        const receivableSourceId = await nextRiderReceivableSourceId(tx, parcel.id);
        if (receivableSourceId) {
          await recognizeRiderReceivable(tx, {
            sourceType: "RIDER_RECEIVABLE_RECOGNITION",
            sourceId: receivableSourceId,
            riderId: parcel.riderId,
            hubId: parcelHubId,
            businessDate,
            codAmount: parcel.codAmount,
            deliveryFee: parcel.deliveryFee ?? 0,
            commissionAmount,
            description: `Rider receivable for ${parcel.trackingNumber}`,
          });
        }
      }
      if (parcel.linkGroupId) {
        // COD belongs to the member's own delivery day. Group fee and commission
        // are intentionally deferred until the final member completes.
        if (toStatus === "DELIVERED" && collectionMode !== "PAID_BY_OS") {
          const linkedCodSourceId = await nextVersionedJournalSourceId(tx, "LINKED_RIDER_RECEIVABLE_COD", parcel.id);
          if (linkedCodSourceId) {
            await recognizeRiderReceivable(tx, {
              sourceType: "LINKED_RIDER_RECEIVABLE_COD",
              sourceId: linkedCodSourceId,
              riderId: parcel.riderId,
              hubId: parcelHubId,
              businessDate,
              codAmount: parcel.codAmount,
              deliveryFee: 0,
              commissionAmount: 0,
              description: `Linked parcel COD receivable for ${parcel.trackingNumber}`,
            });
          }
        }
        const group = await tx.parcelLinkGroup.findUnique({ where: { id: parcel.linkGroupId }, include: { parcels: { select: { id: true, status: true, codAmount: true } } } });
        if (group && group.parcels.every((linkedParcel) => linkedParcel.id === id || linkedParcel.status === "DELIVERED")) {
          // One canonical DELIVERED way per parcel (latest completion) so allocation is not inflated.
          const deliveredWays = await tx.deliveryWay.findMany({
            where: { parcelId: { in: group.parcels.map((linkedParcel) => linkedParcel.id) }, outcome: "DELIVERED" },
            orderBy: [{ completedAt: "desc" }, { startedAt: "desc" }],
            select: { id: true, parcelId: true },
          });
          const ways = [...deliveredWays.reduce((byParcel, way) => {
            if (!byParcel.has(way.parcelId)) byParcel.set(way.parcelId, way);
            return byParcel;
          }, new Map<string, { id: string; parcelId: string }>()).values()].sort((a, b) => a.parcelId.localeCompare(b.parcelId));
          if (ways.length === 0) {
            throw new ApiError(409, "DELIVERY_WAY_REQUIRED", "Linked group delivery ways are missing; refresh and retry");
          }
          const totalCommission = calculateCommissionAmount(group.totalDeliveryFee, commissionRateBps);
          const baseAllocation = Math.floor(totalCommission / ways.length);
          for (const [index, way] of ways.entries()) await tx.deliveryWay.update({ where: { id: way.id }, data: { commissionAmount: baseAllocation + (index < totalCommission % ways.length ? 1 : 0) } });
          if (totalCommission > 0) {
            const linkedCommissionSourceId = await nextVersionedJournalSourceId(tx, "LINKED_RIDER_COMMISSION", group.id);
            if (linkedCommissionSourceId) {
              await tx.journalEntry.create({
                data: {
                  sourceType: "LINKED_RIDER_COMMISSION",
                  sourceId: linkedCommissionSourceId,
                  hubId: parcelHubId,
                  businessDate,
                  description: `Linked rider commission for ${group.id}`,
                  lines: { create: buildRiderCommissionLines(totalCommission) },
                },
              });
            }
          }
          const linkedFeeSourceId = await nextVersionedJournalSourceId(tx, "LINKED_RIDER_RECEIVABLE_FEE", group.id);
          if (linkedFeeSourceId) {
            await recognizeRiderReceivable(tx, {
              sourceType: "LINKED_RIDER_RECEIVABLE_FEE",
              sourceId: linkedFeeSourceId,
              riderId: parcel.riderId,
              hubId: parcelHubId,
              businessDate,
              codAmount: 0,
              deliveryFee: group.totalDeliveryFee,
              commissionAmount: totalCommission,
              description: `Linked group fee receivable for ${group.id}`,
            });
          }
        }
      }
    }
    return tx.parcel.findUniqueOrThrow({ where: { id } });
}

export async function updateStatus(id: string, toStatus: string, actor: Actor, reasonCode?: string, note?: string, actualCodCollected?: number, collectionWallet?: "CASH" | "KBZ_PAY" | "WAVE_PAY", collectionMode?: "PAID_BY_OS" | "CASH_RECEIPT_EXCEPTION", paidToOsIncludeDeliveryFee?: boolean, returnToOs?: boolean) {
  const scope = await actorScope(actor);
  const input = { parcelId: id, status: toStatus, reasonCode, note, actualCodCollected, collectionWallet, collectionMode, paidToOsIncludeDeliveryFee, returnToOs };
  try {
    return await serializableTransaction((tx) => updateStatusInTransaction(tx, input, actor, scope));
  } catch (error) {
    if (!["P2002", "TRANSACTION_CONFLICT"].includes((error as { code?: string }).code ?? "")) throw error;
    return (await recoverStatusWriteConflict([input]))[0]!;
  }
}

async function recoverStatusWriteConflict(inputs: StatusUpdateInput[]) {
  const ids = inputs.map((input) => input.parcelId);
  const current = await prisma.parcel.findMany({
    where: { id: { in: ids } },
    select: {
      id: true,
      status: true,
      collectionMode: true,
      paidToOsFeeIncluded: true,
      linkGroupId: true,
      batch: { select: { hubId: true, shop: { select: { includeDeliveryFeeInOsCredit: true } } } },
    },
  });
  const byId = new Map(current.map((parcel) => [parcel.id, parcel]));
  const exactPaidToOsReplay = inputs.every((input) => {
    const parcel = byId.get(input.parcelId);
    const expectedFeeIncluded = parcel?.linkGroupId
      ? false
      : (input.paidToOsIncludeDeliveryFee ?? parcel?.batch.shop.includeDeliveryFeeInOsCredit);
    return input.status === "DELIVERED"
      && input.collectionMode === "PAID_BY_OS"
      && parcel?.status === "DELIVERED"
      && parcel.collectionMode === "PAID_BY_OS"
      && parcel.paidToOsFeeIncluded === expectedFeeIncluded;
  });
  if (exactPaidToOsReplay) {
    const replayed = await prisma.parcel.findMany({ where: { id: { in: ids } } });
    const replayedById = new Map(replayed.map((parcel) => [parcel.id, parcel]));
    return ids.map((id) => replayedById.get(id)!);
  }
  const date = new Date();
  date.setUTCHours(0, 0, 0, 0);
  const hubIds = [...new Set(current.flatMap((parcel) => parcel.batch.hubId ? [parcel.batch.hubId] : []))];
  if (hubIds.length && await prisma.cashbookDay.findFirst({ where: { hubId: { in: hubIds }, businessDate: date, closedAt: { not: null } }, select: { id: true } })) {
    throw new ApiError(409, "DAY_CLOSED", "Cashbook day is already closed");
  }
  throw new ApiError(409, "RETRYABLE_CONFLICT", "Parcel accounting changed concurrently; refresh and retry");
}

export async function bulkUpdateStatus(inputs: StatusUpdateInput[], actor: Actor) {
  const scope = await actorScope(actor);
  if (!["SUPERADMIN", "OPERATIONS_MANAGER", "DISPATCHER"].includes(scope.role)) {
    throw new ApiError(403, "FORBIDDEN", "You may not update parcel statuses in bulk");
  }
  if (inputs.length < 1 || inputs.length > 50) {
    throw new ApiError(400, "BATCH_TOO_LARGE", "Bulk status requires between 1 and 50 parcels");
  }
  const ids = inputs.map((input) => input.parcelId);
  if (new Set(ids).size !== ids.length) throw new ApiError(400, "DUPLICATE_PARCEL", "Each parcel may appear only once");

  try {
    return await serializableTransaction(async (tx) => {
      // Resolve the complete selection before applying changes. Individual transition
      // validation and every side effect still run through the single-item domain path.
      const selected = await tx.parcel.findMany({
        where: { id: { in: ids } },
        select: {
          id: true,
          batch: { select: { hubId: true } },
          rider: { select: { userId: true } },
        },
      });
      if (selected.length !== ids.length) throw new ApiError(404, "PARCEL_NOT_FOUND", "One or more parcels were not found");
      for (const parcel of selected) {
        assertParcelAccess(scope, { batchHubId: parcel.batch.hubId, riderUserId: parcel.rider?.userId ?? null });
      }

      const updated = [];
      for (const input of inputs) updated.push(await updateStatusInTransaction(tx, input, actor, scope));
      return updated;
    });
  } catch (error) {
    if (!["P2002", "TRANSACTION_CONFLICT"].includes((error as { code?: string }).code ?? "")) throw error;
    return recoverStatusWriteConflict(inputs);
  }
}

async function hasActiveFeeReceivable(tx: Prisma.TransactionClient, parcelId: string) {
  const entries = await tx.journalEntry.findMany({
    where: {
      sourceType: "OS_PAID_TO_OS_FEE_RECEIVABLE",
      OR: [{ sourceId: parcelId }, { sourceId: { startsWith: `${parcelId}:` } }],
    },
    orderBy: { createdAt: "desc" },
    select: { id: true },
  });
  for (const entry of entries) {
    if (await journalEntryIsUnreversed(tx, entry.id)) return true;
  }
  return false;
}

/** Repair fee-included paid-to-OS deliveries posted before commission offsets existed. */
export async function backfillPaidToOsCommissionOffsets(options?: { trackingNumbers?: string[]; dryRun?: boolean }) {
  const trackingNumbers = options?.trackingNumbers?.filter(Boolean) ?? [];
  const candidates = await prisma.parcel.findMany({
    where: {
      status: "DELIVERED", collectionMode: "PAID_BY_OS", paidToOsFeeIncluded: true,
      riderId: { not: null }, linkGroupId: null,
      ...(trackingNumbers.length ? { trackingNumber: { in: trackingNumbers } } : {}),
    },
    select: {
      id: true, trackingNumber: true, riderId: true,
      batch: { select: { hubId: true } },
      ways: { where: { outcome: "DELIVERED" }, orderBy: [{ completedAt: "desc" }, { startedAt: "desc" }], take: 1, select: { commissionAmount: true } },
    },
  });
  const businessDate = new Date();
  businessDate.setUTCHours(0, 0, 0, 0);
  const posted: Array<{ trackingNumber: string; commissionAmount: number }> = [];
  const skipped: Array<{ trackingNumber: string; reason: string }> = [];
  for (const parcel of candidates) {
    const commissionAmount = parcel.ways[0]?.commissionAmount ?? 0;
    if (!parcel.riderId || !parcel.batch.hubId || commissionAmount <= 0) {
      skipped.push({ trackingNumber: parcel.trackingNumber, reason: "no_rider_hub_or_commission" });
      continue;
    }
    const commissionEntries = await prisma.journalEntry.findMany({
      where: { sourceType: "RIDER_COMMISSION", OR: [{ sourceId: parcel.id }, { sourceId: { startsWith: `${parcel.id}:` } }] },
      select: { id: true },
    });
    const hasCommission = await prisma.$transaction(async (tx) => {
      for (const entry of commissionEntries) if (await journalEntryIsUnreversed(tx, entry.id)) return true;
      return false;
    });
    if (!hasCommission) {
      skipped.push({ trackingNumber: parcel.trackingNumber, reason: "commission_journal_missing" });
      continue;
    }
    const existing = await prisma.journalEntry.findMany({
      where: { sourceType: "OS_PAID_TO_OS_COMMISSION_OFFSET", OR: [{ sourceId: parcel.id }, { sourceId: { startsWith: `${parcel.id}:` } }] },
      select: { id: true },
    });
    if (existing.length && await prisma.$transaction(async (tx) => {
      for (const entry of existing) if (await journalEntryIsUnreversed(tx, entry.id)) return true;
      return false;
    })) {
      skipped.push({ trackingNumber: parcel.trackingNumber, reason: "already_offset" });
      continue;
    }
    if (options?.dryRun) {
      posted.push({ trackingNumber: parcel.trackingNumber, commissionAmount });
      continue;
    }
    const didPost = await serializableTransaction(async (tx) => {
      const current = await tx.parcel.findUnique({ where: { id: parcel.id }, select: { status: true, collectionMode: true, paidToOsFeeIncluded: true } });
      if (current?.status !== "DELIVERED" || current.collectionMode !== "PAID_BY_OS" || !current.paidToOsFeeIncluded) return false;
      await offsetPaidToOsCommission(tx, {
        parcelId: parcel.id, trackingNumber: parcel.trackingNumber, riderId: parcel.riderId!,
        hubId: parcel.batch.hubId!, businessDate, commissionAmount,
      });
      return true;
    });
    if (didPost) posted.push({ trackingNumber: parcel.trackingNumber, commissionAmount });
    else skipped.push({ trackingNumber: parcel.trackingNumber, reason: "already_offset_or_changed" });
  }
  return { scanned: candidates.length, posted, skipped, dryRun: Boolean(options?.dryRun) };
}

/**
 * Backfill fee-only rider receivables for paid-to-OS DELIVERED parcels that were
 * posted before OS_PAID_TO_OS_FEE_RECEIVABLE existed (fee excluded from OS credit).
 * Posts against the current hub business date so Expected Today surfaces the amount.
 */
export async function backfillMissingPaidToOsFeeReceivables(options?: {
  trackingNumbers?: string[];
  dryRun?: boolean;
}) {
  const trackingFilter = options?.trackingNumbers?.filter(Boolean) ?? [];
  const candidates = await prisma.parcel.findMany({
    where: {
      status: "DELIVERED",
      collectionMode: "PAID_BY_OS",
      paidToOsFeeIncluded: false,
      deliveryFee: { gt: 0 },
      riderId: { not: null },
      linkGroupId: null,
      ...(trackingFilter.length ? { trackingNumber: { in: trackingFilter } } : {}),
    },
    select: {
      id: true,
      trackingNumber: true,
      deliveryFee: true,
      riderId: true,
      rider: { select: { payModel: true, commissionRateBps: true } },
      batch: { select: { hubId: true } },
      ways: {
        where: { outcome: "DELIVERED" },
        orderBy: [{ completedAt: "desc" }, { startedAt: "desc" }],
        take: 1,
        select: { commissionAmount: true },
      },
    },
  });

  const businessDate = new Date();
  businessDate.setUTCHours(0, 0, 0, 0);
  const posted: Array<{ trackingNumber: string; deliveryFee: number; commissionAmount: number; receivableAmount: number }> = [];
  const skipped: Array<{ trackingNumber: string; reason: string }> = [];

  for (const parcel of candidates) {
    const already = await prisma.$transaction(async (tx) => hasActiveFeeReceivable(tx, parcel.id));
    if (already) {
      skipped.push({ trackingNumber: parcel.trackingNumber, reason: "fee_receivable_exists" });
      continue;
    }
    if (!parcel.riderId) {
      skipped.push({ trackingNumber: parcel.trackingNumber, reason: "no_rider" });
      continue;
    }
    const deliveryFee = parcel.deliveryFee ?? 0;
    const rateBps = resolveCommissionRateBps(parcel.rider);
    const commissionAmount =
      parcel.ways[0]?.commissionAmount ?? calculateCommissionAmount(deliveryFee, rateBps);
    const receivableAmount = deliveryFee - commissionAmount;
    if (receivableAmount < 0) {
      skipped.push({ trackingNumber: parcel.trackingNumber, reason: "invalid_commission" });
      continue;
    }
    if (options?.dryRun) {
      posted.push({ trackingNumber: parcel.trackingNumber, deliveryFee, commissionAmount, receivableAmount });
      continue;
    }
    const hubId = parcel.batch.hubId;
    if (!hubId) {
      skipped.push({ trackingNumber: parcel.trackingNumber, reason: "no_hub" });
      continue;
    }
    const didPost = await serializableTransaction(async (tx) => {
      if (await hasActiveFeeReceivable(tx, parcel.id)) return false;
      // Ensure commission payable exists so fee-receivable lines clear it.
      const commissionSourceId = await nextRiderCommissionSourceId(tx, parcel.id);
      if (commissionSourceId && commissionAmount > 0) {
        await assertCashbookOpen(tx, businessDate, hubId);
        await tx.journalEntry.create({
          data: {
            sourceType: "RIDER_COMMISSION",
            sourceId: commissionSourceId,
            hubId,
            businessDate,
            description: `Backfill rider commission for ${parcel.trackingNumber}`,
            lines: { create: buildRiderCommissionLines(commissionAmount) },
          },
        });
      }
      const feeReceivableSourceId = await nextVersionedJournalSourceId(tx, "OS_PAID_TO_OS_FEE_RECEIVABLE", parcel.id);
      if (!feeReceivableSourceId) return false;
      await recognizeRiderReceivable(tx, {
        sourceType: "OS_PAID_TO_OS_FEE_RECEIVABLE",
        sourceId: feeReceivableSourceId,
        riderId: parcel.riderId!,
        hubId,
        businessDate,
        codAmount: 0,
        deliveryFee,
        commissionAmount,
        description: `Backfill paid-to-OS fee receivable for ${parcel.trackingNumber}`,
      });
      return true;
    });
    if (didPost) {
      posted.push({ trackingNumber: parcel.trackingNumber, deliveryFee, commissionAmount, receivableAmount });
    } else {
      skipped.push({ trackingNumber: parcel.trackingNumber, reason: "fee_receivable_exists" });
    }
  }

  return { scanned: candidates.length, posted, skipped, dryRun: Boolean(options?.dryRun) };
}
