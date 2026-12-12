import { randomUUID } from "node:crypto";
import { assertCompensationFoundationTestDatabaseUrl } from "./helpers/compensation-test-database.js";
import {
  assertCompensationFoundationPostgresSchema,
  createCompensationFoundationTestPrisma,
} from "./helpers/compensation-foundation-prisma.js";
import type { CompensationEarningEvidence } from "../src/services/compensation/repository.js";

const databaseUrl = assertCompensationFoundationTestDatabaseUrl(
  process.env.COMPENSATION_FOUNDATION_TEST_DATABASE_URL,
);
process.env.NODE_ENV = "test";
process.env.DATABASE_PROVIDER = databaseUrl.startsWith("file:") ? "sqlite" : "postgresql";
process.env.DATABASE_URL = databaseUrl;

let prisma: (typeof import("../src/config/database.js"))["prisma"];
let repository: typeof import("../src/services/compensation/repository.js");
let calculateCompensation: (typeof import("../src/services/compensation/calculator.js"))["calculateCompensation"];
let resolveCompensationRule: (typeof import("../src/services/compensation/rule-resolver.js"))["resolveCompensationRule"];
let parcelCompensationEventKey: (typeof import("../src/services/compensation/event-identity.js"))["parcelCompensationEventKey"];

describe("compensation foundation persistence integrity", () => {
  const suffix = randomUUID();
  const ids = {
    hub: `integrity-hub-${suffix}`,
    shop: `integrity-shop-${suffix}`,
    region: `integrity-region-${suffix}`,
    district: `integrity-district-${suffix}`,
    township: `integrity-township-${suffix}`,
    user: `integrity-user-${suffix}`,
    rider: `integrity-rider-${suffix}`,
    batch: `integrity-batch-${suffix}`,
    parcel: `integrity-parcel-${suffix}`,
    rule: `integrity-rule-${suffix}`,
  };
  const completedAt = new Date("2036-03-04T05:00:00.000Z");
  const businessDate = new Date("2036-03-04T00:00:00.000Z");
  const township2 = `integrity-township-2-${suffix}`;
  const hub2 = `integrity-hub-2-${suffix}`;
  const rider2 = `integrity-rider-2-${suffix}`;
  const user2 = `integrity-user-2-${suffix}`;
  const otherBatch = `integrity-batch-2-${suffix}`;
  const otherParcel = `integrity-parcel-2-${suffix}`;

  async function createWay(label: string, parcelId = ids.parcel, overrides: Record<string, unknown> = {}) {
    const id = `integrity-way-${label}-${suffix}`;
    await prisma.deliveryWay.create({ data: {
      id, parcelId, riderId: ids.rider, commissionRate: 4_000,
      commissionAmount: 800, outcome: "DELIVERED", completedAt, ...overrides,
    } as never });
    return id;
  }

  async function eventInput(label: string, overrides: Record<string, unknown> = {}) {
    const wayId = await createWay(label);
    return {
      eventKey: parcelCompensationEventKey(wayId), scope: "PARCEL",
      sourceEventReference: wayId,
      sourceReferencesJson: JSON.stringify({ completedWayId: wayId }),
      sourceParcelId: ids.parcel, sourceWayId: wayId, linkGroupId: null,
      batchId: ids.batch, batchEngine: "NEW", completingRiderId: ids.rider,
      townshipId: ids.township, hubId: ids.hub, eventAt: completedAt,
      businessDate, hubTimezone: "Asia/Yangon", ...overrides,
    };
  }

  async function createEvent(label: string, overrides: Record<string, unknown> = {}) {
    return repository.createOrGetCompensationEvent(prisma, await eventInput(label, overrides));
  }

  async function validEvidence(eventId: string) {
    const rule = await prisma.riderCompensationRule.findUniqueOrThrow({ where: { id: ids.rule } });
    const ruleSnapshot = {
      id: rule.id, riderId: rule.riderId, townshipId: rule.townshipId,
      version: rule.version, active: rule.active, effectiveFrom: rule.effectiveFrom,
      effectiveTo: rule.effectiveTo, method: rule.method, fixedUnit: rule.fixedUnit,
      baseAmount: rule.baseAmount, additionalParcelAmount: rule.additionalParcelAmount,
      percentageRateBps: rule.percentageRateBps,
    };
    const resolution = resolveCompensationRule({
      riderId: ids.rider, townshipId: ids.township, eventAt: completedAt,
      timeZone: "Asia/Yangon", candidates: [ruleSnapshot],
    });
    const calculation = calculateCompensation({
      rule: resolution.rule, eligibleParcelCount: 1, feeSnapshot: 2_000,
    });
    return { eventId, resolution, calculation };
  }

  beforeAll(async () => {
    prisma = await createCompensationFoundationTestPrisma(databaseUrl);
    if (databaseUrl.startsWith("postgres")) {
      await assertCompensationFoundationPostgresSchema(prisma, databaseUrl);
    }
    repository = await import("../src/services/compensation/repository.js");
    ({ calculateCompensation } = await import("../src/services/compensation/calculator.js"));
    ({ resolveCompensationRule } = await import("../src/services/compensation/rule-resolver.js"));
    ({ parcelCompensationEventKey } = await import("../src/services/compensation/event-identity.js"));

    await prisma.hub.createMany({ data: [
      { id: ids.hub, name: `Integrity ${suffix}` },
      { id: hub2, name: `Integrity second ${suffix}` },
    ] });
    await prisma.onlineShop.create({ data: { id: ids.shop, name: `Integrity ${suffix}` } });
    await prisma.regionState.create({ data: { id: ids.region, code: ids.region, nameEn: "Integrity Region", nameMy: "" } });
    await prisma.district.create({ data: { id: ids.district, code: ids.district, regionStateId: ids.region, nameEn: "Integrity District", nameMy: "" } });
    await prisma.township.createMany({ data: [
      { id: ids.township, code: ids.township, districtId: ids.district, nameEn: "Integrity Township", deliveryFee: 2_000 },
      { id: township2, code: township2, districtId: ids.district, nameEn: "Integrity Township 2", deliveryFee: 2_000 },
    ] });
    await prisma.user.createMany({ data: [
      { id: ids.user, name: "Integrity User", email: `${ids.user}@test.invalid`, username: ids.user, passwordHash: "test-only", role: "SUPERADMIN", hubId: ids.hub },
      { id: user2, name: "Integrity User 2", email: `${user2}@test.invalid`, username: user2, passwordHash: "test-only", role: "RIDER", hubId: ids.hub },
    ] });
    await prisma.rider.createMany({ data: [
      { id: ids.rider, userId: ids.user, hubId: ids.hub, payModel: "PERCENTAGE", commissionRateBps: 4_000 },
      { id: rider2, userId: user2, hubId: ids.hub, payModel: "PERCENTAGE", commissionRateBps: 4_000 },
    ] });
    await prisma.batch.createMany({ data: [
      { id: ids.batch, shopId: ids.shop, hubId: ids.hub, label: "Integrity NEW", pickupDate: new Date("2036-03-01T00:00:00.000Z"), compensationEngine: "NEW" },
      { id: otherBatch, shopId: ids.shop, hubId: ids.hub, label: "Integrity second", pickupDate: new Date("2036-03-02T00:00:00.000Z"), compensationEngine: "NEW" },
    ] });
    await prisma.parcel.createMany({ data: [
      { id: ids.parcel, batchId: ids.batch, trackingNumber: ids.parcel, customerName: "Integrity", address: "Test", codAmount: 1_000, deliveryFee: 2_000, riderId: ids.rider, townshipId: ids.township },
      { id: otherParcel, batchId: ids.batch, trackingNumber: otherParcel, customerName: "Integrity 2", address: "Test", codAmount: 1_000, deliveryFee: 2_000, riderId: ids.rider, townshipId: ids.township },
    ] });
    await prisma.riderCompensationRule.create({ data: {
      id: ids.rule, riderId: ids.rider, townshipId: ids.township, version: 1,
      method: "PERCENTAGE", percentageRateBps: 4_000,
      effectiveFrom: new Date("2036-01-01T00:00:00.000Z"), createdById: ids.user,
    } });
  });

  afterAll(async () => { if (prisma) await prisma.$disconnect(); });

  test("accepts valid provenance and identical replay; rejects conflicting identity reuse", async () => {
    const input = await eventInput("replay");
    const first = await repository.createOrGetCompensationEvent(prisma, input);
    const replay = await repository.createOrGetCompensationEvent(prisma, input);
    expect(first.created).toBe(true);
    expect(replay.created).toBe(false);
    expect(replay.event.id).toBe(first.event.id);
    await expect(repository.createOrGetCompensationEvent(prisma, { ...input, townshipId: township2 }))
      .rejects.toBeInstanceOf(repository.CompensationEventIdentityConflict);
  });

  test.each([
    ["a way belonging to a different parcel", async () => ({ sourceWayId: await createWay("wrong-parcel", otherParcel), sourceEventReference: "wrong", eventKey: "wrong" })],
    ["a mismatched batch", async () => ({ batchId: otherBatch })],
    ["an incorrect completing rider", async () => ({ completingRiderId: rider2 })],
    ["an incorrect township", async () => ({ townshipId: township2 })],
    ["an incorrect hub", async () => ({ hubId: hub2 })],
    ["an incorrect source event timestamp", async () => ({ eventAt: new Date("2036-03-04T06:00:00.000Z") })],
    ["an incorrect business-event identity", async () => ({ eventKey: "parcel:another-way" })],
    ["an incomplete source way", async () => ({ sourceWayId: await createWay("incomplete", ids.parcel, { outcome: null, completedAt: null }), sourceEventReference: "incomplete", eventKey: "incomplete" })],
  ])("rejects %s without writing event evidence", async (_name, invalid) => {
    const label = `invalid-${randomUUID()}`;
    const input = await eventInput(label);
    const overrides = await invalid();
    const candidate = { ...input, ...overrides };
    await expect(prisma.$transaction((tx) => repository.createOrGetCompensationEventInTransaction(tx, candidate as never)))
      .rejects.toBeInstanceOf(repository.CompensationEventProvenanceError);
    expect(await prisma.riderCompensationEvent.findUnique({ where: { eventKey: input.eventKey } })).toBeNull();
    expect(await prisma.riderCompensation.count({ where: { event: { eventKey: input.eventKey } } })).toBe(0);
  });

  test("database guards reject unrelated provenance and ownership mutation", async () => {
    const wayId = await createWay("db-guard", otherParcel);
    const badKey = parcelCompensationEventKey(wayId);
    await expect(prisma.riderCompensationEvent.create({ data: {
      ...(await eventInput("db-placeholder")), eventKey: badKey, sourceEventReference: wayId, sourceWayId: wayId,
    } as never })).rejects.toThrow(/provenance/i);
    await expect(prisma.batch.update({ where: { id: ids.batch }, data: { compensationEngine: "LEGACY" } })).rejects.toThrow();
    expect(await prisma.batch.findUniqueOrThrow({ where: { id: ids.batch }, select: { compensationEngine: true } })).toEqual({ compensationEngine: "NEW" });
    await expect(prisma.batch.update({ where: { id: ids.batch }, data: { compensationEngine: "UNKNOWN" } })).rejects.toThrow();
    await expect(prisma.batch.update({ where: { id: ids.batch }, data: { label: "Allowed ordinary edit" } })).resolves.toMatchObject({ compensationEngine: "NEW" });
    const legacyId = `integrity-legacy-${suffix}`;
    await prisma.batch.create({ data: {
      id: legacyId, shopId: ids.shop, hubId: ids.hub, label: "Existing legacy stays legacy",
      pickupDate: new Date("2036-03-03T00:00:00.000Z"), compensationEngine: "LEGACY",
    } });
    await expect(prisma.batch.update({ where: { id: legacyId }, data: { compensationEngine: "NEW" } })).rejects.toThrow();
    expect(await prisma.batch.findUniqueOrThrow({ where: { id: legacyId }, select: { compensationEngine: true } })).toEqual({ compensationEngine: "LEGACY" });
  });

  test("persists a snapshot derived from persisted rule and calculator evidence", async () => {
    const { event } = await createEvent(`snapshot-valid-${randomUUID()}`);
    const evidence = await validEvidence(event.id);
    const earning = await prisma.$transaction((tx) => repository.createCompensationEarningSnapshotInTransaction(tx, evidence));
    expect(earning).toMatchObject({
      ruleId: ids.rule, ruleVersion: 1, method: "PERCENTAGE", percentageRateBps: 4_000,
      feeSnapshot: 2_000, percentageComponent: 800, finalAmount: 800, postingStatus: "PENDING",
    });
    expect(JSON.parse(earning.roundingEvidence)).toEqual({ percentageNumerator: "8000000", denominator: 10_000 });
  });

  test("preserves Phase 2A lifecycle, uniqueness, foreign-key, and immutable-evidence guards", async () => {
    const { event } = await createEvent(`phase2a-guards-${randomUUID()}`);
    const evidence = await validEvidence(event.id);
    const earning = await prisma.$transaction((tx) => repository.createCompensationEarningSnapshotInTransaction(tx, evidence));
    await expect(prisma.$transaction((tx) => repository.createCompensationEarningSnapshotInTransaction(tx, evidence)))
      .rejects.toThrow();

    const outbox = await prisma.riderCompensationOutbox.create({ data: { earningId: earning.id } });
    await expect(prisma.riderCompensationOutbox.create({ data: { earningId: earning.id } })).rejects.toThrow();
    const attempt = await prisma.riderCompensationPostingAttempt.create({ data: {
      earningId: earning.id, attemptNumber: 1, status: "STARTED", workerIdentity: "phase2a-integrity-test",
    } });
    await expect(prisma.riderCompensationPostingAttempt.create({ data: {
      earningId: earning.id, attemptNumber: 1, status: "STARTED", workerIdentity: "phase2a-integrity-test",
    } })).rejects.toThrow();
    const exception = await prisma.riderCompensationException.create({ data: {
      eventId: event.id, type: "CALCULATION_FAILED", deduplicationKey: `integrity:${event.eventKey}`,
    } });
    await expect(prisma.riderCompensationException.create({ data: {
      eventId: event.id, type: "CALCULATION_FAILED", deduplicationKey: `integrity:${event.eventKey}`,
    } })).rejects.toThrow();
    const audit = await prisma.riderCompensationExceptionAudit.create({ data: {
      exceptionId: exception.id, actorId: ids.user, action: "OPENED", reason: "Integrity test",
    } });
    await expect(prisma.riderCompensationExceptionAudit.update({ where: { id: audit.id }, data: { reason: "rewrite" } })).rejects.toThrow();
    await expect(prisma.riderCompensationExceptionAudit.delete({ where: { id: audit.id } })).rejects.toThrow();

    await expect(prisma.riderCompensationEvent.update({ where: { id: event.id }, data: { sourceEventReference: "changed" } })).rejects.toThrow();
    await expect(prisma.riderCompensationEvent.delete({ where: { id: event.id } })).rejects.toThrow();
    await expect(prisma.riderCompensation.update({ where: { id: earning.id }, data: { roundingEvidence: "rewritten" } })).rejects.toThrow();
    await expect(prisma.riderCompensation.update({ where: { id: earning.id }, data: { id: "changed-id" } })).rejects.toThrow();
    await expect(prisma.riderCompensation.update({ where: { id: earning.id }, data: { postingStatus: "FAILED" } }))
      .resolves.toMatchObject({ postingStatus: "FAILED" });
    await expect(prisma.riderCompensation.update({ where: { id: earning.id }, data: { postingStatus: "PENDING" } }))
      .resolves.toMatchObject({ postingStatus: "PENDING" });
    await expect(prisma.riderCompensationOutbox.create({ data: { earningId: earning.id, status: "PROCESSING" } })).rejects.toThrow();
    await expect(prisma.riderCompensationException.create({ data: {
      eventId: event.id, type: "MISSING_RULE", status: "RESOLVED", deduplicationKey: `incomplete:${event.eventKey}`,
    } })).rejects.toThrow();
    await expect(prisma.batch.delete({ where: { id: ids.batch } })).rejects.toThrow();

    const invalidScope = await eventInput(`invalid-scope-${randomUUID()}`);
    await expect(prisma.riderCompensationEvent.create({ data: { ...invalidScope, scope: "LINK_GROUP" } as never })).rejects.toThrow();
    const missingWay = await eventInput(`missing-way-${randomUUID()}`);
    await expect(prisma.riderCompensationEvent.create({ data: { ...missingWay, sourceWayId: null } as never })).rejects.toThrow();
    const invalidStatus = await eventInput(`invalid-status-${randomUUID()}`);
    await expect(prisma.riderCompensationEvent.create({ data: { ...invalidStatus, status: "UNKNOWN" } as never })).rejects.toThrow();

    expect(outbox.earningId).toBe(earning.id);
    expect(attempt.earningId).toBe(earning.id);
    expect(await prisma.riderCompensationExceptionAudit.count({ where: { exceptionId: exception.id } })).toBe(1);
  });

  const mutations: Array<[string, (evidence: CompensationEarningEvidence) => unknown]> = [
    ["wrong rule ID", (e) => ({ ...e, resolution: { ...e.resolution, rule: { ...e.resolution.rule, id: "wrong-rule" } } })],
    ["wrong rule version", (e) => ({ ...e, resolution: { ...e.resolution, rule: { ...e.resolution.rule, version: 99 } } })],
    ["modified calculation method", (e) => ({ ...e, calculation: { ...e.calculation, method: "FIXED" } })],
    ["modified input snapshot", (e) => ({ ...e, calculation: { ...e.calculation, eligibleParcelCount: 2 } })],
    ["modified fee snapshot", (e) => ({ ...e, calculation: { ...e.calculation, feeSnapshot: 1_500 } })],
    ["modified component amount", (e) => ({ ...e, calculation: { ...e.calculation, percentageComponent: 799 } })],
    ["modified rounding evidence", (e) => ({ ...e, calculation: { ...e.calculation, rounding: { ...e.calculation.rounding, percentageNumerator: "7990000" } } })],
    ["modified final amount", (e) => ({ ...e, calculation: { ...e.calculation, finalAmount: 799 } })],
    ["fee ceiling violation", (e) => ({ ...e, calculation: { ...e.calculation, finalAmount: 2_001, feeCeiling: { maximumAmount: 2_000, withinFeeLimit: true } } })],
    ["malformed or incomplete calculation evidence", (e) => ({ ...e, calculation: { method: "PERCENTAGE" } })],
  ];

  test.each(mutations)("rejects %s at the persistence boundary", async (_name, mutate) => {
    const { event } = await createEvent(`invalid-evidence-${randomUUID()}`);
    const invalid = mutate(await validEvidence(event.id));
    await expect(prisma.$transaction((tx) => repository.createCompensationEarningSnapshotInTransaction(tx, invalid as never)))
      .rejects.toBeInstanceOf(repository.CompensationEarningPersistenceError);
    expect(await prisma.riderCompensation.count({ where: { eventId: event.id } })).toBe(0);
  });

  test("rolls back event and earning evidence together on transaction failure", async () => {
    const input = await eventInput(`rollback-${randomUUID()}`);
    await expect(prisma.$transaction(async (tx) => {
      const { event } = await repository.createOrGetCompensationEventInTransaction(tx, input);
      const evidence = await validEvidence(event.id);
      await repository.createCompensationEarningSnapshotInTransaction(tx, evidence);
      throw new Error("force rollback");
    })).rejects.toThrow("force rollback");
    expect(await prisma.riderCompensationEvent.findUnique({ where: { eventKey: input.eventKey } })).toBeNull();
    expect(await prisma.riderCompensation.count({ where: { event: { eventKey: input.eventKey } } })).toBe(0);
  });
});
