import { createHash, randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { prisma } from "../config/database.js";
import { ApiError } from "../utils/api-error.js";
import { assertCashbookOpen } from "./finance/cashbook-policy.js";

type Actor = { id: string; role: string };
type Db = Prisma.TransactionClient | typeof prisma;
type WalletSplit = { cash: number; kbzPay: number; wavePay: number };
type PaymentInput = { shopId: string; hubId?: string; batchIds: string[]; businessDate: string; wallets: WalletSplit; note: string; reference?: string; idempotencyKey: string; replacesId?: string };
const walletAccounts = { cash: "WALLET_CASH", kbzPay: "WALLET_KBZ_PAY", wavePay: "WALLET_WAVE_PAY" } as const;

export function attributableLegacyBatchPayment(link: { collectedCod: number; advanceAmount: number; returnedAdvance: number; deliveryFees: number }) {
  return Math.max(0, link.collectedCod - link.advanceAmount - link.returnedAdvance - link.deliveryFees);
}

export function requiredOpeningAdjustment(legacyNetAmount: number, attributableAmount: number) {
  return attributableAmount - legacyNetAmount;
}

export function buildCutoverAdjustmentLines(adjustment: number) {
  if (!Number.isInteger(adjustment) || adjustment === 0) throw new ApiError(400, "INVALID_ADJUSTMENT", "Opening adjustment must be a non-zero integer");
  const amount = Math.abs(adjustment);
  return adjustment > 0
    ? [{ account: "OS_BATCH_COD_CLEARING", debit: amount, credit: 0 }, { account: "OS_COD_PAYABLE", debit: 0, credit: amount }]
    : [{ account: "OS_COD_PAYABLE", debit: amount, credit: 0 }, { account: "OS_BATCH_COD_CLEARING", debit: 0, credit: amount }];
}

function businessDay(value: string) {
  const date = new Date(`${value.slice(0, 10)}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime())) throw new ApiError(400, "INVALID_DATE", "Invalid business date");
  return date;
}

async function accountActor(actor: Actor, mutate = false) {
  const user = await prisma.user.findUnique({ where: { id: actor.id }, select: { active: true, role: true, hubId: true } });
  const allowed = mutate ? ["SUPERADMIN", "FINANCE"] : ["SUPERADMIN", "FINANCE", "OPERATIONS_MANAGER", "AUDITOR"];
  if (!user?.active || user.role !== actor.role || !allowed.includes(user.role)) throw new ApiError(403, "FORBIDDEN", "You may not access OS accounts");
  if (user.role !== "SUPERADMIN" && !user.hubId) throw new ApiError(403, "FORBIDDEN", "A hub scope is required");
  return user;
}

async function scopedHub(actor: Actor, requestedHubId: string | undefined, mutate = false) {
  const user = await accountActor(actor, mutate);
  if (user.role === "SUPERADMIN") {
    if (!requestedHubId) throw new ApiError(400, "HUB_REQUIRED", "Superadmin must select a hub");
    const hub = await prisma.hub.findUnique({ where: { id: requestedHubId }, select: { id: true } });
    if (!hub) throw new ApiError(404, "HUB_NOT_FOUND", "Hub not found");
    return requestedHubId;
  }
  if (requestedHubId && requestedHubId !== user.hubId) throw new ApiError(403, "FORBIDDEN", "Hub is outside your scope");
  return user.hubId!;
}

export async function syncBatchObligation(tx: Prisma.TransactionClient, batchId: string, actorId?: string) {
  const batch = await tx.batch.findUnique({ where: { id: batchId }, select: { id: true, shopId: true, hubId: true, pickupDate: true, finalizedAt: true, automaticAccounting: true, parcels: { select: { codAmount: true, status: true } }, osObligation: true } });
  if (!batch?.hubId) throw new ApiError(409, "BATCH_HUB_REQUIRED", "Batch must belong to a hub");
  if (!batch.finalizedAt) throw new ApiError(409, "BATCH_NOT_FINALIZED", "Finalize the batch before creating its OS obligation");
  const originalCod = batch.parcels.reduce((sum, parcel) => sum + (parcel.status === "VOIDED" ? 0 : parcel.codAmount), 0);
  if (!Number.isSafeInteger(originalCod)) throw new ApiError(400, "INVALID_AMOUNT", "Batch COD exceeds the supported amount");
  if (batch.osObligation) {
    if (!batch.automaticAccounting || batch.osObligation.originalCod === originalCod) return batch.osObligation;
    await assertCashbookOpen(tx, batch.pickupDate, batch.hubId);
    const delta = originalCod - batch.osObligation.originalCod;
    await tx.journalEntry.create({ data: { sourceType: "OS_BATCH_COD_CHANGE", sourceId: `${batchId}:${randomUUID()}`, hubId: batch.hubId, businessDate: batch.pickupDate, description: `Saved parcel COD change for ${batchId}: ${batch.osObligation.originalCod} to ${originalCod}; actor ${actorId ?? "system"}`, lines: { create: buildCutoverAdjustmentLines(delta) } } });
    return tx.osBatchObligation.update({ where: { batchId }, data: { originalCod } });
  }
  await assertCashbookOpen(tx, batch.pickupDate, batch.hubId);
  const obligation = await tx.osBatchObligation.create({ data: { batchId, shopId: batch.shopId, hubId: batch.hubId, originalCod, migrated: false } });
  if (originalCod > 0) await tx.journalEntry.create({ data: { sourceType: "OS_BATCH_OBLIGATION", sourceId: batchId, hubId: batch.hubId, businessDate: batch.pickupDate, description: `OS batch COD obligation ${batchId}`, lines: { create: [{ account: "OS_BATCH_COD_CLEARING", debit: originalCod, credit: 0 }, { account: "OS_COD_PAYABLE", debit: 0, credit: originalCod }] } } });
  return obligation;
}

export async function availableOsCreditForShop(db: Db, shopId: string, hubId: string, excludeBatchId?: string) {
  const rows = await accountRows(db, { shopId, hubId });
  return rows.reduce((sum, row) => sum + (row.batchId === excludeBatchId ? 0 : row.creditAvailable), 0);
}

async function acquireOsCreditAllocationLock(tx: Prisma.TransactionClient, shopId: string, hubId: string) {
  if (process.env.DATABASE_PROVIDER === "postgresql" || /^postgres(ql)?:\/\//.test(process.env.DATABASE_URL ?? "")) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${shopId}:${hubId}:os-credit`}))`;
  }
}

export async function finalizeAutomaticBatchAccounting(
  tx: Prisma.TransactionClient,
  batch: { id: string; shopId: string; hubId: string; pickupDate: Date; advancePaid: number },
  actorId: string,
) {
  await acquireOsCreditAllocationLock(tx, batch.shopId, batch.hubId);
  const postedAdvance = (await postedAdvanceByBatch(tx, [batch.id])).get(batch.id) ?? 0;
  if (postedAdvance !== batch.advancePaid) {
    throw new ApiError(409, "BATCH_ADVANCE_RECONCILIATION_REQUIRED", "Posted batch advance does not match the saved pickup advance; repost or reconcile it before finalization", {
      batchId: batch.id,
      savedAdvancePaid: batch.advancePaid,
      postedAdvance,
    });
  }
  const obligation = await syncBatchObligation(tx, batch.id, actorId);
  const positionBeforeCredit = Math.max(0, obligation.originalCod - batch.advancePaid);
  const carryForwardCredit = Math.max(0, batch.advancePaid - obligation.originalCod);

  // Batches created before deferred credit allocation may already have credit
  // reserved. Keep only the amount the finalized parcel COD actually needs so
  // an old draft cannot strand or over-consume a shop credit.
  const existingAllocations = await tx.osAdvanceCreditAllocation.findMany({
    where: { batchId: batch.id },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
  let existingApplied = existingAllocations.reduce((sum, allocation) => sum + allocation.amount, 0);
  let excessExisting = Math.max(0, existingApplied - positionBeforeCredit);
  for (const allocation of existingAllocations) {
    if (excessExisting <= 0) break;
    const release = Math.min(allocation.amount, excessExisting);
    if (release === allocation.amount) await tx.osAdvanceCreditAllocation.delete({ where: { id: allocation.id } });
    else await tx.osAdvanceCreditAllocation.update({ where: { id: allocation.id }, data: { amount: allocation.amount - release } });
    existingApplied -= release;
    excessExisting -= release;
  }

  if (carryForwardCredit > 0) {
    await tx.osReturnCredit.upsert({
      where: { parcelId: `batch-over-advance:${batch.id}` },
      create: {
        parcelId: `batch-over-advance:${batch.id}`,
        batchId: batch.id,
        shopId: batch.shopId,
        hubId: batch.hubId,
        amount: carryForwardCredit,
        kind: "BATCH_OVER_ADVANCE",
        codAmount: 0,
        feeAmount: 0,
        businessDate: batch.pickupDate,
        idempotencyKey: `batch-over-advance:${batch.id}`,
        postedBy: actorId,
      },
      update: {},
    });
  }

  const rows = await accountRows(tx, { shopId: batch.shopId, hubId: batch.hubId });
  const availableBySourceBatch = new Map(
    rows.filter((row) => row.batchId !== batch.id && row.creditAvailable > 0).map((row) => [row.batchId, row.creditAvailable]),
  );
  const availableOsCredit = [...availableBySourceBatch.values()].reduce((sum, amount) => sum + amount, 0);
  const remainingNeed = Math.max(0, positionBeforeCredit - existingApplied);
  let remaining = Math.min(remainingNeed, availableOsCredit);
  const credits = remaining > 0 ? await tx.osReturnCredit.findMany({
    where: { shopId: batch.shopId, hubId: batch.hubId, status: "POSTED", batchId: { not: batch.id } },
    include: { allocations: { where: { payment: { status: "POSTED" } } }, advanceAllocations: true },
    orderBy: [{ businessDate: "asc" }, { id: "asc" }],
  }) : [];
  for (const credit of credits) {
    const sourceAvailable = availableBySourceBatch.get(credit.batchId) ?? 0;
    if (sourceAvailable <= 0 || remaining <= 0) continue;
    const consumed = credit.allocations.reduce((sum, allocation) => sum + allocation.amount, 0)
      + credit.advanceAllocations.reduce((sum, allocation) => sum + allocation.amount, 0);
    const use = Math.min(Math.max(0, credit.amount - consumed), sourceAvailable, remaining);
    if (use <= 0) continue;
    await tx.osAdvanceCreditAllocation.create({ data: { batchId: batch.id, creditId: credit.id, amount: use } });
    availableBySourceBatch.set(credit.batchId, sourceAvailable - use);
    remaining -= use;
  }
  if (remaining > 0) throw new ApiError(409, "OS_CREDIT_CONFLICT", "Available OS credit changed; refresh and retry");

  const newlyApplied = Math.min(remainingNeed, availableOsCredit);
  const osCreditApplied = existingApplied + newlyApplied;
  return {
    obligation,
    totalCod: obligation.originalCod,
    advancePaid: batch.advancePaid,
    availableOsCredit,
    osCreditApplied,
    outstanding: positionBeforeCredit - osCreditApplied,
    carryForwardCredit,
  };
}

export async function postedAdvanceByBatch(db: Db, batchIds: string[]) {
  const result = new Map<string, number>();
  if (!batchIds.length) return result;
  const entries = await db.journalEntry.findMany({
    where: { sourceType: "BATCH_PICKUP_ADVANCE", OR: batchIds.flatMap((id) => [{ sourceId: id }, { sourceId: { startsWith: `${id}:` } }]) },
    include: { lines: true },
  });
  const reversals = await db.journalEntry.findMany({ where: { sourceType: "LEDGER_REVERSAL", sourceId: { in: entries.map((entry) => entry.id) } }, select: { sourceId: true } });
  const reversed = new Set(reversals.map((entry) => entry.sourceId));
  for (const entry of entries) {
    if (reversed.has(entry.id)) continue;
    const batchId = batchIds.find((id) => entry.sourceId === id || entry.sourceId?.startsWith(`${id}:`));
    if (!batchId) continue;
    const amount = entry.lines.filter((line) => line.account === "OS_COD_PAYABLE").reduce((sum, line) => sum + line.debit - line.credit, 0);
    result.set(batchId, (result.get(batchId) ?? 0) + amount);
  }
  return result;
}

export async function accountRows(db: Db, input: { shopId?: string; hubId: string }, projectMissingBatchIds: string[] = []) {
  const obligations = await db.osBatchObligation.findMany({
    where: { ...(input.shopId ? { shopId: input.shopId } : {}), hubId: input.hubId },
    include: { batch: { include: { shop: true, historicalOsSettlement: true } } },
    orderBy: [{ batch: { pickupDate: "asc" } }, { batchId: "asc" }],
  });
  const projected = projectMissingBatchIds.length ? await db.batch.findMany({
    where: { id: { in: projectMissingBatchIds }, hubId: input.hubId, osObligation: null },
    include: { shop: true, historicalOsSettlement: true, parcels: { select: { id: true, codAmount: true, status: true } } },
  }) : [];
  for (const batch of projected) obligations.push({
    id: `historical-opening:${batch.id}`, batchId: batch.id, shopId: batch.shopId, hubId: input.hubId,
    originalCod: batch.parcels.reduce((sum, parcel) => sum + (parcel.status === "VOIDED" ? 0 : parcel.codAmount), 0), migrated: true,
    openingAdjustment: 0, adjustmentReason: null, adjustmentApprovedBy: null, adjustmentApprovedAt: null,
    createdAt: batch.createdAt, updatedAt: batch.createdAt, batch,
  });
  const batchIds = obligations.map((row) => row.batchId);
  const [allocations, returnCreditRecords, advances, consumedCredits, advanceCreditAllocations, legacySettlements] = await Promise.all([
    db.osPaymentAllocation.findMany({ where: { batchId: { in: batchIds }, payment: { status: "POSTED" } }, select: { batchId: true, amount: true } }),
    db.osReturnCredit.findMany({ where: { batchId: { in: batchIds } }, select: { id: true, parcelId: true, batchId: true, amount: true, codAmount: true, feeAmount: true, kind: true, status: true } }),
    postedAdvanceByBatch(db, batchIds),
    db.osCreditAllocation.findMany({ where: { credit: { ...(input.shopId ? { shopId: input.shopId } : {}), hubId: input.hubId }, payment: { status: "POSTED" } }, select: { creditId: true, amount: true } }),
    db.osAdvanceCreditAllocation.findMany({ where: { credit: { ...(input.shopId ? { shopId: input.shopId } : {}), hubId: input.hubId } }, select: { creditId: true, batchId: true, amount: true } }),
    db.osSettlement.findMany({ where: { hubId: input.hubId, status: "POSTED", reversedAt: null, batches: { some: { batchId: { in: batchIds } } } }, include: { batches: true }, orderBy: [{ businessDate: "asc" }, { createdAt: "asc" }] }),
  ]);
  const returnCredits = returnCreditRecords.filter(credit => credit.status === "POSTED");
  for (const batch of projected) for (const parcel of batch.parcels) {
    if (parcel.status === "RETURNED" && !returnCreditRecords.some(credit => credit.parcelId === parcel.id)) returnCredits.push({ id: `historical-return:${parcel.id}`, parcelId: parcel.id, batchId: batch.id, amount: parcel.codAmount, codAmount: parcel.codAmount, feeAmount: 0, kind: "PHYSICAL_RETURN", status: "POSTED" });
  }
  const paid = new Map<string, number>();
  for (const allocation of allocations) paid.set(allocation.batchId, (paid.get(allocation.batchId) ?? 0) + allocation.amount);
  const consumedByCredit = new Map<string, number>();
  for (const allocation of consumedCredits) consumedByCredit.set(allocation.creditId, (consumedByCredit.get(allocation.creditId) ?? 0) + allocation.amount);
  const advanceCreditByBatch = new Map<string, number>();
  for (const allocation of advanceCreditAllocations) {
    consumedByCredit.set(allocation.creditId, (consumedByCredit.get(allocation.creditId) ?? 0) + allocation.amount);
    advanceCreditByBatch.set(allocation.batchId, (advanceCreditByBatch.get(allocation.batchId) ?? 0) + allocation.amount);
  }
  const requiredAdjustmentByShop = new Map<string, number>();
  // Legacy batch links carry the auditable per-batch components. Import only
  // that attributable amount; settlement-level adjustments require explicit
  // Superadmin opening-adjustment evidence instead of arbitrary allocation.
  for (const settlement of legacySettlements) {
    let attributableTotal = 0;
    for (const link of settlement.batches) {
      const obligation = obligations.find((row) => row.batchId === link.batchId && row.migrated);
      if (!obligation) continue;
      const applied = attributableLegacyBatchPayment(link);
      paid.set(obligation.batchId, (paid.get(obligation.batchId) ?? 0) + applied);
      attributableTotal += applied;
    }
    requiredAdjustmentByShop.set(settlement.shopId, (requiredAdjustmentByShop.get(settlement.shopId) ?? 0) + requiredOpeningAdjustment(settlement.netAmount, attributableTotal));
  }
  for (const [shopId, required] of requiredAdjustmentByShop) {
    const actual = obligations.filter((row) => row.shopId === shopId && row.migrated).reduce((sum, row) => sum + row.openingAdjustment, 0);
    if (actual !== required) throw new ApiError(409, "OS_CUTOVER_RECONCILIATION_REQUIRED", "Legacy and simplified OS opening balances differ; Superadmin approval is required", { shopId, hubId: input.hubId, requiredOpeningAdjustment: required, currentOpeningAdjustment: actual });
  }
  return obligations.map((row) => {
    const credits = returnCredits.filter((credit) => credit.batchId === row.batchId);
    const physicalReturnCredit = credits.filter((credit) => credit.kind === "PHYSICAL_RETURN").reduce((sum, credit) => sum + credit.amount, 0);
    const paidToOsCredit = credits.filter((credit) => credit.kind === "PAID_TO_OS").reduce((sum, credit) => sum + credit.amount, 0);
    const paidToOsCod = credits.filter((credit) => credit.kind === "PAID_TO_OS").reduce((sum, credit) => sum + credit.codAmount, 0);
    const paidToOsFee = credits.filter((credit) => credit.kind === "PAID_TO_OS").reduce((sum, credit) => sum + credit.feeAmount, 0);
    const postedCredit = credits.reduce((sum, credit) => sum + credit.amount, 0);
    const consumedCredit = credits.reduce((sum, credit) => sum + (consumedByCredit.get(credit.id) ?? 0), 0);
    const advancePaid = advances.get(row.batchId) ?? 0;
    const paidAmount = paid.get(row.batchId) ?? 0;
    const adjustedOriginalCod = row.originalCod + row.openingAdjustment;
    const historicalSettledAmount = row.batch.historicalOsSettlement?.amount ?? 0;
    const advanceCreditApplied = advanceCreditByBatch.get(row.batchId) ?? 0;
    const raw = adjustedOriginalCod - advancePaid - physicalReturnCredit - paidToOsCredit - paidAmount - historicalSettledAmount - advanceCreditApplied;
    const creditAvailable = Math.min(Math.max(0, postedCredit - consumedCredit), Math.max(0, -raw - consumedCredit));
    return { batchId: row.batchId, label: row.batch.label, pickupDate: row.batch.pickupDate, shop: { id: row.batch.shop.id, name: row.batch.shop.name }, hubId: row.hubId, originalCod: row.originalCod, openingAdjustment: row.openingAdjustment, adjustedOriginalCod, advancePaid, advanceCreditApplied, paymentPaid: paidAmount, historicalSettledAmount, historicallySettled: Boolean(row.batch.historicalOsSettlement), returnedCod: physicalReturnCredit, paidToOsCredit, paidToOsCod, paidToOsFee, creditAvailable, outstanding: Math.max(0, raw), migrated: row.migrated };
  });
}

export async function listOsAccounts(input: { shopId?: string; hubId?: string }, actor: Actor) {
  const hubId = await scopedHub(actor, input.hubId);
  const batches = await accountRows(prisma, { shopId: input.shopId, hubId });
  const keys = new Map(batches.map((row) => [`${row.shop.id}:${row.hubId}`, { shop: row.shop, hubId: row.hubId }]));
  const shops = [...keys.values()].map(({ shop, hubId: rowHubId }) => {
    const rows = batches.filter((row) => row.shop.id === shop.id && row.hubId === rowHubId);
    const outstanding = rows.reduce((s, r) => s + r.outstanding, 0);
    const creditAvailable = rows.reduce((s, r) => s + r.creditAvailable, 0);
    return { shop, hubId: rowHubId, originalCod: rows.reduce((s, r) => s + r.originalCod, 0), advancesPaid: rows.reduce((s, r) => s + r.advancePaid, 0), paymentsPaid: rows.reduce((s, r) => s + r.paymentPaid, 0), returnedCod: rows.reduce((s, r) => s + r.returnedCod, 0), paidToOsCredit: rows.reduce((s, r) => s + r.paidToOsCredit, 0), paidToOsCod: rows.reduce((s, r) => s + r.paidToOsCod, 0), paidToOsFee: rows.reduce((s, r) => s + r.paidToOsFee, 0), outstanding, creditAvailable, accountBalance: outstanding - creditAvailable, batches: rows };
  });
  return { shops };
}

export async function approveCutoverAdjustment(input: { shopId: string; hubId: string; adjustment: number; businessDate: string; reason: string; idempotencyKey: string }, actor: Actor) {
  const user = await accountActor(actor, true);
  if (user.role !== "SUPERADMIN") throw new ApiError(403, "FORBIDDEN", "Only Superadmin may approve an OS opening adjustment");
  const hubId = await scopedHub(actor, input.hubId, true);
  if (!Number.isInteger(input.adjustment) || input.adjustment === 0) throw new ApiError(400, "INVALID_ADJUSTMENT", "Opening adjustment must be a non-zero integer");
  return prisma.$transaction(async (tx) => {
    const replay = await tx.journalEntry.findUnique({ where: { sourceType_sourceId: { sourceType: "OS_CUTOVER_OPENING_ADJUSTMENT", sourceId: input.idempotencyKey } } });
    if (replay) return { replay: true, journalEntryId: replay.id };
    const obligation = await tx.osBatchObligation.findFirst({ where: { shopId: input.shopId, hubId, migrated: true }, orderBy: [{ batch: { pickupDate: "asc" } }, { batchId: "asc" }] });
    if (!obligation) throw new ApiError(404, "MIGRATED_OS_ACCOUNT_NOT_FOUND", "Migrated OS account was not found");
    let required = 0;
    try { await accountRows(tx, { shopId: input.shopId, hubId }); }
    catch (error) {
      if (!(error instanceof ApiError) || error.code !== "OS_CUTOVER_RECONCILIATION_REQUIRED") throw error;
      required = Number((error.details as { requiredOpeningAdjustment?: number; currentOpeningAdjustment?: number } | undefined)?.requiredOpeningAdjustment ?? 0) - Number((error.details as { currentOpeningAdjustment?: number } | undefined)?.currentOpeningAdjustment ?? 0);
    }
    if (required === 0) throw new ApiError(409, "OS_CUTOVER_ALREADY_RECONCILED", "OS account opening balance is already reconciled");
    if (input.adjustment !== required) throw new ApiError(409, "ADJUSTMENT_MISMATCH", "Opening adjustment must exactly match the reconciliation difference", { requiredOpeningAdjustment: required });
    const date = businessDay(input.businessDate); await assertCashbookOpen(tx, date, hubId);
    const updated = await tx.osBatchObligation.update({ where: { id: obligation.id }, data: { openingAdjustment: { increment: input.adjustment }, adjustmentReason: input.reason.trim(), adjustmentApprovedBy: actor.id, adjustmentApprovedAt: new Date() } });
    const journal = await tx.journalEntry.create({ data: { sourceType: "OS_CUTOVER_OPENING_ADJUSTMENT", sourceId: input.idempotencyKey, hubId, businessDate: date, description: `Approved OS opening adjustment for ${input.shopId}: ${input.reason.trim()}`, lines: { create: buildCutoverAdjustmentLines(input.adjustment) } } });
    return { replay: false, shopId: input.shopId, hubId, requiredOpeningAdjustment: input.adjustment, obligation: updated, journalEntryId: journal.id };
  }, { isolationLevel: "Serializable" });
}

function splitTotal(wallets: WalletSplit) { return wallets.cash + wallets.kbzPay + wallets.wavePay; }
function paymentHash(input: PaymentInput, hubId: string) {
  return createHash("sha256").update(JSON.stringify({ shopId: input.shopId, hubId, batchIds: [...input.batchIds].sort(), businessDate: input.businessDate.slice(0, 10), wallets: input.wallets, note: input.note.trim(), reference: input.reference?.trim() || null, replacesId: input.replacesId ?? null })).digest("hex");
}

async function createPayment(tx: Prisma.TransactionClient, input: PaymentInput, actor: Actor, hubId: string) {
  const hash = paymentHash(input, hubId);
  const existing = await tx.osAccountPayment.findUnique({ where: { idempotencyKey: input.idempotencyKey }, include: { wallets: true, allocations: true, creditAllocations: true } });
  if (existing) {
    if (existing.requestHash !== hash) throw new ApiError(409, "IDEMPOTENCY_CONFLICT", "Idempotency key was already used for a different OS payment");
    return existing;
  }
  const amount = splitTotal(input.wallets);
  if (!Object.values(input.wallets).every((value) => Number.isInteger(value) && value >= 0)) throw new ApiError(400, "INVALID_PAYMENT", "Wallet amounts must be non-negative integers");
  const batchIds = [...new Set(input.batchIds)];
  if (!batchIds.length || batchIds.length !== input.batchIds.length) throw new ApiError(400, "INVALID_BATCHES", "Select unique batches");
  const rows = (await accountRows(tx, { shopId: input.shopId, hubId })).filter((row) => batchIds.includes(row.batchId)).sort((a, b) => new Date(a.pickupDate).getTime() - new Date(b.pickupDate).getTime());
  if (rows.length !== batchIds.length || rows.some((row) => row.shop.id !== input.shopId || row.hubId !== hubId)) throw new ApiError(403, "PAYMENT_SCOPE_MISMATCH", "Every batch must belong to the selected OS and hub");
  const payable = rows.reduce((sum, row) => sum + row.outstanding, 0);
  const allRows = await accountRows(tx, { shopId: input.shopId, hubId });
  const creditAvailable = allRows.reduce((sum, row) => sum + row.creditAvailable, 0);
  const creditApplied = Math.min(creditAvailable, payable);
  if (amount <= 0 && creditApplied <= 0) throw new ApiError(400, "INVALID_PAYMENT", "Enter a wallet payment or apply available OS credit");
  if (amount > Math.max(0, payable - creditApplied)) throw new ApiError(409, "PAYMENT_EXCEEDS_PAYABLE", "Wallet payment exceeds the selected outstanding amount after OS credit");
  const date = businessDay(input.businessDate);
  await assertCashbookOpen(tx, date, hubId);
  let remaining = amount + creditApplied;
  const allocations: Array<{ batchId: string; amount: number }> = [];
  for (const row of rows) { const allocated = Math.min(row.outstanding, remaining); if (allocated > 0) allocations.push({ batchId: row.batchId, amount: allocated }); remaining -= allocated; }
  const creditRows = await tx.osReturnCredit.findMany({ where: { shopId: input.shopId, hubId, status: "POSTED" }, include: { allocations: { where: { payment: { status: "POSTED" } } } }, orderBy: [{ businessDate: "asc" }, { id: "asc" }] });
  const eligibleByBatch = new Map(allRows.map((row) => [row.batchId, row.creditAvailable]));
  const consumedEligibleByBatch = new Map<string, number>();
  let creditRemaining = creditApplied;
  const creditAllocations: Array<{ creditId: string; amount: number }> = [];
  for (const credit of creditRows) {
    const batchAllowance = Math.max(0, (eligibleByBatch.get(credit.batchId) ?? 0) - (consumedEligibleByBatch.get(credit.batchId) ?? 0));
    const available = Math.min(batchAllowance, Math.max(0, credit.amount - credit.allocations.reduce((sum, row) => sum + row.amount, 0)));
    const used = Math.min(available, creditRemaining);
    if (used > 0) { creditAllocations.push({ creditId: credit.id, amount: used }); consumedEligibleByBatch.set(credit.batchId, (consumedEligibleByBatch.get(credit.batchId) ?? 0) + used); }
    creditRemaining -= used; if (!creditRemaining) break;
  }
  if (creditRemaining !== 0) throw new ApiError(409, "OS_CREDIT_CONFLICT", "Available OS credit changed; refresh and retry");
  const paymentId = randomUUID();
  const walletLines = Object.entries(input.wallets).filter(([, value]) => value > 0).map(([wallet, value]) => ({ account: walletAccounts[wallet as keyof WalletSplit], debit: 0, credit: value }));
  const journalLines = amount > 0
    ? [{ account: "OS_COD_PAYABLE", debit: amount, credit: 0 }, ...walletLines]
    : [{ account: "OS_CREDIT_ALLOCATION_MEMO", debit: creditApplied, credit: 0 }, { account: "OS_CREDIT_ALLOCATION_MEMO", debit: 0, credit: creditApplied }];
  const journal = await tx.journalEntry.create({ data: { sourceType: amount > 0 ? "OS_ACCOUNT_PAYMENT" : "OS_ACCOUNT_CREDIT_APPLICATION", sourceId: paymentId, hubId, businessDate: date, description: `OS payment: ${input.note.trim()}`, lines: { create: journalLines } } });
  return tx.osAccountPayment.create({ data: { id: paymentId, shopId: input.shopId, hubId, businessDate: date, note: input.note.trim(), reference: input.reference?.trim() || null, idempotencyKey: input.idempotencyKey, requestHash: hash, postedBy: actor.id, journalEntryId: journal.id, creditApplied, replacesId: input.replacesId, wallets: { create: Object.entries(input.wallets).filter(([, value]) => value > 0).map(([wallet, value]) => ({ wallet, amount: value })) }, allocations: { create: allocations }, creditAllocations: { create: creditAllocations } }, include: { wallets: true, allocations: true, creditAllocations: true } });
}

export async function postOsPayment(input: PaymentInput, actor: Actor) {
  const hubId = await scopedHub(actor, input.hubId, true);
  // A serialization loser must reread balances and the idempotency record in a fresh transaction.
  for (let attempt = 0; ; attempt++) {
    try { return await prisma.$transaction((tx) => createPayment(tx, input, actor, hubId), { isolationLevel: "Serializable" }); }
    catch (error) {
      if (!(typeof error === "object" && error !== null && "code" in error && error.code === "P2034")) throw error;
      if (attempt >= 2) throw new ApiError(409, "PAYMENT_CONFLICT", "Another payment changed this account; retry with the same payment reference");
    }
  }
}

async function voidPayment(tx: Prisma.TransactionClient, input: { id: string; businessDate: string; reason: string; idempotencyKey: string }, actor: Actor, hubId: string) {
  const payment = await tx.osAccountPayment.findFirst({ where: { id: input.id, hubId }, include: { wallets: true, allocations: true, creditAllocations: true } });
  if (!payment) throw new ApiError(404, "PAYMENT_NOT_FOUND", "OS payment not found");
  if (payment.status === "VOIDED") {
    if (payment.voidIdempotencyKey !== input.idempotencyKey) throw new ApiError(409, "PAYMENT_ALREADY_VOIDED", "OS payment was already voided by another request");
    const priorVoid = await tx.journalEntry.findUnique({ where: { sourceType_sourceId: { sourceType: "OS_ACCOUNT_PAYMENT_VOID", sourceId: input.idempotencyKey } }, select: { businessDate: true, description: true } });
    if (!priorVoid || priorVoid.businessDate.getTime() !== businessDay(input.businessDate).getTime() || priorVoid.description !== `Void OS payment: ${input.reason.trim()}`) throw new ApiError(409, "IDEMPOTENCY_CONFLICT", "Idempotency key was already used for a different OS payment void");
    return payment;
  }
  const date = businessDay(input.businessDate); await assertCashbookOpen(tx, date, payment.hubId);
  const original = await tx.journalEntry.findUniqueOrThrow({ where: { id: payment.journalEntryId }, include: { lines: true } });
  await tx.journalEntry.create({ data: { sourceType: "OS_ACCOUNT_PAYMENT_VOID", sourceId: input.idempotencyKey, hubId: payment.hubId, businessDate: date, description: `Void OS payment: ${input.reason.trim()}`, lines: original.lines.length ? { create: original.lines.map((line) => ({ account: line.account, debit: line.credit, credit: line.debit })) } : undefined } });
  return tx.osAccountPayment.update({ where: { id: payment.id }, data: { status: "VOIDED", voidedAt: new Date(), voidedBy: actor.id, voidReason: input.reason.trim(), voidIdempotencyKey: input.idempotencyKey }, include: { wallets: true, allocations: true, creditAllocations: true } });
}

export async function voidOsPayment(input: { id: string; hubId?: string; businessDate: string; reason: string; idempotencyKey: string }, actor: Actor) {
  const hubId = await scopedHub(actor, input.hubId, true);
  return prisma.$transaction((tx) => voidPayment(tx, input, actor, hubId), { isolationLevel: "Serializable" });
}

export async function replaceOsPayment(input: { id: string; hubId?: string; businessDate: string; reason: string; idempotencyKey: string; replacement: Omit<PaymentInput, "replacesId"> }, actor: Actor) {
  const hubId = await scopedHub(actor, input.hubId ?? input.replacement.hubId, true);
  return prisma.$transaction(async (tx) => {
    const original = await tx.osAccountPayment.findFirst({ where: { id: input.id, hubId } });
    if (!original) throw new ApiError(404, "PAYMENT_NOT_FOUND", "OS payment not found");
    const priorReplacement = await tx.osAccountPayment.findFirst({ where: { replacesId: original.id, idempotencyKey: input.replacement.idempotencyKey }, include: { wallets: true, allocations: true, creditAllocations: true } });
    if (priorReplacement) {
      if (priorReplacement.requestHash !== paymentHash({ ...input.replacement, hubId, replacesId: input.id }, hubId)) {
        throw new ApiError(409, "IDEMPOTENCY_CONFLICT", "Idempotency key was already used for a different OS payment replacement");
      }
      await voidPayment(tx, input, actor, hubId);
      return priorReplacement;
    }
    await voidPayment(tx, input, actor, hubId);
    const replacement = await createPayment(tx, { ...input.replacement, hubId, replacesId: input.id }, actor, hubId);
    await tx.osAccountPayment.update({ where: { id: input.id }, data: { replacedById: replacement.id } });
    return replacement;
  }, { isolationLevel: "Serializable" });
}

export async function osAccountHistory(shopId: string, input: { hubId?: string }, actor: Actor) {
  const hubId = await scopedHub(actor, input.hubId);
  const [account, payments, returns, legacySettlements, historicalSettlements] = await Promise.all([
    listOsAccounts({ shopId, hubId }, actor),
    prisma.osAccountPayment.findMany({ where: { shopId, hubId }, include: { wallets: true, allocations: true, creditAllocations: true }, orderBy: [{ businessDate: "desc" }, { createdAt: "desc" }] }),
    prisma.osReturnCredit.findMany({ where: { shopId, hubId }, include: { allocations: { where: { payment: { status: "POSTED" } } } }, orderBy: { businessDate: "desc" } }),
    prisma.osSettlement.findMany({ where: { shopId, hubId }, include: { batches: true }, orderBy: { businessDate: "desc" } }),
    prisma.osHistoricalSettlement.findMany({ where: { batch: { shopId, hubId } }, orderBy: { createdAt: "desc" } }),
  ]);
  return { account: account.shops[0] ?? null, payments, returns, legacySettlements, historicalSettlements };
}
