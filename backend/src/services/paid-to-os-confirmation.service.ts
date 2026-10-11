import { Prisma } from "@prisma/client";
import { prisma } from "../config/database.js";
import { env } from "../config/env.js";
import { ApiError } from "../utils/api-error.js";
import { businessDateUtcBoundary } from "../utils/business-date.js";
import { assertCashbookOpen } from "./finance/cashbook-policy.js";

type Actor = { id: string; role: string };

/** A posted credit is the durable proof of OS receipt. Older credits therefore remain confirmed. */
export async function confirmPaidToOsReceipt(parcelId: string, input: { businessDate: string; idempotencyKey: string }, actor: Actor) {
  const user = await prisma.user.findUnique({ where: { id: actor.id }, select: { active: true, role: true, hubId: true } });
  if (!user?.active || user.role !== actor.role || !["SUPERADMIN", "FINANCE", "OPERATIONS_MANAGER"].includes(user.role)) {
    throw new ApiError(403, "FORBIDDEN", "You may not confirm OS receipt");
  }
  const businessDate = businessDateUtcBoundary(input.businessDate, env.hubTimezone);
  const existingKey = await prisma.osReturnCredit.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
  if (existingKey && existingKey.parcelId !== parcelId) throw new ApiError(409, "IDEMPOTENCY_CONFLICT", "Confirmation key belongs to another parcel");

  const post = async () => prisma.$transaction(async (tx) => {
    const parcel = await tx.parcel.findUnique({ where: { id: parcelId }, select: {
      id: true, trackingNumber: true, status: true, collectionMode: true, codAmount: true,
      deliveryFee: true, paidToOsFeeIncluded: true, batchId: true,
      batch: { select: { shopId: true, hubId: true } },
    } });
    if (!parcel || (user.role !== "SUPERADMIN" && parcel.batch.hubId !== user.hubId)) {
      throw new ApiError(404, "PARCEL_NOT_FOUND", "Parcel not found");
    }
    if (!parcel.batch.hubId) throw new ApiError(409, "BATCH_HUB_REQUIRED", "Batch must belong to a hub");
    if (parcel.status !== "DELIVERED" || parcel.collectionMode !== "PAID_BY_OS") {
      throw new ApiError(409, "PAID_TO_OS_NOT_PENDING", "Parcel is not a delivered Paid to OS parcel");
    }
    const existing = await tx.osReturnCredit.findUnique({ where: { parcelId }, select: { id: true, amount: true, codAmount: true, feeAmount: true, status: true } });
    if (existing) {
      if (existing.status !== "POSTED") throw new ApiError(409, "OS_CREDIT_NOT_POSTED", "This parcel has a non-posted OS credit requiring review");
      return { parcelId, creditId: existing.id, amount: existing.amount, codAmount: existing.codAmount, feeAmount: existing.feeAmount, status: "CONFIRMED" as const, alreadyConfirmed: true };
    }
    const feeAmount = parcel.paidToOsFeeIncluded ? parcel.deliveryFee ?? 0 : 0;
    const amount = parcel.codAmount + feeAmount;
    if (amount <= 0) throw new ApiError(409, "NO_OS_CREDIT", "Parcel has no amount to confirm");
    await assertCashbookOpen(tx, businessDate, parcel.batch.hubId);
    const journal = await tx.journalEntry.create({ data: {
      sourceType: "OS_PAID_TO_OS_CREDIT", sourceId: parcel.id,
      hubId: parcel.batch.hubId, businessDate,
      description: `Confirmed OS receipt for ${parcel.trackingNumber}${feeAmount ? " (includes delivery fee)" : ""}`,
      lines: { create: [
        { account: "OS_COD_PAYABLE", debit: amount, credit: 0 },
        ...(parcel.codAmount ? [{ account: "OS_BATCH_COD_CLEARING", debit: 0, credit: parcel.codAmount }] : []),
        ...(feeAmount ? [{ account: "DELIVERY_FEE_REVENUE", debit: 0, credit: feeAmount }] : []),
      ] },
    } });
    const credit = await tx.osReturnCredit.create({ data: {
      parcelId, batchId: parcel.batchId, shopId: parcel.batch.shopId, hubId: parcel.batch.hubId,
      amount, codAmount: parcel.codAmount, feeAmount, kind: "PAID_TO_OS",
      businessDate, idempotencyKey: input.idempotencyKey, postedBy: actor.id, journalEntryId: journal.id,
    } });
    return { parcelId, creditId: credit.id, amount, codAmount: parcel.codAmount, feeAmount, status: "CONFIRMED" as const, alreadyConfirmed: false };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

  try { return await post(); }
  catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const existing = await prisma.osReturnCredit.findUnique({ where: { parcelId } });
      if (existing?.status === "POSTED") return { parcelId, creditId: existing.id, amount: existing.amount, codAmount: existing.codAmount, feeAmount: existing.feeAmount, status: "CONFIRMED" as const, alreadyConfirmed: true };
      throw new ApiError(409, "IDEMPOTENCY_CONFLICT", "Confirmation was already recorded for another parcel");
    }
    throw error;
  }
}
