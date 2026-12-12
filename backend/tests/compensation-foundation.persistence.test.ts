import { randomUUID } from "node:crypto";
import { assertCompensationFoundationTestDatabaseUrl } from "./helpers/compensation-test-database.js";

// Validate before importing the application database module: its environment
// config otherwise falls back to the developer's file:./dev.db.
const isolatedDatabaseUrl = assertCompensationFoundationTestDatabaseUrl(
  process.env.COMPENSATION_FOUNDATION_TEST_DATABASE_URL,
);
process.env.NODE_ENV = "test";
process.env.DATABASE_PROVIDER = "sqlite";
process.env.DATABASE_URL = isolatedDatabaseUrl;

let prisma: (typeof import("../src/config/database.js"))["prisma"];
let CompensationEarningPersistenceError: (typeof import("../src/services/compensation/repository.js"))["CompensationEarningPersistenceError"];
let CompensationEventIdentityConflict: (typeof import("../src/services/compensation/repository.js"))["CompensationEventIdentityConflict"];
let createOrGetCompensationEvent: (typeof import("../src/services/compensation/repository.js"))["createOrGetCompensationEvent"];
let createCompensationEarningSnapshotInTransaction: (typeof import("../src/services/compensation/repository.js"))["createCompensationEarningSnapshotInTransaction"];
let parcelCompensationEventKey: (typeof import("../src/services/compensation/event-identity.js"))["parcelCompensationEventKey"];

describe("compensation foundation persistence", () => {
  const suffix = randomUUID();
  const ids = {
    hub: `phase2a-hub-${suffix}`,
    shop: `phase2a-shop-${suffix}`,
    region: `phase2a-region-${suffix}`,
    district: `phase2a-district-${suffix}`,
    township: `phase2a-township-${suffix}`,
    user: `phase2a-user-${suffix}`,
    rider: `phase2a-rider-${suffix}`,
    batch: `phase2a-batch-${suffix}`,
    parcel: `phase2a-parcel-${suffix}`,
    way: `phase2a-way-${suffix}`,
    rule: `phase2a-rule-${suffix}`,
  };

  const eventInput = (eventKey = parcelCompensationEventKey(ids.way)) => ({
    eventKey,
    scope: "PARCEL",
    sourceEventReference: ids.way,
    sourceReferencesJson: JSON.stringify({ completedWayId: ids.way }),
    sourceParcelId: ids.parcel,
    sourceWayId: ids.way,
    linkGroupId: null,
    batchId: ids.batch,
    batchEngine: "NEW",
    completingRiderId: ids.rider,
    townshipId: ids.township,
    hubId: ids.hub,
    eventAt: new Date("2036-03-04T05:00:00.000Z"),
    businessDate: new Date("2036-03-04T00:00:00.000Z"),
    hubTimezone: "Asia/Yangon",
  });

  beforeAll(async () => {
    ({ prisma } = await import("../src/config/database.js"));
    ({
      CompensationEarningPersistenceError,
      CompensationEventIdentityConflict,
      createOrGetCompensationEvent,
      createCompensationEarningSnapshotInTransaction,
    } = await import("../src/services/compensation/repository.js"));
    ({ parcelCompensationEventKey } = await import("../src/services/compensation/event-identity.js"));

    await prisma.hub.create({ data: { id: ids.hub, name: `Phase 2A ${suffix}` } });
    await prisma.onlineShop.create({ data: { id: ids.shop, name: `Phase 2A ${suffix}` } });
    await prisma.regionState.create({ data: { id: ids.region, code: ids.region, nameEn: "Phase 2A Region", nameMy: "" } });
    await prisma.district.create({ data: { id: ids.district, code: ids.district, regionStateId: ids.region, nameEn: "Phase 2A District", nameMy: "" } });
    await prisma.township.create({ data: { id: ids.township, code: ids.township, districtId: ids.district, nameEn: "Phase 2A Township", deliveryFee: 2_000 } });
    await prisma.user.create({ data: { id: ids.user, name: "Phase 2A Test User", email: `${ids.user}@test.invalid`, username: ids.user, passwordHash: "test-only", role: "SUPERADMIN", hubId: ids.hub } });
    await prisma.rider.create({ data: { id: ids.rider, userId: ids.user, hubId: ids.hub, payModel: "PERCENTAGE", commissionRateBps: 4_000 } });
    await prisma.batch.create({ data: { id: ids.batch, shopId: ids.shop, hubId: ids.hub, label: "Phase 2A fixture", pickupDate: new Date("2036-03-01T00:00:00.000Z"), compensationEngine: "NEW" } });
    await prisma.parcel.create({ data: { id: ids.parcel, batchId: ids.batch, trackingNumber: ids.parcel, customerName: "Phase 2A", address: "Test", codAmount: 1_000, deliveryFee: 2_000, riderId: ids.rider, townshipId: ids.township } });
    await prisma.deliveryWay.create({ data: { id: ids.way, parcelId: ids.parcel, riderId: ids.rider, commissionRate: 4_000, commissionAmount: 800, outcome: "DELIVERED", completedAt: new Date("2036-03-04T05:00:00.000Z") } });
    await prisma.riderCompensationRule.create({ data: {
      id: ids.rule, riderId: ids.rider, townshipId: ids.township, version: 1,
      method: "PERCENTAGE", percentageRateBps: 4_000,
      effectiveFrom: new Date("2036-01-01T00:00:00.000Z"), createdById: ids.user,
    } });
  });

  afterAll(async () => {
    // The runner owns and removes this entire disposable database after Jest
    // exits. Immutable earning evidence intentionally cannot be row-deleted.
    if (prisma) await prisma.$disconnect();
  });

  test("returns the same event for a duplicate stable identity and rejects changed context", async () => {
    const first = await createOrGetCompensationEvent(prisma, eventInput());
    const duplicate = await createOrGetCompensationEvent(prisma, eventInput());

    expect(first.created).toBe(true);
    expect(duplicate.created).toBe(false);
    expect(duplicate.event.id).toBe(first.event.id);
    await expect(createOrGetCompensationEvent(prisma, { ...eventInput(), townshipId: "different-township" }))
      .rejects.toBeInstanceOf(CompensationEventIdentityConflict);
  });

  test("concurrent identical event requests create one event", async () => {
    const key = parcelCompensationEventKey(`${ids.way}-concurrent`);
    const data = { ...eventInput(key), sourceEventReference: `${ids.way}-concurrent` };
    const results = await Promise.all([
      createOrGetCompensationEvent(prisma, data),
      createOrGetCompensationEvent(prisma, data),
    ]);
    expect(results.map((result) => result.event.id)[0]).toBe(results[1]!.event.id);
    expect(results.filter((result) => result.created)).toHaveLength(1);
  });

  test("database constraints enforce one earning, one outbox item, unique attempts, and exception deduplication", async () => {
    const event = await createOrGetCompensationEvent(prisma, eventInput());
    const earningInput = {
      eventId: event.event.id,
      riderId: ids.rider,
      townshipId: ids.township,
      hubId: ids.hub,
      businessDate: new Date("2036-03-04T00:00:00.000Z"),
      ruleId: ids.rule,
      ruleVersion: 1,
      method: "PERCENTAGE",
      fixedUnit: null,
      percentageRateBps: 4_000,
      baseAmount: null,
      additionalParcelAmount: null,
      eligibleParcelCount: 1,
      feeSnapshot: 2_000,
      fixedComponent: 0,
      percentageComponent: 800,
      finalAmount: 800,
      roundingMethod: "NEAREST_WHOLE_MMK_HALF_UP",
      roundingEvidence: JSON.stringify({ percentageNumerator: "8000000", denominator: 10_000 }),
    };
    await expect(prisma.$transaction((tx) => createCompensationEarningSnapshotInTransaction(tx, { ...earningInput, finalAmount: 2_001, percentageComponent: 2_001 }))).rejects.toThrow();
    await expect(prisma.$transaction((tx) => createCompensationEarningSnapshotInTransaction(tx, { ...earningInput, riderId: "wrong-rider" })))
      .rejects.toBeInstanceOf(CompensationEarningPersistenceError);
    const earning = await prisma.$transaction((tx) => createCompensationEarningSnapshotInTransaction(tx, earningInput));
    await expect(prisma.$transaction((tx) => createCompensationEarningSnapshotInTransaction(tx, earningInput))).rejects.toThrow();

    const outbox = await prisma.riderCompensationOutbox.create({ data: { earningId: earning.id } });
    await expect(prisma.riderCompensationOutbox.create({ data: { earningId: earning.id } })).rejects.toThrow();
    const attempt = await prisma.riderCompensationPostingAttempt.create({ data: { earningId: earning.id, attemptNumber: 1, status: "STARTED", workerIdentity: "phase2a-test-worker" } });
    await expect(prisma.riderCompensationPostingAttempt.create({ data: { earningId: earning.id, attemptNumber: 1, status: "STARTED", workerIdentity: "phase2a-test-worker" } })).rejects.toThrow();
    const exception = await prisma.riderCompensationException.create({ data: {
      eventId: event.event.id, type: "CALCULATION_FAILED", deduplicationKey: `calc:${event.event.eventKey}`,
      diagnosticDetails: JSON.stringify({ code: "TEST_FAILURE" }),
    } });
    await expect(prisma.riderCompensationException.create({ data: {
      eventId: event.event.id, type: "CALCULATION_FAILED", deduplicationKey: `calc:${event.event.eventKey}`,
    } })).rejects.toThrow();
    const audit = await prisma.riderCompensationExceptionAudit.create({ data: {
      exceptionId: exception.id, actorId: ids.user, action: "OPENED", reason: "Automated validation failure",
    } });
    await expect(prisma.riderCompensationExceptionAudit.update({
      where: { id: audit.id }, data: { reason: "rewritten history" },
    })).rejects.toThrow();
    await expect(prisma.riderCompensationExceptionAudit.delete({ where: { id: audit.id } })).rejects.toThrow();

    expect(outbox.earningId).toBe(earning.id);
    expect(attempt.earningId).toBe(earning.id);
    expect(await prisma.riderCompensation.count({ where: { eventId: event.event.id } })).toBe(1);
    expect(await prisma.riderCompensationExceptionAudit.count({ where: { exceptionId: exception.id } })).toBe(1);
  });

  test("foreign keys restrict deletion and event transactions roll back atomically", async () => {
    const event = await createOrGetCompensationEvent(prisma, eventInput());
    await expect(prisma.batch.delete({ where: { id: ids.batch } })).rejects.toThrow();

    const rollbackKey = parcelCompensationEventKey(`${ids.way}-rollback`);
    await expect(prisma.$transaction(async (tx) => {
      await tx.riderCompensationEvent.create({ data: { ...eventInput(rollbackKey), sourceEventReference: `${ids.way}-rollback` } });
      throw new Error("force rollback");
    })).rejects.toThrow("force rollback");
    expect(await prisma.riderCompensationEvent.findUnique({ where: { eventKey: rollbackKey } })).toBeNull();
    expect(await prisma.riderCompensationEvent.findUnique({ where: { id: event.event.id } })).not.toBeNull();
  });

  test("database checks reject invalid event scopes, lifecycle states, and incomplete outbox leases", async () => {
    const wrongScopeKey = parcelCompensationEventKey(`${ids.way}-wrong-scope`);
    await expect(prisma.riderCompensationEvent.create({ data: {
      ...eventInput(wrongScopeKey), scope: "LINK_GROUP", sourceEventReference: `${ids.way}-wrong-scope`,
    } })).rejects.toThrow();

    const invalidStateKey = parcelCompensationEventKey(`${ids.way}-invalid-state`);
    await expect(prisma.riderCompensationEvent.create({ data: {
      ...eventInput(invalidStateKey), sourceEventReference: `${ids.way}-invalid-state`, status: "UNKNOWN",
    } })).rejects.toThrow();

    const event = await createOrGetCompensationEvent(prisma, eventInput());
    await expect(prisma.riderCompensationEvent.update({
      where: { id: event.event.id },
      data: { sourceEventReference: "changed-source-event" },
    })).rejects.toThrow();
    await expect(prisma.riderCompensationEvent.update({
      where: { id: event.event.id },
      data: { id: "changed-event-id" },
    })).rejects.toThrow();
    await expect(prisma.riderCompensationEvent.create({ data: {
      ...eventInput(parcelCompensationEventKey(`${ids.way}-missing-way`)),
      sourceEventReference: `${ids.way}-missing-way`,
      sourceWayId: null,
    } })).rejects.toThrow();
    const deleteGuardEventKey = parcelCompensationEventKey(`${ids.way}-delete-guard`);
    const deleteGuardEvent = await createOrGetCompensationEvent(prisma, {
      ...eventInput(deleteGuardEventKey), sourceEventReference: `${ids.way}-delete-guard`,
    });
    await expect(prisma.riderCompensationEvent.delete({ where: { id: deleteGuardEvent.event.id } })).rejects.toThrow();
    const earning = await prisma.riderCompensation.findUnique({ where: { eventId: event.event.id } });
    expect(earning).not.toBeNull();
    await expect(prisma.riderCompensation.update({
      where: { id: earning!.id },
      data: { roundingEvidence: "silently changed snapshot" },
    })).rejects.toThrow();
    await expect(prisma.riderCompensation.update({
      where: { id: earning!.id },
      data: { id: "changed-earning-id" },
    })).rejects.toThrow();
    await expect(prisma.riderCompensation.update({
      where: { id: earning!.id },
      data: { postingStatus: "FAILED" },
    })).resolves.toMatchObject({ postingStatus: "FAILED" });
    await expect(prisma.riderCompensation.update({
      where: { id: earning!.id },
      data: { postingStatus: "PENDING" },
    })).resolves.toMatchObject({ postingStatus: "PENDING" });
    await expect(prisma.riderCompensationOutbox.create({ data: {
      earningId: earning!.id, status: "PROCESSING",
    } })).rejects.toThrow();
    await expect(prisma.riderCompensationException.create({ data: {
      eventId: event.event.id, type: "MISSING_RULE", status: "RESOLVED",
      deduplicationKey: `incomplete-resolution:${suffix}`,
    } })).rejects.toThrow();

    const earningDeleteGuardKey = parcelCompensationEventKey(`${ids.way}-earning-delete-guard`);
    const earningDeleteGuardEvent = await createOrGetCompensationEvent(prisma, {
      ...eventInput(earningDeleteGuardKey), sourceEventReference: `${ids.way}-earning-delete-guard`,
    });
    const earningDeleteGuard = await prisma.$transaction((tx) => createCompensationEarningSnapshotInTransaction(tx, {
      eventId: earningDeleteGuardEvent.event.id,
      riderId: ids.rider,
      townshipId: ids.township,
      hubId: ids.hub,
      businessDate: new Date("2036-03-04T00:00:00.000Z"),
      ruleId: ids.rule,
      ruleVersion: 1,
      method: "PERCENTAGE",
      fixedUnit: null,
      percentageRateBps: 4_000,
      baseAmount: null,
      additionalParcelAmount: null,
      eligibleParcelCount: 1,
      feeSnapshot: 2_000,
      fixedComponent: 0,
      percentageComponent: 800,
      finalAmount: 800,
      roundingMethod: "NEAREST_WHOLE_MMK_HALF_UP",
      roundingEvidence: JSON.stringify({ percentageNumerator: "8000000", denominator: 10_000 }),
    }));
    await expect(prisma.riderCompensation.delete({ where: { id: earningDeleteGuard.id } })).rejects.toThrow();
  });
});
