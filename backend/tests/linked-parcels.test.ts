import { calculateLinkedDeliveryFee, isAssignmentEligible, normalizeDeliveryAddress } from "../src/services/operations.service.js";
import { calculateLinkedDeliveryAmounts } from "../src/services/ledger.service.js";
import request from "supertest";
import { app } from "../src/app.js";
import { prisma } from "../src/config/database.js";
import { signAccessToken } from "../src/utils/jwt.js";
import { createLinkedDeliveryPricingRule, deactivateLinkedDeliveryPricingRule, listLinkedDeliveryPricingRules, resolveLinkedDeliveryPricingRule, selectLinkedDeliveryPricingRule } from "../src/services/finance/linked-delivery-pricing.js";

describe("linked parcels", () => {
  test("charges the base fee plus 1000 MMK for each additional parcel", () => {
    expect(calculateLinkedDeliveryFee(3000, 1, 1000)).toBe(3000);
    expect(calculateLinkedDeliveryFee(3000, 3, 1000)).toBe(5000);
  });

  test("rejects invalid linked fee inputs", () => {
    expect(() => calculateLinkedDeliveryFee(-1, 2, 1000)).toThrow("Linked delivery fee inputs are invalid");
    expect(() => calculateLinkedDeliveryFee(3000, 0, 1000)).toThrow("Linked delivery fee inputs are invalid");
    expect(() => calculateLinkedDeliveryFee(0, 3, 2_147_483_647)).toThrow("Linked delivery fee exceeds the supported MMK amount");
  });

  test("normalizes harmless address casing and whitespace differences", () => {
    expect(normalizeDeliveryAddress("  No. 12,   BAHAN Road ")).toBe(normalizeDeliveryAddress("no. 12, bahan road"));
  });

  test("keeps linking separate from assignment eligibility", () => {
    expect(isAssignmentEligible({ riderId: null, status: "CREATED" })).toBe(true);
  });

  test("calculates commission from the adjusted group fee", () => {
    expect(calculateLinkedDeliveryAmounts({ baseDeliveryFee: 3000, parcelCount: 3, commissionRateBps: 4000 })).toEqual({ deliveryFee: 5000, commission: 2000 });
  });

  test("does not silently resolve linked pricing when no applicable rule exists", () => {
    expect(() => selectLinkedDeliveryPricingRule([], { hubId: "missing-hub", shopIds: ["missing-shop"], at: new Date("2026-01-01T00:00:00.000Z") }))
      .toThrow("No active linked-delivery pricing rule applies to this group");
  });
});

describe("linked parcel replacement and financial unlink", () => {
  const suffix = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const hubId = `link-review-hub-${suffix}`;
  const shopId = `link-review-shop-${suffix}`;
  const dispatcherId = `link-review-dispatcher-${suffix}`;
  const financeId = `link-review-finance-${suffix}`;
  const superadminId = `link-review-superadmin-${suffix}`;
  const riderUserId = `link-review-rider-user-${suffix}`;
  const riderId = `link-review-rider-${suffix}`;
  const regionId = `link-review-region-${suffix}`;
  const districtId = `link-review-district-${suffix}`;
  const townshipId = `link-review-township-${suffix}`;
  const batchId = `link-review-batch-${suffix}`;
  const legacyBatchId = `link-review-legacy-batch-${suffix}`;
  const rollbackIds = [`link-review-rollback-a-${suffix}`, `link-review-rollback-b-${suffix}`];
  const postedIds = [`link-review-posted-a-${suffix}`, `link-review-posted-b-${suffix}`];
  const mixedIds = [`link-review-mixed-a-${suffix}`, `link-review-mixed-b-${suffix}`, `link-review-mixed-c-${suffix}`];
  const correctionIds = [`link-review-correction-a-${suffix}`, `link-review-correction-b-${suffix}`, `link-review-correction-c-${suffix}`];
  const pricingSnapshotIds = [`link-review-pricing-a-${suffix}`, `link-review-pricing-b-${suffix}`];
  const legacyPricingIds = [`link-review-legacy-pricing-a-${suffix}`, `link-review-legacy-pricing-b-${suffix}`];
  const mixedEngineIds = [`link-review-mixed-engine-legacy-${suffix}`, `link-review-mixed-engine-new-${suffix}`];
  const pricingSnapshotBatchIds = [`link-review-pricing-batch-a-${suffix}`, `link-review-pricing-batch-b-${suffix}`];
  const pricingSnapshotAddress = `Pricing snapshot ${suffix}`;
  const legacyPricingAddress = `Legacy pricing ${suffix}`;
  const mixedEngineAddress = `Mixed engine ${suffix}`;
  const createdPricingRuleIds: string[] = [];
  const token = () => signAccessToken({ sub: dispatcherId, email: `link-review-${suffix}@test.local`, role: "DISPATCHER", tokenVersion: 0 });
  const financeToken = () => signAccessToken({ sub: financeId, email: `link-finance-${suffix}@test.local`, role: "FINANCE", tokenVersion: 0 });

  beforeAll(async () => {
    await prisma.hub.create({ data: { id: hubId, name: `Link review hub ${suffix}` } });
    await prisma.onlineShop.create({ data: { id: shopId, name: `Link review shop ${suffix}` } });
    await prisma.user.createMany({ data: [
      { id: dispatcherId, name: "Link Reviewer", username: `link-review-${suffix}`, email: `link-review-${suffix}@test.local`, passwordHash: "test-only", role: "DISPATCHER", hubId },
      { id: financeId, name: "Link Finance", username: `link-finance-${suffix}`, email: `link-finance-${suffix}@test.local`, passwordHash: "test-only", role: "FINANCE", hubId },
      { id: superadminId, name: "Pricing Superadmin", username: `link-superadmin-${suffix}`, email: `link-superadmin-${suffix}@test.local`, passwordHash: "test-only", role: "SUPERADMIN", hubId: null },
      { id: riderUserId, name: "Responsible Rider", username: `link-rider-${suffix}`, email: `link-rider-${suffix}@test.local`, passwordHash: "test-only", role: "RIDER", hubId },
    ] });
    await prisma.rider.create({ data: { id: riderId, userId: riderUserId, hubId, commissionRateBps: 4000 } });
    await prisma.regionState.create({ data: { id: regionId, code: `LR-${suffix}`, nameEn: "Link Region", nameMy: "" } });
    await prisma.district.create({ data: { id: districtId, code: `LD-${suffix}`, regionStateId: regionId, nameEn: "Link District", nameMy: "" } });
    await prisma.township.create({ data: { id: townshipId, code: `LT-${suffix}`, districtId, nameEn: "Link Township", deliveryFee: 3000 } });
    await prisma.batch.create({ data: { id: batchId, shopId, hubId, label: `Link review batch ${suffix}`, pickupDate: new Date("2036-01-01T00:00:00.000Z"), compensationEngine: "NEW" } });
    await prisma.batch.create({ data: { id: legacyBatchId, shopId, hubId, label: `Link review legacy batch ${suffix}`, pickupDate: new Date("2036-01-02T00:00:00.000Z") } });
    await prisma.parcel.createMany({ data: [...rollbackIds, ...postedIds].map((id, index) => ({
      id, batchId, trackingNumber: `LINK-REVIEW-${index}-${suffix}`, customerName: `Customer ${index}`, address: index % 2 ? "Different address" : "Original address",
      codAmount: 10_000 + index * 1_000, deliveryFee: 3000, townshipId, status: "CREATED",
    })) });
    await prisma.parcel.createMany({ data: [...mixedIds, ...correctionIds].map((id, index) => ({
      id, batchId, trackingNumber: `LINK-MIXED-${index}-${suffix}`, customerName: `Mixed Customer ${index}`, address: correctionIds.includes(id) ? "Correction delivery stop" : "Mixed delivery stop",
      codAmount: (index + 1) * 10_000, deliveryFee: 3000, townshipId, status: "CREATED",
    })) });
  });

  afterAll(async () => {
    await prisma.$executeRawUnsafe(`DROP TRIGGER IF EXISTS link_review_abort_${suffix.replace(/[^a-z0-9]/gi, "_")}`);
    const parcelIds = [...rollbackIds, ...postedIds, ...mixedIds, ...correctionIds, ...pricingSnapshotIds, ...legacyPricingIds, ...mixedEngineIds];
    const pricingRuleIds = [...createdPricingRuleIds];
    await prisma.riderReceivableRecognition.deleteMany({ where: { riderId } });
    await prisma.osCreditAllocation.deleteMany({ where: { credit: { parcelId: { in: parcelIds } } } });
    await prisma.osAdvanceCreditAllocation.deleteMany({ where: { credit: { parcelId: { in: parcelIds } } } });
    await prisma.osReturnCredit.deleteMany({ where: { parcelId: { in: parcelIds } } });
    await prisma.journalLine.deleteMany({ where: { entry: { hubId } } });
    await prisma.journalEntry.deleteMany({ where: { hubId } });
    await prisma.statusHistory.deleteMany({ where: { parcelId: { in: parcelIds } } });
    await prisma.deliveryWay.deleteMany({ where: { parcelId: { in: parcelIds } } });
    await prisma.packageAssignment.deleteMany({ where: { parcelId: { in: parcelIds } } });
    await prisma.parcel.deleteMany({ where: { id: { in: parcelIds } } });
    await prisma.parcelLinkGroup.deleteMany({ where: { address: { in: ["Original address", "Different address", "Mixed delivery stop", "Correction delivery stop", pricingSnapshotAddress, legacyPricingAddress, mixedEngineAddress] } } });
    if (pricingRuleIds.length) {
      await prisma.linkedDeliveryPricingRuleAudit.deleteMany({ where: { ruleId: { in: pricingRuleIds } } });
      await prisma.linkedDeliveryPricingRule.deleteMany({ where: { id: { in: pricingRuleIds } } });
    }
    await prisma.cashbookDay.deleteMany({ where: { hubId } });
    await prisma.batch.deleteMany({ where: { id: { in: [batchId, legacyBatchId, ...pricingSnapshotBatchIds] } } });
    await prisma.township.delete({ where: { id: townshipId } });
    await prisma.district.delete({ where: { id: districtId } });
    await prisma.regionState.delete({ where: { id: regionId } });
    await prisma.rider.delete({ where: { id: riderId } });
    await prisma.user.deleteMany({ where: { id: { in: [dispatcherId, financeId, superadminId, riderUserId] } } });
    await prisma.onlineShop.delete({ where: { id: shopId } });
    await prisma.hub.delete({ where: { id: hubId } });
  });

  test("rolls back the group and prior parcel replacements when a later update fails", async () => {
    const trigger = `link_review_abort_${suffix.replace(/[^a-z0-9]/gi, "_")}`;
    await prisma.$executeRawUnsafe(`CREATE TRIGGER ${trigger} BEFORE UPDATE OF linkGroupId ON Parcel WHEN NEW.id = '${rollbackIds[1]}' BEGIN SELECT RAISE(ABORT, 'forced link failure'); END`);
    const response = await request(app).post("/api/v1/operations/parcels/link").set("Authorization", `Bearer ${token()}`).send({
      parcelIds: rollbackIds, responsibleRiderId: riderId, reason: "Consolidate this stop",
    });
    await prisma.$executeRawUnsafe(`DROP TRIGGER ${trigger}`);

    expect(response.status).toBe(500);
    expect(await prisma.parcel.findMany({ where: { id: { in: rollbackIds } }, select: { linkGroupId: true, riderId: true, status: true } })).toEqual([
      { linkGroupId: null, riderId: null, status: "CREATED" },
      { linkGroupId: null, riderId: null, status: "CREATED" },
    ]);
    expect(await prisma.packageAssignment.count({ where: { parcelId: { in: rollbackIds } } })).toBe(0);
    expect(await prisma.statusHistory.count({ where: { parcelId: { in: rollbackIds } } })).toBe(0);
  });

  test("reverses posted linked money and recreates individual recognition idempotently on unlink", async () => {
    const linked = await request(app).post("/api/v1/operations/parcels/link").set("Authorization", `Bearer ${token()}`).send({
      parcelIds: postedIds, responsibleRiderId: riderId, reason: "Shared delivery stop",
    });
    expect(linked.status).toBe(201);
    for (const parcelId of postedIds) {
      expect((await request(app).post(`/api/v1/parcels/${parcelId}/status`).set("Authorization", `Bearer ${token()}`).send({ status: "OUT_FOR_DELIVERY" })).status).toBe(200);
      expect((await request(app).post(`/api/v1/parcels/${parcelId}/status`).set("Authorization", `Bearer ${token()}`).send({ status: "DELIVERED" })).status).toBe(200);
    }
    const groupId = linked.body.data.id as string;
    const originals = await prisma.journalEntry.findMany({ where: { sourceType: { in: ["LINKED_RIDER_COMMISSION", "LINKED_RIDER_RECEIVABLE_FEE"] }, sourceId: { startsWith: groupId } } });
    expect(originals).toHaveLength(2);
    const beforeTotal = (await prisma.riderReceivableRecognition.aggregate({ where: { riderId }, _sum: { receivableAmount: true } }))._sum.receivableAmount ?? 0;

    const payload = { reason: "Customers require separate delivery records", businessDate: "2036-01-02", idempotencyKey: `unlink-review-${suffix}` };
    const forbidden = await request(app).post(`/api/v1/operations/parcel-link-groups/${groupId}/unlink`).set("Authorization", `Bearer ${token()}`).send(payload);
    expect(forbidden.status).toBe(403);
    const unlinked = await request(app).post(`/api/v1/operations/parcel-link-groups/${groupId}/unlink`).set("Authorization", `Bearer ${financeToken()}`).send(payload);
    expect(unlinked.status).toBe(200);
    expect(unlinked.body.data).toMatchObject({ groupId, parcelCount: 2, reversedCount: 4, recalculatedCount: 2, replay: false });
    expect(await prisma.parcel.count({ where: { id: { in: postedIds }, linkGroupId: null } })).toBe(2);
    expect(await prisma.journalEntry.count({ where: { sourceType: "LEDGER_REVERSAL", sourceId: { in: originals.map((entry) => entry.id) } } })).toBe(2);
    expect(await prisma.journalEntry.count({ where: { sourceType: "RIDER_RECEIVABLE_RECOGNITION", sourceId: { contains: `unlink:${payload.idempotencyKey}` } } })).toBe(2);
    expect(await prisma.journalEntry.count({ where: { sourceType: "RIDER_COMMISSION", sourceId: { contains: `unlink:${payload.idempotencyKey}` } } })).toBe(2);
    const afterTotal = (await prisma.riderReceivableRecognition.aggregate({ where: { riderId }, _sum: { receivableAmount: true } }))._sum.receivableAmount ?? 0;
    expect(afterTotal).toBe(postedIds.reduce((sum, _, index) => sum + 10_000 + (index + 2) * 1_000 + 3000 - 1200, 0));
    expect(afterTotal).not.toBe(beforeTotal + afterTotal);

    const replay = await request(app).post(`/api/v1/operations/parcel-link-groups/${groupId}/unlink`).set("Authorization", `Bearer ${financeToken()}`).send(payload);
    expect(replay.status).toBe(200);
    expect(replay.body.data).toMatchObject({ groupId, replay: true });
    expect(await prisma.journalEntry.count({ where: { sourceType: "RIDER_RECEIVABLE_RECOGNITION", sourceId: { contains: `unlink:${payload.idempotencyKey}` } } })).toBe(2);
  });

  test("allows one linked parcel COD to be paid to OS while the remaining COD and shared fee stay with the rider", async () => {
    const linked = await request(app).post("/api/v1/operations/parcels/link").set("Authorization", `Bearer ${token()}`).send({
      parcelIds: mixedIds, responsibleRiderId: riderId, reason: "One customer delivery stop",
    });
    expect(linked.status).toBe(201);
    const groupId = linked.body.data.id as string;
    for (const parcelId of mixedIds) {
      expect((await request(app).post(`/api/v1/parcels/${parcelId}/status`).set("Authorization", `Bearer ${token()}`).send({ status: "OUT_FOR_DELIVERY" })).status).toBe(200);
    }

    const invalidFee = await request(app).post(`/api/v1/parcels/${mixedIds[0]}/status`).set("Authorization", `Bearer ${token()}`).send({
      status: "DELIVERED", collectionMode: "PAID_BY_OS", paidToOsIncludeDeliveryFee: true,
    });
    expect(invalidFee.status).toBe(400);
    expect(invalidFee.body.error.code).toBe("LINKED_PAID_TO_OS_FEE_UNSUPPORTED");

    const paidToOs = await request(app).post(`/api/v1/parcels/${mixedIds[0]}/status`).set("Authorization", `Bearer ${token()}`).send({
      status: "DELIVERED", collectionMode: "PAID_BY_OS", paidToOsIncludeDeliveryFee: false,
    });
    expect(paidToOs.status).toBe(200);
    expect(paidToOs.body.data).toMatchObject({ status: "DELIVERED", collectionMode: "PAID_BY_OS", paidToOsFeeIncluded: false });
    expect(await prisma.osReturnCredit.findUnique({ where: { parcelId: mixedIds[0] } })).toBeNull();
    expect(await prisma.journalEntry.findUnique({ where: { sourceType_sourceId: { sourceType: "OS_PAID_TO_OS_CREDIT", sourceId: mixedIds[0] } } })).toBeNull();
    expect(await prisma.riderReceivableRecognition.count({ where: { sourceType: "LINKED_RIDER_RECEIVABLE_COD", sourceId: { startsWith: mixedIds[0] } } })).toBe(0);

    for (const parcelId of mixedIds.slice(1)) {
      const delivered = await request(app).post(`/api/v1/parcels/${parcelId}/status`).set("Authorization", `Bearer ${token()}`).send({
        status: "DELIVERED", collectionMode: "CASH_RECEIPT_EXCEPTION",
      });
      expect(delivered.status).toBe(200);
    }

    const codRecognitions = await prisma.riderReceivableRecognition.findMany({ where: { sourceType: "LINKED_RIDER_RECEIVABLE_COD", OR: mixedIds.slice(1).map((id) => ({ sourceId: { startsWith: id } })) } });
    expect(codRecognitions).toHaveLength(2);
    expect(codRecognitions.reduce((sum, row) => sum + row.codAmount, 0)).toBe(50_000);
    const feeRecognition = await prisma.riderReceivableRecognition.findFirstOrThrow({ where: { sourceType: "LINKED_RIDER_RECEIVABLE_FEE", sourceId: { startsWith: groupId } } });
    expect(feeRecognition).toMatchObject({ codAmount: 0, deliveryFee: 5_000, commissionAmount: 2_000, receivableAmount: 3_000 });
    expect(await prisma.journalEntry.count({ where: { sourceType: "LINKED_RIDER_COMMISSION", sourceId: { startsWith: groupId } } })).toBe(1);

    const confirmationPath = `/api/v1/operations/parcels/${mixedIds[0]}/paid-to-os/confirm`;
    const confirmationBody = { businessDate: "2036-01-02", idempotencyKey: `linked-paid-to-os-${suffix}` };
    const confirmation = await request(app).post(confirmationPath).set("Authorization", `Bearer ${financeToken()}`).send(confirmationBody);
    expect(confirmation.status).toBe(200);
    expect(confirmation.body.data).toMatchObject({ amount: 10_000, codAmount: 10_000, feeAmount: 0, status: "CONFIRMED", alreadyConfirmed: false });
    const paidToOsCredit = await prisma.osReturnCredit.findUnique({ where: { parcelId: mixedIds[0] } });
    expect(paidToOsCredit).toMatchObject({
      batchId, shopId, hubId, codAmount: 10_000, feeAmount: 0, amount: 10_000, kind: "PAID_TO_OS", status: "POSTED",
    });
    const paidToOsJournal = await prisma.journalEntry.findUnique({
      where: { sourceType_sourceId: { sourceType: "OS_PAID_TO_OS_CREDIT", sourceId: mixedIds[0] } },
      include: { lines: true },
    });
    expect(paidToOsJournal?.lines).toEqual(expect.arrayContaining([
      expect.objectContaining({ account: "OS_COD_PAYABLE", debit: 10_000, credit: 0 }),
      expect.objectContaining({ account: "OS_BATCH_COD_CLEARING", debit: 0, credit: 10_000 }),
    ]));
    expect(paidToOsJournal?.lines.some((line) => line.account === "DELIVERY_FEE_REVENUE")).toBe(false);
    expect(paidToOsJournal?.lines.some((line) => line.account.startsWith("WALLET_"))).toBe(false);

    const repeatedConfirmation = await request(app).post(confirmationPath).set("Authorization", `Bearer ${financeToken()}`).send(confirmationBody);
    expect(repeatedConfirmation.status).toBe(200);
    expect(repeatedConfirmation.body.data).toMatchObject({ creditId: paidToOsCredit?.id, alreadyConfirmed: true });
    expect(await prisma.osReturnCredit.count({ where: { parcelId: mixedIds[0] } })).toBe(1);
    expect(await prisma.journalEntry.count({ where: { sourceType: "OS_PAID_TO_OS_CREDIT", sourceId: mixedIds[0] } })).toBe(1);
  });

  test("reclassifies one already-delivered linked parcel to paid to OS without duplicating the shared fee", async () => {
    const linked = await request(app).post("/api/v1/operations/parcels/link").set("Authorization", `Bearer ${token()}`).send({
      parcelIds: correctionIds, responsibleRiderId: riderId, reason: "Shared stop corrected after delivery",
    });
    expect(linked.status).toBe(201);
    const groupId = linked.body.data.id as string;
    for (const parcelId of correctionIds) {
      expect((await request(app).post(`/api/v1/parcels/${parcelId}/status`).set("Authorization", `Bearer ${token()}`).send({ status: "OUT_FOR_DELIVERY" })).status).toBe(200);
      expect((await request(app).post(`/api/v1/parcels/${parcelId}/status`).set("Authorization", `Bearer ${token()}`).send({ status: "DELIVERED", collectionMode: "CASH_RECEIPT_EXCEPTION" })).status).toBe(200);
    }

    const correctedParcelId = correctionIds[0];
    const originalRecognition = await prisma.riderReceivableRecognition.findFirstOrThrow({
      where: { sourceType: "LINKED_RIDER_RECEIVABLE_COD", sourceId: { startsWith: correctedParcelId } },
    });
    const originalJournal = await prisma.journalEntry.findUniqueOrThrow({
      where: { sourceType_sourceId: { sourceType: originalRecognition.sourceType, sourceId: originalRecognition.sourceId } },
    });
    const missingNote = await request(app).post(`/api/v1/parcels/${correctedParcelId}/status`).set("Authorization", `Bearer ${token()}`).send({
      status: "DELIVERED", collectionMode: "PAID_BY_OS", paidToOsIncludeDeliveryFee: false,
    });
    expect(missingNote.status).toBe(400);
    expect(missingNote.body.error.code).toBe("OVERRIDE_NOTE_REQUIRED");
    const requestBody = { status: "DELIVERED", collectionMode: "PAID_BY_OS", paidToOsIncludeDeliveryFee: false, note: "Customer paid this parcel directly to OS" };
    const corrected = await request(app).post(`/api/v1/parcels/${correctedParcelId}/status`).set("Authorization", `Bearer ${token()}`).send(requestBody);
    expect(corrected.status).toBe(200);
    expect(corrected.body.data).toMatchObject({ status: "DELIVERED", collectionMode: "PAID_BY_OS", paidToOsFeeIncluded: false });
    expect(await prisma.osReturnCredit.findUnique({ where: { parcelId: correctedParcelId } })).toBeNull();
    expect(await prisma.journalEntry.findUnique({ where: { sourceType_sourceId: { sourceType: "OS_PAID_TO_OS_CREDIT", sourceId: correctedParcelId } } })).toBeNull();
    expect(await prisma.journalEntry.count({ where: { sourceType: "LEDGER_REVERSAL", sourceId: originalJournal.id } })).toBe(1);
    expect(await prisma.riderReceivableRecognition.findUnique({
      where: { sourceType_sourceId: { sourceType: "RIDER_RECEIVABLE_CORRECTION", sourceId: `${originalJournal.id}:paid-to-os` } },
    })).toMatchObject({ codAmount: -originalRecognition.codAmount, receivableAmount: -originalRecognition.receivableAmount });
    expect(await prisma.journalEntry.count({ where: { sourceType: "LINKED_RIDER_COMMISSION", sourceId: { startsWith: groupId } } })).toBe(1);
    expect(await prisma.riderReceivableRecognition.count({ where: { sourceType: "LINKED_RIDER_RECEIVABLE_FEE", sourceId: { startsWith: groupId } } })).toBe(1);
    expect(await prisma.deliveryWay.count({ where: { parcelId: correctedParcelId } })).toBe(1);

    const confirmationPath = `/api/v1/operations/parcels/${correctedParcelId}/paid-to-os/confirm`;
    const confirmationBody = { businessDate: "2036-01-02", idempotencyKey: `linked-paid-to-os-correction-${suffix}` };
    const confirmation = await request(app).post(confirmationPath).set("Authorization", `Bearer ${financeToken()}`).send(confirmationBody);
    expect(confirmation.status).toBe(200);
    expect(confirmation.body.data).toMatchObject({
      amount: originalRecognition.codAmount, codAmount: originalRecognition.codAmount, feeAmount: 0, status: "CONFIRMED", alreadyConfirmed: false,
    });
    const paidToOsCredit = await prisma.osReturnCredit.findUnique({ where: { parcelId: correctedParcelId } });
    expect(paidToOsCredit).toMatchObject({
      batchId, shopId, hubId, codAmount: originalRecognition.codAmount, feeAmount: 0, amount: originalRecognition.codAmount, kind: "PAID_TO_OS", status: "POSTED",
    });
    const paidToOsJournal = await prisma.journalEntry.findUnique({
      where: { sourceType_sourceId: { sourceType: "OS_PAID_TO_OS_CREDIT", sourceId: correctedParcelId } },
      include: { lines: true },
    });
    expect(paidToOsJournal?.lines).toEqual(expect.arrayContaining([
      expect.objectContaining({ account: "OS_COD_PAYABLE", debit: originalRecognition.codAmount, credit: 0 }),
      expect.objectContaining({ account: "OS_BATCH_COD_CLEARING", debit: 0, credit: originalRecognition.codAmount }),
    ]));
    expect(paidToOsJournal?.lines.some((line) => line.account === "DELIVERY_FEE_REVENUE")).toBe(false);

    const repeatedConfirmation = await request(app).post(confirmationPath).set("Authorization", `Bearer ${financeToken()}`).send(confirmationBody);
    expect(repeatedConfirmation.status).toBe(200);
    expect(repeatedConfirmation.body.data).toMatchObject({ creditId: paidToOsCredit?.id, alreadyConfirmed: true });

    const replay = await request(app).post(`/api/v1/parcels/${correctedParcelId}/status`).set("Authorization", `Bearer ${token()}`).send(requestBody);
    expect(replay.status).toBe(200);
    expect(await prisma.osReturnCredit.count({ where: { parcelId: correctedParcelId } })).toBe(1);
    expect(await prisma.riderReceivableRecognition.count({ where: { sourceType: "RIDER_RECEIVABLE_CORRECTION", sourceId: `${originalJournal.id}:paid-to-os` } })).toBe(1);
    expect(await prisma.journalEntry.count({ where: { sourceType: "LINKED_RIDER_COMMISSION", sourceId: { startsWith: groupId } } })).toBe(1);
    expect(await prisma.journalEntry.count({ where: { sourceType: "OS_PAID_TO_OS_CREDIT", sourceId: correctedParcelId } })).toBe(1);
  });

  test("resolves linked pricing by scope and snapshots the selected version at group creation", async () => {
    const actor = { id: financeId, role: "FINANCE" };
    const company = await prisma.linkedDeliveryPricingRule.findFirstOrThrow({ where: { scopeKey: "COMPANY", version: 1 } });
    const hub = await createLinkedDeliveryPricingRule({ scope: "HUB", hubId, effectiveFrom: "2026-02-01", additionalParcelAmount: 1_200 }, actor);
    const shop = await createLinkedDeliveryPricingRule({ scope: "SHOP", shopId, effectiveFrom: "2026-03-01", additionalParcelAmount: 1_300 }, { id: superadminId, role: "SUPERADMIN" });
    const combined = await createLinkedDeliveryPricingRule({ scope: "HUB_SHOP", hubId, shopId, effectiveFrom: "2026-04-01", additionalParcelAmount: 2_500 }, actor);
    createdPricingRuleIds.push(hub.id, shop.id, combined.id);
    const at = (value: string) => new Date(`${value}T12:00:00.000Z`);

    await expect(resolveLinkedDeliveryPricingRule(prisma, { hubId, shopIds: [shopId], at: at("2026-01-15") })).resolves.toMatchObject({ id: company.id });
    await expect(resolveLinkedDeliveryPricingRule(prisma, { hubId, shopIds: [shopId], at: at("2026-02-15") })).resolves.toMatchObject({ id: hub.id });
    await expect(resolveLinkedDeliveryPricingRule(prisma, { hubId, shopIds: [shopId], at: at("2026-03-15") })).resolves.toMatchObject({ id: shop.id });
    await expect(resolveLinkedDeliveryPricingRule(prisma, { hubId, shopIds: [shopId, shopId], at: at("2026-03-15") })).resolves.toMatchObject({ id: shop.id });
    await expect(resolveLinkedDeliveryPricingRule(prisma, { hubId, shopIds: [shopId], at: at("2026-04-15") })).resolves.toMatchObject({ id: combined.id });
    await expect(resolveLinkedDeliveryPricingRule(prisma, { hubId, shopIds: [shopId, shopId], at: at("2026-04-15") })).resolves.toMatchObject({ id: combined.id });
    // A group spanning shops cannot use shop-specific pricing; it falls back to HUB, then COMPANY.
    await expect(resolveLinkedDeliveryPricingRule(prisma, { hubId, shopIds: [shopId, "another-shop"], at: at("2026-04-15") })).resolves.toMatchObject({ id: hub.id });
    await expect(resolveLinkedDeliveryPricingRule(prisma, { hubId: "another-hub", shopIds: [shopId, "another-shop"], at: at("2026-04-15") })).resolves.toMatchObject({ id: company.id });

    await expect(createLinkedDeliveryPricingRule({ scope: "HUB_SHOP", hubId, effectiveFrom: "2026-05-01", additionalParcelAmount: 1_500 }, actor))
      .rejects.toMatchObject({ code: "INVALID_PRICING_SCOPE" });
    await expect(createLinkedDeliveryPricingRule({ scope: "COMPANY", effectiveFrom: "2026-05-01", effectiveTo: "2026-05-02", additionalParcelAmount: 1_500 }, { id: superadminId, role: "SUPERADMIN" }))
      .rejects.toMatchObject({ code: "COMPANY_DEFAULT_MUST_REMAIN_OPEN" });
    await expect(createLinkedDeliveryPricingRule({ scope: "HUB", hubId, effectiveFrom: "2026-05-02", effectiveTo: "2026-05-01", additionalParcelAmount: 1_500 }, actor))
      .rejects.toMatchObject({ code: "INVALID_EFFECTIVE_PERIOD" });
    await expect(createLinkedDeliveryPricingRule({ scope: "SHOP", shopId, effectiveFrom: "2026-05-01", additionalParcelAmount: 1.5 }, { id: superadminId, role: "SUPERADMIN" }))
      .rejects.toMatchObject({ code: "INVALID_PRICING_AMOUNT" });

    const financeRules = await listLinkedDeliveryPricingRules({ id: financeId, role: "FINANCE" });
    expect(financeRules.map((rule) => rule.scopeKey)).toEqual(expect.arrayContaining(["COMPANY", `HUB:${hubId}`, `HUB_SHOP:${hubId}:${shopId}`]));
    expect(financeRules.some((rule) => rule.scopeKey === `SHOP:${shopId}`)).toBe(false);
    await expect(createLinkedDeliveryPricingRule({ scope: "SHOP", shopId, effectiveFrom: "2026-05-01", additionalParcelAmount: 1_400 }, actor))
      .rejects.toMatchObject({ status: 403, code: "FORBIDDEN" });
    await expect(createLinkedDeliveryPricingRule({ scope: "COMPANY", effectiveFrom: "2026-05-01", additionalParcelAmount: 1_400 }, actor))
      .rejects.toMatchObject({ status: 403, code: "FORBIDDEN" });
    await expect(deactivateLinkedDeliveryPricingRule(company.id, actor)).rejects.toMatchObject({ status: 403, code: "FORBIDDEN" });
    await expect(deactivateLinkedDeliveryPricingRule(hub.id, actor)).resolves.toMatchObject({ active: false });

    await prisma.batch.createMany({ data: pricingSnapshotBatchIds.map((id, index) => ({
      id, shopId, hubId, label: `Pricing snapshot batch ${index} ${suffix}`, pickupDate: new Date(`2036-02-0${index + 1}T00:00:00.000Z`), compensationEngine: "NEW",
    })) });
    await prisma.parcel.createMany({ data: pricingSnapshotIds.map((id, index) => ({
      id,
      batchId: pricingSnapshotBatchIds[index]!,
      trackingNumber: `LINK-PRICING-${index}-${suffix}`,
      customerName: `Pricing customer ${index}`,
      address: pricingSnapshotAddress,
      codAmount: 10_000,
      deliveryFee: index === 0 ? 3_000 : 4_000,
      townshipId,
      status: "CREATED",
    })) });

    const firstVersion = await request(app).post("/api/v1/operations/parcels/link").set("Authorization", `Bearer ${token()}`).send({
      parcelIds: pricingSnapshotIds, responsibleRiderId: riderId, reason: "Apply configured shared-stop pricing",
    });
    expect(firstVersion.status).toBe(201);
    const groupId = firstVersion.body.data.id as string;
    const snapshot = await prisma.parcelLinkGroup.findUniqueOrThrow({ where: { id: groupId } });
    expect(snapshot).toMatchObject({
      pricingRuleId: combined.id,
      pricingRuleVersion: 1,
      pricingScopeKey: `HUB_SHOP:${hubId}:${shopId}`,
      pricingEffectiveFrom: new Date("2026-04-01T00:00:00.000Z"),
      pricingEffectiveTo: null,
      pricingBaseFee: 4_000,
      additionalParcelAmount: 2_500,
      pricingParcelCount: 2,
      baseDeliveryFee: 4_000,
      totalDeliveryFee: 6_500,
    });

    await prisma.parcel.createMany({ data: legacyPricingIds.map((id, index) => ({
      id, batchId: legacyBatchId, trackingNumber: `LINK-LEGACY-PRICING-${index}-${suffix}`, customerName: `Legacy customer ${index}`,
      address: legacyPricingAddress, codAmount: 10_000, deliveryFee: index === 0 ? 3_000 : 4_000, townshipId, status: "CREATED",
    })) });
    const legacyLink = await request(app).post("/api/v1/operations/parcels/link").set("Authorization", `Bearer ${token()}`).send({
      parcelIds: legacyPricingIds, responsibleRiderId: riderId, reason: "Preserve legacy shared-stop pricing",
    });
    expect(legacyLink.status).toBe(201);
    const legacySnapshot = await prisma.parcelLinkGroup.findUniqueOrThrow({ where: { id: legacyLink.body.data.id } });
    expect(legacySnapshot).toMatchObject({ pricingRuleId: null, pricingRuleVersion: null, pricingScopeKey: "LEGACY_FIXED_1000", additionalParcelAmount: 1_000, totalDeliveryFee: 5_000 });

    await prisma.parcel.createMany({ data: [
      { id: mixedEngineIds[0]!, batchId: legacyBatchId, trackingNumber: `LINK-MIXED-ENGINE-A-${suffix}`, customerName: "Mixed engine A", address: mixedEngineAddress, codAmount: 10_000, deliveryFee: 3_000, townshipId, status: "CREATED" },
      { id: mixedEngineIds[1]!, batchId: pricingSnapshotBatchIds[0]!, trackingNumber: `LINK-MIXED-ENGINE-B-${suffix}`, customerName: "Mixed engine B", address: mixedEngineAddress, codAmount: 10_000, deliveryFee: 3_000, townshipId, status: "CREATED" },
    ] });
    const mixedEngineLink = await request(app).post("/api/v1/operations/parcels/link").set("Authorization", `Bearer ${token()}`).send({
      parcelIds: mixedEngineIds, responsibleRiderId: riderId, reason: "Reject mixed engine ownership",
    });
    expect(mixedEngineLink.status).toBe(409);
    expect(mixedEngineLink.body.error.code).toBe("CROSS_ENGINE_LINK");
    expect(await prisma.parcelLinkGroup.count({ where: { address: mixedEngineAddress } })).toBe(0);

    const nextVersion = await createLinkedDeliveryPricingRule({ scope: "HUB_SHOP", hubId, shopId, effectiveFrom: "2030-01-01", additionalParcelAmount: 3_500 }, actor);
    createdPricingRuleIds.push(nextVersion.id);
    expect(nextVersion.version).toBe(2);
    await expect(resolveLinkedDeliveryPricingRule(prisma, { hubId, shopIds: [shopId], at: at("2030-01-02") })).resolves.toMatchObject({ id: nextVersion.id });
    await expect(prisma.parcelLinkGroup.findUniqueOrThrow({ where: { id: groupId }, select: {
      pricingRuleId: true, pricingRuleVersion: true, additionalParcelAmount: true, totalDeliveryFee: true,
    } })).resolves.toEqual({
      pricingRuleId: combined.id,
      pricingRuleVersion: 1,
      additionalParcelAmount: 2_500,
      totalDeliveryFee: 6_500,
    });
    const versions = await prisma.linkedDeliveryPricingRule.findMany({ where: { scopeKey: `HUB_SHOP:${hubId}:${shopId}` }, orderBy: { version: "asc" }, include: { audits: true } });
    expect(versions.map((rule) => rule.version)).toEqual([1, 2]);
    expect(versions.every((rule) => rule.audits.some((audit) => audit.action === "CREATED"))).toBe(true);
  });
});
