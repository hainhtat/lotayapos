import { randomUUID } from "node:crypto";
import { prisma } from "../src/config/database.js";
import { bulkCreateParcels, createBatch, finalizeBatch, getBatchDetail, postPickupAdvances } from "../src/services/operations.service.js";
import { accountRows, postOsPayment, voidOsPayment } from "../src/services/os-account.service.js";
import { updateParcel, updateStatus } from "../src/services/parcel.service.js";
import { receiveOsReturn } from "../src/services/finance/os-returns.js";
import { previewOsSettlement } from "../src/services/finance/os-settlements.js";
import { reverseJournalEntry } from "../src/services/ledger.service.js";
import { confirmPaidToOsReceipt } from "../src/services/paid-to-os-confirmation.service.js";
import { getOsStatementReport } from "../src/services/reports.service.js";

describe("automatic batch advance recording", () => {
  const suffix = randomUUID();
  let hubId: string;
  let shopId: string;
  let accountingShopId: string;
  let paidToOsShopId: string;
  let excessReturnShopId: string;
  let townshipId: string;
  let regionId: string;
  let districtId: string;
  let admin: { id: string; role: string };
  let dispatcher: { id: string; role: string };
  let operationsManager: { id: string; role: string };
  let riderUserId: string;
  let riderId: string;
  const partialReasonCode = `AUTO_PARTIAL_${suffix}`.toUpperCase();
  beforeAll(async () => {
    hubId = (await prisma.hub.create({ data: { name: `Auto advance ${suffix}` } })).id;
    shopId = (await prisma.onlineShop.create({ data: { name: `Auto advance ${suffix}` } })).id;
    accountingShopId = (await prisma.onlineShop.create({ data: { name: `Auto accounting ${suffix}` } })).id;
    paidToOsShopId = (await prisma.onlineShop.create({ data: { name: `Auto paid-to-OS ${suffix}` } })).id;
    excessReturnShopId = (await prisma.onlineShop.create({ data: { name: `Auto excess return ${suffix}` } })).id;
    admin = await prisma.user.create({ data: { name: "Auto advance admin", email: `auto-admin-${suffix}@test.invalid`, passwordHash: "test-only", role: "SUPERADMIN", hubId } });
    dispatcher = await prisma.user.create({ data: { name: "Auto advance dispatcher", email: `auto-dispatcher-${suffix}@test.invalid`, passwordHash: "test-only", role: "DISPATCHER", hubId } });
    operationsManager = await prisma.user.create({ data: { name: "Auto advance operations", email: `auto-operations-${suffix}@test.invalid`, passwordHash: "test-only", role: "OPERATIONS_MANAGER", hubId } });
    const riderUser = await prisma.user.create({ data: { name: "Auto advance rider", email: `auto-rider-${suffix}@test.invalid`, passwordHash: "test-only", role: "RIDER", hubId } });
    riderUserId = riderUser.id;
    riderId = (await prisma.rider.create({ data: { userId: riderUserId, hubId, payModel: "PERCENTAGE", commissionRateBps: 0 } })).id;
    await prisma.reasonCode.create({ data: { code: partialReasonCode, labelEn: "Auto test partial", labelMy: "စမ်းသပ်", outcome: "PARTIAL", noteRequired: false } });
    regionId = (await prisma.regionState.create({ data: { code: `R-${suffix}`, nameEn: "Region", nameMy: "" } })).id;
    districtId = (await prisma.district.create({ data: { code: `D-${suffix}`, nameEn: "District", nameMy: "", regionStateId: regionId } })).id;
    townshipId = (await prisma.township.create({ data: { code: `T-${suffix}`, nameEn: "Township", districtId, deliveryFee: 1000 } })).id;
  });
  afterAll(async () => {
    const shopIds = [shopId, accountingShopId, paidToOsShopId, excessReturnShopId];
    const batchIds = (await prisma.batch.findMany({ where: { shopId: { in: shopIds } }, select: { id: true } })).map(row => row.id);
    const parcelIds = (await prisma.parcel.findMany({ where: { batchId: { in: batchIds } }, select: { id: true } })).map(row => row.id);
    await prisma.alert.deleteMany({ where: { parcelId: { in: parcelIds } } });
    await prisma.statusHistory.deleteMany({ where: { parcelId: { in: parcelIds } } });
    await prisma.deliveryWay.deleteMany({ where: { parcelId: { in: parcelIds } } });
    await prisma.riderReceivableRecognition.deleteMany({ where: { riderId: riderId } });
    const payments = await prisma.osAccountPayment.findMany({ where: { shopId: { in: shopIds } }, select: { id: true } });
    const paymentIds = payments.map(row => row.id);
    await prisma.osCreditAllocation.deleteMany({ where: { paymentId: { in: paymentIds } } });
    await prisma.osPaymentAllocation.deleteMany({ where: { paymentId: { in: paymentIds } } });
    await prisma.osPaymentWallet.deleteMany({ where: { paymentId: { in: paymentIds } } });
    await prisma.osAccountPayment.deleteMany({ where: { id: { in: paymentIds } } });
    await prisma.osAdvanceCreditAllocation.deleteMany({ where: { batchId: { in: batchIds } } });
    await prisma.osCreditAllocation.deleteMany({ where: { credit: { shopId: { in: shopIds } } } });
    await prisma.osReturnCredit.deleteMany({ where: { shopId: { in: shopIds } } });
    await prisma.parcelFieldAudit.deleteMany({ where: { parcel: { batchId: { in: batchIds } } } });
    await prisma.parcel.deleteMany({ where: { batchId: { in: batchIds } } });
    await prisma.osBatchObligation.deleteMany({ where: { batchId: { in: batchIds } } });
    await prisma.journalLine.deleteMany({ where: { entry: { hubId } } });
    await prisma.journalEntry.deleteMany({ where: { hubId } });
    await prisma.batch.deleteMany({ where: { shopId: { in: shopIds } } });
    await prisma.reasonCode.deleteMany({ where: { code: partialReasonCode } });
    await prisma.township.delete({ where: { id: townshipId } });
    await prisma.district.delete({ where: { id: districtId } });
    await prisma.regionState.delete({ where: { id: regionId } });
    await prisma.user.deleteMany({ where: { id: { in: [admin.id, dispatcher.id, operationsManager.id] } } });
    await prisma.rider.deleteMany({ where: { id: riderId } });
    await prisma.user.delete({ where: { id: riderUserId } });
    await prisma.onlineShop.deleteMany({ where: { id: { in: shopIds } } });
    await prisma.cashbookDay.deleteMany({ where: { hubId } });
    await prisma.hub.delete({ where: { id: hubId } });
  });
  const input = () => ({ shopId, hubId, pickupDate: "2037-01-01", batchName: "Automatic advance", advancePaid: 1000000, wallets: { cash: 400000, kbzPay: 350000, wavePay: 250000 }, idempotencyKey: `auto-${suffix}` });
  test("save records split wallets once; retry replays and changed retry conflicts", async () => {
    const batch = await createBatch(input(), admin);
    expect(batch.automaticAccounting).toBe(true);
    expect(batch.compensationEngine).toBe("LEGACY");
    await expect(prisma.compensationEngineActivation.findUnique({ where: { id: "global" } })).resolves.toMatchObject({ active: false });
    expect((await createBatch(input(), admin)).id).toBe(batch.id);
    await expect(createBatch({ ...input(), batchName: "Changed" }, admin)).rejects.toMatchObject({ code: "IDEMPOTENCY_CONFLICT" });
    const entries = await prisma.journalEntry.findMany({ where: { sourceType: "BATCH_PICKUP_ADVANCE", sourceId: batch.id }, include: { lines: true } });
    expect(entries).toHaveLength(1);
    expect(entries[0]!.lines.reduce((sum, line) => sum + line.debit - line.credit, 0)).toBe(0);
    expect(entries[0]!.lines.filter(line => line.account.startsWith("WALLET_")).map(line => line.credit).sort()).toEqual([250000, 350000, 400000]);
    const parcel = { customerName: "Customer", address: "Address", townshipId, codAmount: 2000000 };
    const saved = await bulkCreateParcels(batch.id, { parcels: [parcel] }, dispatcher);
    expect(await prisma.osBatchObligation.findUnique({ where: { batchId: batch.id } })).toBeNull();
    expect(await getBatchDetail(batch.id, dispatcher)).toMatchObject({
      totalCod: 2_000_000,
      advancePayments: [{ businessDate: new Date("2037-01-01"), recordedBy: "Auto advance admin", wallets: { cash: 400_000, kbzPay: 350_000, wavePay: 250_000 } }],
      availableOsCredit: 0,
      expectedOsCreditApplied: 0,
      expectedOutstanding: 1_000_000,
      expectedCarryForwardCredit: 0,
    });
    const finalized = await finalizeBatch(batch.id, dispatcher);
    expect(finalized).toMatchObject({ totalCod: 2_000_000, advancePaid: 1_000_000, outstanding: 1_000_000, carryForwardCredit: 0 });
    await expect(prisma.batch.findUniqueOrThrow({ where: { id: batch.id }, select: { compensationEngine: true } }))
      .resolves.toEqual({ compensationEngine: "LEGACY" });
    await expect(previewOsSettlement({ shopId, hubId, batchIds: [batch.id] }, admin)).rejects.toMatchObject({ code: "OS_ACCOUNT_CUTOVER" });
    await expect(bulkCreateParcels(batch.id, { parcels: [{ ...parcel, codAmount: 500000 }] }, dispatcher)).rejects.toMatchObject({ code: "BATCH_FINALIZED" });
    expect((await prisma.osBatchObligation.findUniqueOrThrow({ where: { batchId: batch.id } })).originalCod).toBe(2000000);
    const lines = await prisma.journalLine.findMany({ where: { entry: { hubId } } });
    expect(lines.reduce((sum, line) => sum + line.debit - line.credit, 0)).toBe(0);
    expect(lines.filter(line => line.account === "OS_COD_PAYABLE").reduce((sum, line) => sum + line.credit - line.debit, 0)).toBe(1000000);
    await expect(updateParcel(saved[0]!.id, { codAmount: 1900000 }, dispatcher)).rejects.toMatchObject({ code: "BATCH_FINALIZED" });
    await expect(updateParcel(saved[0]!.id, { deliveryFee: 2000 }, dispatcher)).rejects.toMatchObject({ code: "BATCH_FINALIZED" });
    await expect(updateParcel(saved[0]!.id, { townshipId }, dispatcher)).rejects.toMatchObject({ code: "BATCH_FINALIZED" });
  });
  test("rejects unauthorized or invalid money before creating any batch", async () => {
    await expect(createBatch({ ...input(), pickupDate: "2037-01-02", idempotencyKey: `unauthorized-${suffix}` }, dispatcher)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(createBatch({ ...input(), wallets: { cash: 1, kbzPay: 0, wavePay: 0 }, idempotencyKey: `invalid-wallet-${suffix}` }, admin)).rejects.toMatchObject({ code: "INVALID_WALLET_SPLIT" });
    expect(await prisma.batch.count({ where: { shopId } })).toBe(1);
  });
  test("allows an Operations Manager to create a split-wallet advance", async () => {
    const batch = await createBatch({ ...input(), pickupDate: "2037-01-05", idempotencyKey: `operations-${suffix}` }, operationsManager);
    expect(batch.advancePaid).toBe(1_000_000);
    expect(await prisma.journalEntry.count({ where: { sourceType: "BATCH_PICKUP_ADVANCE", sourceId: batch.id } })).toBe(1);
  });
  test("defers OS credit until finalization and applies only the finalized COD need", async () => {
    const sourceBatch = await prisma.batch.create({ data: {
      shopId, hubId, pickupDate: new Date("2037-01-31T00:00:00.000Z"), label: "Credit source", advancePaid: 100_000,
      automaticAccounting: true, finalizedAt: new Date("2037-01-31T00:00:00.000Z"),
    } });
    await prisma.osBatchObligation.create({ data: { batchId: sourceBatch.id, shopId, hubId, originalCod: 100_000 } });
    const advanceJournal = await prisma.journalEntry.create({ data: {
      sourceType: "BATCH_PICKUP_ADVANCE", sourceId: sourceBatch.id, hubId, businessDate: sourceBatch.pickupDate, description: "Credit fixture advance",
      lines: { create: [{ account: "OS_COD_PAYABLE", debit: 100_000, credit: 0 }, { account: "WALLET_CASH", debit: 0, credit: 100_000 }] },
    } });
    const returnJournal = await prisma.journalEntry.create({ data: {
      sourceType: "OS_PHYSICAL_RETURN_CREDIT", sourceId: `credit-fixture-${suffix}`, hubId, businessDate: sourceBatch.pickupDate, description: "Credit fixture return",
      lines: { create: [{ account: "OS_COD_PAYABLE", debit: 100_000, credit: 0 }, { account: "OS_BATCH_COD_CLEARING", debit: 0, credit: 100_000 }] },
    } });
    await prisma.osReturnCredit.create({ data: {
      parcelId: `credit-fixture-parcel-${suffix}`, batchId: sourceBatch.id, shopId, hubId, amount: 100_000, codAmount: 100_000, feeAmount: 0,
      kind: "PHYSICAL_RETURN", businessDate: sourceBatch.pickupDate, idempotencyKey: `credit-fixture-${suffix}`, postedBy: admin.id, journalEntryId: returnJournal.id,
    } });
    expect((await prisma.journalEntry.findUniqueOrThrow({ where: { id: advanceJournal.id }, include: { lines: true } })).lines).toHaveLength(2);

    const target = await createBatch({
      ...input(), pickupDate: "2037-02-01", advancePaid: 20_000, wallets: { cash: 20_000, kbzPay: 0, wavePay: 0 }, idempotencyKey: `credit-full-${suffix}`,
    }, operationsManager);
    expect(target).toMatchObject({ advancePaid: 20_000, walletAdvance: 20_000, osCreditApplied: 0 });
    expect(await prisma.osAdvanceCreditAllocation.count({ where: { batchId: target.id } })).toBe(0);
    await bulkCreateParcels(target.id, { parcels: [{ customerName: "Credit target", address: "Address", townshipId, codAmount: 80_000 }] }, dispatcher);
    const result = await finalizeBatch(target.id, dispatcher);
    expect(result).toMatchObject({ totalCod: 80_000, advancePaid: 20_000, osCreditApplied: 60_000, outstanding: 0, carryForwardCredit: 0 });
    expect(await prisma.osAdvanceCreditAllocation.findMany({ where: { batchId: target.id }, select: { amount: true } })).toEqual([{ amount: 60_000 }]);
  });
  test("creates reusable carry-forward credit when actual advance exceeds finalized COD", async () => {
    const batch = await createBatch({
      ...input(), pickupDate: "2037-02-03", advancePaid: 120_000, wallets: { cash: 120_000, kbzPay: 0, wavePay: 0 }, idempotencyKey: `over-advance-${suffix}`,
    }, admin);
    await bulkCreateParcels(batch.id, { parcels: [{ customerName: "Over advance", address: "Address", townshipId, codAmount: 100_000 }] }, dispatcher);
    await expect(Promise.all([finalizeBatch(batch.id, dispatcher), finalizeBatch(batch.id, dispatcher)])).resolves.toEqual(expect.arrayContaining([
      expect.objectContaining({ carryForwardCredit: 20_000, outstanding: 0 }),
      expect.objectContaining({ carryForwardCredit: 20_000, outstanding: 0 }),
    ]));
    const rows = await accountRows(prisma, { shopId, hubId });
    const row = rows.find(item => item.batchId === batch.id)!;
    expect(row).toMatchObject({ originalCod: 100_000, advancePaid: 120_000, returnedCod: 0, outstanding: 0 });
    expect(row.advancePaid - row.originalCod).toBe(20_000);
    expect(await prisma.osReturnCredit.count({ where: { batchId: batch.id, kind: "BATCH_OVER_ADVANCE" } })).toBe(1);
  });
  test("trims a legacy draft's preallocated credit to finalized COD need", async () => {
    const source = await prisma.osReturnCredit.findFirstOrThrow({ where: { shopId, hubId, status: "POSTED" }, orderBy: { createdAt: "asc" } });
    const batch = await createBatch({ ...input(), shopId: accountingShopId, pickupDate: "2037-02-04", batchName: "Legacy preallocated draft", advancePaid: 20_000, wallets: { cash: 20_000, kbzPay: 0, wavePay: 0 }, idempotencyKey: `legacy-preallocated-${suffix}` }, admin);
    await prisma.osAdvanceCreditAllocation.create({ data: { batchId: batch.id, creditId: source.id, amount: 40_000 } });
    await bulkCreateParcels(batch.id, { parcels: [{ customerName: "Legacy", address: "Address", townshipId, codAmount: 50_000 }] }, dispatcher);
    const result = await finalizeBatch(batch.id, dispatcher);
    expect(result).toMatchObject({ totalCod: 50_000, advancePaid: 20_000, osCreditApplied: 30_000, outstanding: 0 });
    expect((await prisma.osAdvanceCreditAllocation.aggregate({ where: { batchId: batch.id }, _sum: { amount: true } }))._sum.amount).toBe(30_000);
  });
  test("zero advance permits operations recording without wallet mutation", async () => {
    const batch = await createBatch({ shopId, pickupDate: "2037-01-03", batchName: "Unpaid pickup", advancePaid: 0 }, dispatcher);
    expect(await prisma.journalEntry.count({ where: { sourceId: batch.id } })).toBe(0);
  });
  test("closed pickup date rolls back both batch and wallet movement", async () => {
    await prisma.cashbookDay.create({ data: { hubId, businessDate: new Date("2037-01-04"), closedAt: new Date(), closedBy: admin.id } });
    await expect(createBatch({ ...input(), pickupDate: "2037-01-04", idempotencyKey: `closed-${suffix}` }, admin)).rejects.toMatchObject({ code: "DAY_CLOSED" });
    expect(await prisma.batch.count({ where: { shopId, pickupDate: new Date("2037-01-04") } })).toBe(0);
  });
  test("closed pickup date rolls back automatic batch finalization and its obligation", async () => {
    const pickupDate = new Date("2037-01-06");
    const batch = await createBatch({ shopId, pickupDate: "2037-01-06", batchName: "Draft closed before finalization", advancePaid: 0 }, dispatcher);
    await bulkCreateParcels(batch.id, { parcels: [{ customerName: "Closed-day customer", address: "Address", townshipId, codAmount: 75_000 }] }, dispatcher);
    await prisma.cashbookDay.create({ data: { hubId, businessDate: pickupDate, closedAt: new Date(), closedBy: admin.id } });

    await expect(finalizeBatch(batch.id, dispatcher)).rejects.toMatchObject({ code: "DAY_CLOSED", status: 409 });
    await expect(prisma.batch.findUniqueOrThrow({ where: { id: batch.id }, select: { finalizedAt: true } })).resolves.toEqual({ finalizedAt: null });
    await expect(prisma.osBatchObligation.findUnique({ where: { batchId: batch.id } })).resolves.toBeNull();
    await expect(prisma.journalEntry.count({ where: { sourceType: "OS_BATCH_OBLIGATION", sourceId: batch.id } })).resolves.toBe(0);
  });

  test("keeps batch advance, Partial and full-return credits, carry-forward, and payment reversal in one batch ledger", async () => {
    const partialBatch = await createBatch({ ...input(), shopId: accountingShopId, pickupDate: "2037-03-01", advancePaid: 20000, wallets: { cash: 20000, kbzPay: 0, wavePay: 0 }, idempotencyKey: `partial-batch-${suffix}` }, admin);
    const [partialParcel] = await bulkCreateParcels(partialBatch.id, { parcels: [{ customerName: "Partial return", address: "Address", townshipId, codAmount: 70000 }] }, dispatcher);
    await prisma.parcel.update({ where: { id: partialParcel!.id }, data: { status: "OUT_FOR_DELIVERY", riderId } });
    await expect(prisma.batch.findUniqueOrThrow({ where: { id: partialBatch.id }, select: { compensationEngine: true } }))
      .resolves.toEqual({ compensationEngine: "LEGACY" });
    await updateStatus(partialParcel!.id, "PARTIAL", dispatcher, partialReasonCode, undefined, 60000);
    await expect(prisma.batch.findUniqueOrThrow({ where: { id: partialBatch.id }, select: { compensationEngine: true } }))
      .resolves.toEqual({ compensationEngine: "LEGACY" });
    expect(await prisma.journalEntry.count({ where: { sourceType: "OS_PARTIAL_RETURN_ADJUSTMENT", sourceId: partialParcel!.id } })).toBe(0);
    const partialFinalized = await finalizeBatch(partialBatch.id, dispatcher);
    expect(partialFinalized).toMatchObject({ totalCod: 70000, advancePaid: 20000, outstanding: 50000 });
    const partialReturn = await receiveOsReturn({ parcelId: partialParcel!.id, businessDate: "2037-03-01", idempotencyKey: `partial-return-${suffix}` }, admin);
    expect(partialReturn.journalEntry?.lines).toEqual(expect.arrayContaining([
      expect.objectContaining({ account: "OS_COD_PAYABLE", debit: 10000, credit: 0 }),
      expect.objectContaining({ account: "OS_BATCH_COD_CLEARING", debit: 0, credit: 10000 }),
    ]));
    const partialPosition = (await accountRows(prisma, { shopId: accountingShopId, hubId })).find(row => row.batchId === partialBatch.id)!;
    expect(partialPosition).toMatchObject({ originalCod: 70000, advancePaid: 20000, returnedCod: 10000, outstanding: 40000 });

    const cancelledBatch = await createBatch({ ...input(), shopId: accountingShopId, pickupDate: "2037-03-02", advancePaid: 20000, wallets: { cash: 20000, kbzPay: 0, wavePay: 0 }, idempotencyKey: `cancelled-batch-${suffix}` }, admin);
    const [cancelledParcel] = await bulkCreateParcels(cancelledBatch.id, { parcels: [{ customerName: "Cancelled return", address: "Address", townshipId, codAmount: 70000 }] }, dispatcher);
    await prisma.parcel.update({ where: { id: cancelledParcel!.id }, data: { status: "PENDING_RETURN" } });
    await finalizeBatch(cancelledBatch.id, dispatcher);
    const cancelledReturn = await receiveOsReturn({ parcelId: cancelledParcel!.id, businessDate: "2037-03-02", idempotencyKey: `cancelled-return-${suffix}` }, admin);
    expect(cancelledReturn.journalEntry?.lines).toEqual(expect.arrayContaining([
      expect.objectContaining({ account: "OS_COD_PAYABLE", debit: 70000, credit: 0 }),
      expect.objectContaining({ account: "OS_BATCH_COD_CLEARING", debit: 0, credit: 70000 }),
    ]));
    expect((await accountRows(prisma, { shopId: accountingShopId, hubId })).find(row => row.batchId === cancelledBatch.id)).toMatchObject({ returnedCod: 70000, outstanding: 0, creditAvailable: 20000 });

    const nextBatch = await createBatch({ ...input(), shopId: accountingShopId, pickupDate: "2037-03-03", advancePaid: 0, wallets: { cash: 0, kbzPay: 0, wavePay: 0 }, idempotencyKey: `next-batch-${suffix}` }, admin);
    await bulkCreateParcels(nextBatch.id, { parcels: [{ customerName: "Next pickup", address: "Address", townshipId, codAmount: 100000 }] }, dispatcher);
    const nextFinalized = await finalizeBatch(nextBatch.id, dispatcher);
    expect(nextFinalized).toMatchObject({ totalCod: 100000, osCreditApplied: 20000, outstanding: 80000 });

    const payment = await postOsPayment({ shopId: accountingShopId, hubId, batchIds: [nextBatch.id], businessDate: "2037-03-04", wallets: { cash: 80000, kbzPay: 0, wavePay: 0 }, note: "Settle next batch", idempotencyKey: `next-payment-${suffix}` }, admin);
    expect((await accountRows(prisma, { shopId: accountingShopId, hubId })).find(row => row.batchId === nextBatch.id)?.outstanding).toBe(0);
    await voidOsPayment({ id: payment.id, hubId, businessDate: "2037-03-04", reason: "Repost test", idempotencyKey: `next-payment-void-${suffix}` }, admin);
    expect((await accountRows(prisma, { shopId: accountingShopId, hubId })).find(row => row.batchId === nextBatch.id)?.outstanding).toBe(80000);
  });

  test("classifies Paid-to-OS credits separately and reports COD and fee components", async () => {
    const batch = await createBatch({ ...input(), shopId: paidToOsShopId, pickupDate: "2037-03-06", advancePaid: 0, wallets: { cash: 0, kbzPay: 0, wavePay: 0 }, idempotencyKey: `paid-os-${suffix}` }, admin);
    const [parcel] = await bulkCreateParcels(batch.id, { parcels: [{ customerName: "Paid to OS", address: "Address", townshipId, codAmount: 50000 }] }, dispatcher);
    await prisma.parcel.update({ where: { id: parcel!.id }, data: { status: "DELIVERED", collectionMode: "PAID_BY_OS", paidToOsFeeIncluded: true } });
    await finalizeBatch(batch.id, dispatcher);
    await confirmPaidToOsReceipt(parcel!.id, { businessDate: "2037-03-06", idempotencyKey: `paid-os-credit-${suffix}` }, admin);

    const row = (await accountRows(prisma, { shopId: paidToOsShopId, hubId })).find(item => item.batchId === batch.id)!;
    expect(row).toMatchObject({ returnedCod: 0, paidToOsCredit: 51000, paidToOsCod: 50000, paidToOsFee: 1000, outstanding: 0, creditAvailable: 1000 });
    const journals = await prisma.journalEntry.findMany({ where: { hubId, sourceId: { in: [batch.id, parcel!.id] }, sourceType: { in: ["OS_BATCH_OBLIGATION", "OS_PAID_TO_OS_CREDIT"] } }, include: { lines: true } });
    const ledgerPayable = journals.flatMap(entry => entry.lines).filter(line => line.account === "OS_COD_PAYABLE").reduce((sum, line) => sum + line.credit - line.debit, 0);
    expect(row.outstanding - row.creditAvailable).toBe(ledgerPayable);
    const report = await getOsStatementReport({ from: "2037-03-06", to: "2037-03-06", shopId: paidToOsShopId, hubId }, admin);
    expect(report.totals).toMatchObject({ returnedCod: 0, paidToOsCredit: 51000, paidToOsCod: 50000, paidToOsFee: 1000, accountBalance: -1000 });
    expect(report.accountBatches).toEqual(expect.arrayContaining([expect.objectContaining({ batchId: batch.id, returnedCod: 0, paidToOsCredit: 51000 })]));
  });

  test("caps excess physical return credit and carries only the available amount to another batch", async () => {
    const source = await createBatch({ ...input(), shopId: excessReturnShopId, pickupDate: "2037-03-07", advancePaid: 0, wallets: { cash: 0, kbzPay: 0, wavePay: 0 }, idempotencyKey: `excess-return-source-${suffix}` }, admin);
    const [parcel] = await bulkCreateParcels(source.id, { parcels: [{ customerName: "Excess return", address: "Address", townshipId, codAmount: 20000 }] }, dispatcher);
    await prisma.parcel.update({ where: { id: parcel!.id }, data: { status: "RETURNED" } });
    await finalizeBatch(source.id, dispatcher);
    const returnJournal = await prisma.journalEntry.create({ data: {
      sourceType: "OS_FULL_COD_RETURN_CREDIT", sourceId: parcel!.id, hubId, businessDate: new Date("2037-03-07"), description: "Historical excess return fixture",
      lines: { create: [{ account: "OS_COD_PAYABLE", debit: 30000, credit: 0 }, { account: "OS_BATCH_COD_CLEARING", debit: 0, credit: 30000 }] },
    } });
    await prisma.osReturnCredit.create({ data: {
      parcelId: parcel!.id, batchId: source.id, shopId: excessReturnShopId, hubId, amount: 30000, codAmount: 30000, feeAmount: 0,
      kind: "PHYSICAL_RETURN", businessDate: new Date("2037-03-07"), idempotencyKey: `excess-return-credit-${suffix}`, postedBy: admin.id, journalEntryId: returnJournal.id,
    } });
    expect((await accountRows(prisma, { shopId: excessReturnShopId, hubId })).find(item => item.batchId === source.id)).toMatchObject({ returnedCod: 30000, outstanding: 0, creditAvailable: 10000 });

    const target = await createBatch({ ...input(), shopId: excessReturnShopId, pickupDate: "2037-03-08", advancePaid: 0, wallets: { cash: 0, kbzPay: 0, wavePay: 0 }, idempotencyKey: `excess-return-target-${suffix}` }, admin);
    await bulkCreateParcels(target.id, { parcels: [{ customerName: "Credit carry", address: "Address", townshipId, codAmount: 15000 }] }, dispatcher);
    const finalized = await finalizeBatch(target.id, dispatcher);
    expect(finalized).toMatchObject({ osCreditApplied: 10000, outstanding: 5000 });
    expect(await prisma.osAdvanceCreditAllocation.findMany({ where: { batchId: target.id }, select: { amount: true } })).toEqual([{ amount: 10000 }]);
    const rows = await accountRows(prisma, { shopId: excessReturnShopId, hubId });
    expect(rows.find(item => item.batchId === source.id)?.creditAvailable).toBe(0);
    expect(rows.find(item => item.batchId === target.id)?.outstanding).toBe(5000);

    const partialPayment = await postOsPayment({ shopId: excessReturnShopId, hubId, batchIds: [target.id], businessDate: "2037-03-09", wallets: { cash: 2000, kbzPay: 0, wavePay: 0 }, note: "Partial reconciliation payment", idempotencyKey: `partial-reconcile-${suffix}` }, admin);
    expect((await accountRows(prisma, { shopId: excessReturnShopId, hubId })).find(item => item.batchId === target.id)).toMatchObject({ paymentPaid: 2000, outstanding: 3000, creditAvailable: 0 });
    await voidOsPayment({ id: partialPayment.id, hubId, businessDate: "2037-03-09", reason: "Repost payment", idempotencyKey: `partial-reconcile-void-${suffix}` }, admin);
    expect((await accountRows(prisma, { shopId: excessReturnShopId, hubId })).find(item => item.batchId === target.id)?.outstanding).toBe(5000);
    await postOsPayment({ shopId: excessReturnShopId, hubId, batchIds: [target.id], businessDate: "2037-03-10", wallets: { cash: 5000, kbzPay: 0, wavePay: 0 }, note: "Reposted reconciliation payment", idempotencyKey: `partial-reconcile-repost-${suffix}` }, admin);
    expect((await accountRows(prisma, { shopId: excessReturnShopId, hubId })).find(item => item.batchId === target.id)).toMatchObject({ paymentPaid: 5000, outstanding: 0, creditAvailable: 0 });
  });

  test("reposts a reversed automatic advance before finalization and applies it once", async () => {
    const batch = await createBatch({ ...input(), shopId: accountingShopId, pickupDate: "2037-03-05", advancePaid: 20000, wallets: { cash: 20000, kbzPay: 0, wavePay: 0 }, idempotencyKey: `advance-reversal-${suffix}` }, admin);
    await bulkCreateParcels(batch.id, { parcels: [{ customerName: "Advance reversal", address: "Address", townshipId, codAmount: 70000 }] }, dispatcher);
    await reverseJournalEntry({ sourceType: "BATCH_PICKUP_ADVANCE", sourceId: batch.id, businessDate: "2037-03-05", reason: "Correct advance record" }, admin);
    await expect(finalizeBatch(batch.id, dispatcher)).rejects.toMatchObject({ code: "BATCH_ADVANCE_RECONCILIATION_REQUIRED" });
    expect(await prisma.batch.findUniqueOrThrow({ where: { id: batch.id }, select: { finalizedAt: true } })).toEqual({ finalizedAt: null });
    await expect(postPickupAdvances(batch.id, { fundingWallet: "CASH" }, admin)).resolves.toMatchObject({ alreadyPosted: false });
    expect((await prisma.journalEntry.findMany({ where: { sourceType: "BATCH_PICKUP_ADVANCE", sourceId: { startsWith: batch.id } } })).length).toBe(2);
    expect((await finalizeBatch(batch.id, dispatcher)).outstanding).toBe(50000);
  });
});
