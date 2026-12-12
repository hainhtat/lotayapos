import { randomUUID } from "node:crypto";
import request from "supertest";
import { app } from "../src/app.js";
import { prisma } from "../src/config/database.js";
import {
  createRiderCompensationRule,
  createRiderCompensationRuleVersion,
  deactivateRiderCompensationRule,
  getRiderCompensationRuleHistory,
  getRiderVariableCompensationHistory,
  listRiderCompensationRules,
  previewRiderCompensationRule,
  setRiderVariableCompensation,
} from "../src/services/finance/rider-compensation-rules.js";
import { signAccessToken } from "../src/utils/jwt.js";
import { businessDateUtcBoundary } from "../src/utils/business-date.js";
import { env } from "../src/config/env.js";

describe("rider-township compensation rule foundation", () => {
  const suffix = randomUUID();
  const hubId = `m3-rules-hub-${suffix}`;
  const otherHubId = `m3-rules-other-hub-${suffix}`;
  const regionId = `m3-rules-region-${suffix}`;
  const districtId = `m3-rules-district-${suffix}`;
  const townshipId = `m3-rules-township-${suffix}`;
  const otherTownshipId = `m3-rules-other-township-${suffix}`;
  const noFeeTownshipId = `m3-rules-no-fee-township-${suffix}`;
  const userIds = {
    superadmin: `m3-rules-superadmin-${suffix}`,
    finance: `m3-rules-finance-${suffix}`,
    financeOtherHub: `m3-rules-finance-other-${suffix}`,
    operations: `m3-rules-operations-${suffix}`,
    auditor: `m3-rules-auditor-${suffix}`,
    unscopedAuditor: `m3-rules-auditor-unscoped-${suffix}`,
    dispatcher: `m3-rules-dispatcher-${suffix}`,
    percentageRider: `m3-rules-percentage-user-${suffix}`,
    salaryRider: `m3-rules-salary-user-${suffix}`,
    otherHubRider: `m3-rules-other-rider-user-${suffix}`,
    scheduledSuccessorRider: `m3-rules-successor-user-${suffix}`,
    duplicateSuccessorRider: `m3-rules-duplicate-user-${suffix}`,
    unauthorizedSuccessorRider: `m3-rules-unauthorized-user-${suffix}`,
    concurrentSuccessorRider: `m3-rules-concurrent-user-${suffix}`,
    pastSuccessorRider: `m3-rules-past-user-${suffix}`,
  };
  const riderIds = {
    percentage: `m3-rules-percentage-rider-${suffix}`,
    salary: `m3-rules-salary-rider-${suffix}`,
    otherHub: `m3-rules-other-rider-${suffix}`,
    scheduledSuccessor: `m3-rules-successor-rider-${suffix}`,
    duplicateSuccessor: `m3-rules-duplicate-rider-${suffix}`,
    unauthorizedSuccessor: `m3-rules-unauthorized-rider-${suffix}`,
    concurrentSuccessor: `m3-rules-concurrent-rider-${suffix}`,
    pastSuccessor: `m3-rules-past-rider-${suffix}`,
  };
  const actor = (key: "superadmin" | "finance" | "financeOtherHub" | "operations" | "auditor" | "unscopedAuditor" | "dispatcher") => {
    const roles = { superadmin: "SUPERADMIN", finance: "FINANCE", financeOtherHub: "FINANCE", operations: "OPERATIONS_MANAGER", auditor: "AUDITOR", unscopedAuditor: "AUDITOR", dispatcher: "DISPATCHER" };
    return { id: userIds[key], role: roles[key] };
  };
  const token = (key: keyof typeof userIds) => {
    const role = key === "superadmin" ? "SUPERADMIN"
      : key === "finance" || key === "financeOtherHub" ? "FINANCE"
        : key === "operations" ? "OPERATIONS_MANAGER"
          : key === "auditor" || key === "unscopedAuditor" ? "AUDITOR"
            : key === "dispatcher" ? "DISPATCHER" : "RIDER";
    return signAccessToken({ sub: userIds[key], email: `${userIds[key]}@test.invalid`, role, tokenVersion: 0 });
  };
  const rule = (effectiveFrom: string, effectiveTo?: string) => ({
    riderId: riderIds.percentage,
    townshipId,
    method: "PERCENTAGE" as const,
    percentageRateBps: 4_000,
    effectiveFrom,
    ...(effectiveTo ? { effectiveTo } : {}),
  });
  const localToday = () => {
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone: env.hubTimezone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
    const value = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value;
    return `${value("year")}-${value("month")}-${value("day")}`;
  };

  beforeAll(async () => {
    await prisma.hub.createMany({ data: [
      { id: hubId, name: `M3 rule hub ${suffix}` },
      { id: otherHubId, name: `M3 rule other hub ${suffix}` },
    ] });
    await prisma.user.createMany({ data: [
      { id: userIds.superadmin, name: "Rule Superadmin", email: `${userIds.superadmin}@test.invalid`, username: userIds.superadmin, passwordHash: "test-only", role: "SUPERADMIN" },
      { id: userIds.finance, name: "Rule Finance", email: `${userIds.finance}@test.invalid`, username: userIds.finance, passwordHash: "test-only", role: "FINANCE", hubId },
      { id: userIds.financeOtherHub, name: "Other Hub Finance", email: `${userIds.financeOtherHub}@test.invalid`, username: userIds.financeOtherHub, passwordHash: "test-only", role: "FINANCE", hubId: otherHubId },
      { id: userIds.operations, name: "Rule Operations", email: `${userIds.operations}@test.invalid`, username: userIds.operations, passwordHash: "test-only", role: "OPERATIONS_MANAGER", hubId },
      { id: userIds.auditor, name: "Rule Auditor", email: `${userIds.auditor}@test.invalid`, username: userIds.auditor, passwordHash: "test-only", role: "AUDITOR", hubId },
      { id: userIds.unscopedAuditor, name: "Unscoped Auditor", email: `${userIds.unscopedAuditor}@test.invalid`, username: userIds.unscopedAuditor, passwordHash: "test-only", role: "AUDITOR" },
      { id: userIds.dispatcher, name: "Rule Dispatcher", email: `${userIds.dispatcher}@test.invalid`, username: userIds.dispatcher, passwordHash: "test-only", role: "DISPATCHER", hubId },
      { id: userIds.percentageRider, name: "Percentage Rider", email: `${userIds.percentageRider}@test.invalid`, username: userIds.percentageRider, passwordHash: "test-only", role: "RIDER", hubId },
      { id: userIds.salaryRider, name: "Salary Rider", email: `${userIds.salaryRider}@test.invalid`, username: userIds.salaryRider, passwordHash: "test-only", role: "RIDER", hubId },
      { id: userIds.otherHubRider, name: "Other Hub Rider", email: `${userIds.otherHubRider}@test.invalid`, username: userIds.otherHubRider, passwordHash: "test-only", role: "RIDER", hubId: otherHubId },
      { id: userIds.scheduledSuccessorRider, name: "Scheduled Successor Rider", email: `${userIds.scheduledSuccessorRider}@test.invalid`, username: userIds.scheduledSuccessorRider, passwordHash: "test-only", role: "RIDER", hubId },
      { id: userIds.duplicateSuccessorRider, name: "Duplicate Successor Rider", email: `${userIds.duplicateSuccessorRider}@test.invalid`, username: userIds.duplicateSuccessorRider, passwordHash: "test-only", role: "RIDER", hubId },
      { id: userIds.unauthorizedSuccessorRider, name: "Unauthorized Successor Rider", email: `${userIds.unauthorizedSuccessorRider}@test.invalid`, username: userIds.unauthorizedSuccessorRider, passwordHash: "test-only", role: "RIDER", hubId },
      { id: userIds.concurrentSuccessorRider, name: "Concurrent Successor Rider", email: `${userIds.concurrentSuccessorRider}@test.invalid`, username: userIds.concurrentSuccessorRider, passwordHash: "test-only", role: "RIDER", hubId },
      { id: userIds.pastSuccessorRider, name: "Past Successor Rider", email: `${userIds.pastSuccessorRider}@test.invalid`, username: userIds.pastSuccessorRider, passwordHash: "test-only", role: "RIDER", hubId },
    ] });
    await prisma.rider.createMany({ data: [
      { id: riderIds.percentage, userId: userIds.percentageRider, hubId, payModel: "PERCENTAGE", commissionRateBps: 4_000 },
      { id: riderIds.salary, userId: userIds.salaryRider, hubId, payModel: "SALARY", monthlySalary: 300_000 },
      { id: riderIds.otherHub, userId: userIds.otherHubRider, hubId: otherHubId, payModel: "PERCENTAGE", commissionRateBps: 4_000 },
      { id: riderIds.scheduledSuccessor, userId: userIds.scheduledSuccessorRider, hubId, payModel: "PERCENTAGE", commissionRateBps: 4_000 },
      { id: riderIds.duplicateSuccessor, userId: userIds.duplicateSuccessorRider, hubId, payModel: "PERCENTAGE", commissionRateBps: 4_000 },
      { id: riderIds.unauthorizedSuccessor, userId: userIds.unauthorizedSuccessorRider, hubId, payModel: "PERCENTAGE", commissionRateBps: 4_000 },
      { id: riderIds.concurrentSuccessor, userId: userIds.concurrentSuccessorRider, hubId, payModel: "PERCENTAGE", commissionRateBps: 4_000 },
      { id: riderIds.pastSuccessor, userId: userIds.pastSuccessorRider, hubId, payModel: "PERCENTAGE", commissionRateBps: 4_000 },
    ] });
    await prisma.regionState.create({ data: { id: regionId, code: `M3R-${suffix}`, nameEn: "M3 Region", nameMy: "" } });
    await prisma.district.create({ data: { id: districtId, code: `M3D-${suffix}`, regionStateId: regionId, nameEn: "M3 District", nameMy: "" } });
    await prisma.township.createMany({ data: [
      { id: townshipId, code: `M3T-${suffix}`, districtId, nameEn: "M3 Township", nameMy: "မြို့နယ်", deliveryFee: 10_000 },
      { id: otherTownshipId, code: `M3T2-${suffix}`, districtId, nameEn: "M3 Other Township", nameMy: "အခြားမြို့နယ်", deliveryFee: 10_000 },
      { id: noFeeTownshipId, code: `M3T3-${suffix}`, districtId, nameEn: "M3 No Fee Township", nameMy: "", deliveryFee: null },
    ] });
  });

  afterAll(async () => {
    await prisma.riderCompensationRuleAudit.deleteMany({ where: { rule: { riderId: { in: Object.values(riderIds) } } } });
    await prisma.riderCompensationRule.deleteMany({ where: { riderId: { in: Object.values(riderIds) } } });
    await prisma.userAdminAudit.deleteMany({ where: { targetUserId: { in: [userIds.salaryRider] } } });
    await prisma.rider.deleteMany({ where: { id: { in: Object.values(riderIds) } } });
    await prisma.township.deleteMany({ where: { id: { in: [townshipId, otherTownshipId, noFeeTownshipId] } } });
    await prisma.district.deleteMany({ where: { id: districtId } });
    await prisma.regionState.deleteMany({ where: { id: regionId } });
    await prisma.user.deleteMany({ where: { id: { in: Object.values(userIds) } } });
    await prisma.hub.deleteMany({ where: { id: { in: [hubId, otherHubId] } } });
  });

  test("persists versioned rules, preserves earlier versions, rejects inclusive overlaps, and records history", async () => {
    const first = await createRiderCompensationRule(rule("2030-01-01", "2030-01-31"), actor("finance"));
    expect(first).toMatchObject({ riderId: riderIds.percentage, townshipId, version: 1, method: "PERCENTAGE", percentageRateBps: 4_000, status: "SCHEDULED" });
    expect(first.effectiveFrom).toBe("2030-01-01");
    expect(first.effectiveTo).toBe("2030-01-31");
    const originalSnapshot = await prisma.riderCompensationRule.findUniqueOrThrow({ where: { id: first.id } });

    const second = await createRiderCompensationRuleVersion(first.id, {
      method: "FIXED", fixedUnit: "PER_PARCEL", baseAmount: 1_500, effectiveFrom: "2030-02-01",
    }, actor("finance"));
    expect(second).toMatchObject({ version: 2, method: "FIXED", fixedUnit: "PER_PARCEL", baseAmount: 1_500, status: "SCHEDULED" });
    await expect(prisma.riderCompensationRule.findUniqueOrThrow({ where: { id: first.id } })).resolves.toEqual(originalSnapshot);
    await expect(createRiderCompensationRuleVersion(first.id, {
      method: "PERCENTAGE", percentageRateBps: 5_000, effectiveFrom: "2030-01-31", effectiveTo: "2030-02-01",
    }, actor("finance"))).rejects.toMatchObject({ code: "COMPENSATION_RULE_OVERLAP" });

    const history = await getRiderCompensationRuleHistory(first.id, actor("auditor"));
    expect(history.map((item) => item.version)).toEqual([2, 1]);
    expect(history[1]?.audits).toEqual(expect.arrayContaining([
      expect.objectContaining({ action: "CREATED", actorId: userIds.finance, createdAt: expect.any(Date) }),
    ]));
    expect(history[0]?.audits).toEqual(expect.arrayContaining([
      expect.objectContaining({ action: "VERSION_CREATED", actorId: userIds.finance, createdAt: expect.any(Date) }),
    ]));

    await deactivateRiderCompensationRule(second.id, actor("finance"));
    const deactivated = await getRiderCompensationRuleHistory(first.id, actor("operations"));
    expect(deactivated[0]).toMatchObject({ active: false, status: "INACTIVE" });
    expect(deactivated[0]?.audits).toEqual(expect.arrayContaining([
      expect.objectContaining({ action: "DEACTIVATED", actorId: userIds.finance, createdAt: expect.any(Date) }),
    ]));
  });

  test("schedules a successor to an open-ended rule at an inclusive local-day boundary", async () => {
    const predecessor = await createRiderCompensationRule({ ...rule("2041-01-01"), riderId: riderIds.scheduledSuccessor }, actor("finance"));
    const original = await prisma.riderCompensationRule.findUniqueOrThrow({ where: { id: predecessor.id } });
    const successor = await createRiderCompensationRuleVersion(predecessor.id, {
      method: "PERCENTAGE", percentageRateBps: 6_000, effectiveFrom: "2041-02-01",
    }, actor("finance"));

    expect(successor).toMatchObject({ version: 2, effectiveFrom: "2041-02-01", effectiveTo: null, status: "SCHEDULED" });
    const closedPredecessor = await prisma.riderCompensationRule.findUniqueOrThrow({ where: { id: predecessor.id } });
    expect(closedPredecessor.effectiveFrom).toEqual(original.effectiveFrom);
    expect(closedPredecessor.effectiveTo).toEqual(businessDateUtcBoundary("2041-01-31", env.hubTimezone));
    expect(closedPredecessor.active).toBe(true);

    const predecessorHistory = (await getRiderCompensationRuleHistory(predecessor.id, actor("auditor"))).find((row) => row.id === predecessor.id);
    const transitionAudit = predecessorHistory?.audits?.find((audit) => audit.action === "SUCCESSOR_SCHEDULED");
    expect(transitionAudit).toMatchObject({ actorId: userIds.finance });
    expect(JSON.parse(transitionAudit!.beforeJson!)).toMatchObject({ effectiveFrom: original.effectiveFrom.toISOString(), effectiveTo: null });
    expect(new Date(JSON.parse(transitionAudit!.afterJson!).effectiveTo).toISOString()).toBe(businessDateUtcBoundary("2041-01-31", env.hubTimezone).toISOString());

    const inputs = { riderId: riderIds.scheduledSuccessor, townshipId, eligibleParcelCount: 1, feeBase: 100 };
    await expect(previewRiderCompensationRule({ ...inputs, previewDate: "2041-01-31" }, actor("finance")))
      .resolves.toMatchObject({ selectedRule: { id: predecessor.id }, percentageComponent: 4_000 });
    await expect(previewRiderCompensationRule({ ...inputs, previewDate: "2041-02-01" }, actor("finance")))
      .resolves.toMatchObject({ selectedRule: { id: successor.id }, percentageComponent: 6_000 });
    await expect(previewRiderCompensationRule({ ...inputs, previewDate: "2041-01-31" }, actor("finance")))
      .resolves.toMatchObject({ selectedRule: { id: predecessor.id } });
  });

  test("rejects duplicate or conflicting successors without changing the predecessor", async () => {
    const predecessor = await createRiderCompensationRule({ ...rule("2042-01-01"), riderId: riderIds.duplicateSuccessor }, actor("finance"));
    const successorInput = { method: "FIXED" as const, fixedUnit: "PER_DELIVERY" as const, baseAmount: 900, effectiveFrom: "2042-02-01" };
    const versionCountBefore = await prisma.riderCompensationRule.count({ where: { riderId: riderIds.duplicateSuccessor, townshipId } });
    const first = await createRiderCompensationRuleVersion(predecessor.id, successorInput, actor("finance"));
    const predecessorAfterFirst = await prisma.riderCompensationRule.findUniqueOrThrow({ where: { id: predecessor.id } });

    await expect(createRiderCompensationRuleVersion(predecessor.id, successorInput, actor("finance")))
      .rejects.toMatchObject({ code: "COMPENSATION_RULE_OVERLAP" });
    await expect(createRiderCompensationRuleVersion(predecessor.id, { ...successorInput, effectiveFrom: "2042-03-01" }, actor("finance")))
      .rejects.toMatchObject({ code: "COMPENSATION_RULE_OVERLAP" });
    await expect(prisma.riderCompensationRule.findUniqueOrThrow({ where: { id: predecessor.id } }))
      .resolves.toEqual(predecessorAfterFirst);
    expect(await prisma.riderCompensationRule.count({ where: { riderId: riderIds.duplicateSuccessor, townshipId } })).toBe(versionCountBefore + 1);
    expect(first.version).toBe(2);
  });

  test("rejects unauthorized and nonempty-period-violating successor transitions", async () => {
    const predecessor = await createRiderCompensationRule({ ...rule("2043-02-01"), riderId: riderIds.unauthorizedSuccessor }, actor("finance"));
    await expect(createRiderCompensationRuleVersion(predecessor.id, {
      method: "PERCENTAGE", percentageRateBps: 6_000, effectiveFrom: "2043-03-01",
    }, actor("operations"))).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(createRiderCompensationRuleVersion(predecessor.id, {
      method: "PERCENTAGE", percentageRateBps: 6_000, effectiveFrom: "2043-02-01",
    }, actor("finance"))).rejects.toMatchObject({ code: "INVALID_SUCCESSOR_EFFECTIVE_DATE" });
    await expect(prisma.riderCompensationRule.findUniqueOrThrow({ where: { id: predecessor.id } }))
      .resolves.toMatchObject({ effectiveFrom: businessDateUtcBoundary("2043-02-01", env.hubTimezone), effectiveTo: null });
  });

  test("rejects a past successor date without changing historical rule or audit state", async () => {
    const predecessor = await prisma.riderCompensationRule.create({ data: {
      riderId: riderIds.pastSuccessor, townshipId, version: 1, method: "PERCENTAGE", percentageRateBps: 4_000,
      effectiveFrom: businessDateUtcBoundary("2000-01-01", env.hubTimezone), createdById: userIds.finance,
    } });
    await prisma.riderCompensationRuleAudit.create({ data: { ruleId: predecessor.id, actorId: userIds.finance, action: "CREATED", afterJson: JSON.stringify(predecessor) } });
    const before = await prisma.riderCompensationRule.findUniqueOrThrow({ where: { id: predecessor.id } });
    const ruleCountBefore = await prisma.riderCompensationRule.count({ where: { riderId: riderIds.pastSuccessor, townshipId } });
    const auditCountBefore = await prisma.riderCompensationRuleAudit.count({ where: { ruleId: predecessor.id } });
    const pastDate = new Date(`${localToday()}T00:00:00.000Z`);
    pastDate.setUTCDate(pastDate.getUTCDate() - 1);
    const effectiveFrom = pastDate.toISOString().slice(0, 10);

    await expect(createRiderCompensationRuleVersion(predecessor.id, {
      method: "PERCENTAGE", percentageRateBps: 6_000, effectiveFrom,
    }, actor("finance"))).rejects.toMatchObject({ code: "DELIVERY_FEE_HISTORY_UNAVAILABLE" });

    await expect(prisma.riderCompensationRule.findUniqueOrThrow({ where: { id: predecessor.id } })).resolves.toEqual(before);
    expect(await prisma.riderCompensationRule.count({ where: { riderId: riderIds.pastSuccessor, townshipId } })).toBe(ruleCountBefore);
    expect(await prisma.riderCompensationRuleAudit.count({ where: { ruleId: predecessor.id } })).toBe(auditCountBefore);
  });

  test("allows only one concurrent scheduled successor for an open-ended rule", async () => {
    const predecessor = await createRiderCompensationRule({ ...rule("2044-01-01"), riderId: riderIds.concurrentSuccessor }, actor("finance"));
    const results = await Promise.allSettled([
      createRiderCompensationRuleVersion(predecessor.id, { method: "PERCENTAGE", percentageRateBps: 5_000, effectiveFrom: "2044-02-01" }, actor("finance")),
      createRiderCompensationRuleVersion(predecessor.id, { method: "FIXED", fixedUnit: "PER_DELIVERY", baseAmount: 1_000, effectiveFrom: "2044-03-01" }, actor("finance")),
    ]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((result) => result.status === "rejected")).toHaveLength(1);
    const rejected = results.find((result): result is PromiseRejectedResult => result.status === "rejected")!;
    expect(["COMPENSATION_RULE_CONFLICT", "COMPENSATION_RULE_OVERLAP"]).toContain(rejected.reason?.code);
    const versions = await prisma.riderCompensationRule.findMany({ where: { riderId: riderIds.concurrentSuccessor, townshipId }, orderBy: { version: "asc" } });
    expect(versions.filter((version) => version.version >= 2)).toHaveLength(1);
    expect(await prisma.riderCompensationRuleAudit.count({ where: { rule: { riderId: riderIds.concurrentSuccessor, townshipId } } })).toBe(3);
  });

  test("stores effective dates at Asia/Yangon local-day boundaries and exposes derived lifecycle states", async () => {
    const today = localToday();
    const active = await createRiderCompensationRule(rule(today, today), actor("superadmin"));
    const scheduled = await createRiderCompensationRule({ ...rule("2099-01-01"), townshipId: otherTownshipId }, actor("superadmin"));
    const expiredRaw = await prisma.riderCompensationRule.create({ data: {
      riderId: riderIds.otherHub, townshipId: otherTownshipId, version: 1, method: "PERCENTAGE",
      percentageRateBps: 4_000, effectiveFrom: businessDateUtcBoundary("2020-01-01", env.hubTimezone),
      effectiveTo: businessDateUtcBoundary("2020-01-02", env.hubTimezone), createdById: userIds.superadmin,
    } });
    const expired = (await listRiderCompensationRules({ riderId: riderIds.otherHub }, actor("superadmin"))).find((item) => item.id === expiredRaw.id)!;
    const stored = await prisma.riderCompensationRule.findUniqueOrThrow({ where: { id: active.id } });
    expect(stored.effectiveFrom.toISOString()).toBe(businessDateUtcBoundary(today, env.hubTimezone).toISOString());
    expect(stored.effectiveTo?.toISOString()).toBe(businessDateUtcBoundary(today, env.hubTimezone).toISOString());
    expect(active.status).toBe("ACTIVE");
    expect(scheduled.status).toBe("SCHEDULED");
    expect(expired.status).toBe("EXPIRED");
  });

  test("validates applicable fields and rejects invalid date ranges and method combinations", async () => {
    await expect(createRiderCompensationRule({
      riderId: riderIds.percentage, townshipId, method: "FIXED", effectiveFrom: "2040-01-01", baseAmount: 1_000,
    }, actor("finance"))).rejects.toMatchObject({ code: "INVALID_FIXED_UNIT" });
    await expect(createRiderCompensationRule({
      riderId: riderIds.percentage, townshipId, method: "PERCENTAGE", percentageRateBps: 5_000, fixedUnit: "PER_DELIVERY", effectiveFrom: "2040-01-01",
    }, actor("finance"))).rejects.toMatchObject({ code: "INVALID_COMPENSATION_RULE" });
    await expect(createRiderCompensationRule({
      riderId: riderIds.percentage, townshipId, method: "HYBRID", fixedUnit: "BASE_PLUS_ADDITIONAL", baseAmount: 2_000, additionalParcelAmount: 500, percentageRateBps: 3_000, effectiveFrom: "2040-01-02", effectiveTo: "2040-01-01",
    }, actor("finance"))).rejects.toMatchObject({ code: "INVALID_EFFECTIVE_PERIOD" });
    await expect(createRiderCompensationRule({
      riderId: riderIds.percentage, townshipId, method: "PERCENTAGE", percentageRateBps: 5_000, effectiveFrom: "2040-02-30",
    }, actor("finance"))).rejects.toMatchObject({ code: "INVALID_DATE" });

    const hybrid = await createRiderCompensationRule({
      riderId: riderIds.otherHub, townshipId: otherTownshipId, method: "HYBRID", fixedUnit: "BASE_PLUS_ADDITIONAL",
      baseAmount: 2_000, additionalParcelAmount: 500, percentageRateBps: 3_000, effectiveFrom: "2040-01-01",
    }, actor("superadmin"));
    expect(hybrid).toMatchObject({ method: "HYBRID", fixedUnit: "BASE_PLUS_ADDITIONAL", baseAmount: 2_000, additionalParcelAmount: 500, percentageRateBps: 3_000 });
  });

  test("previews percentage, fixed, and hybrid calculations with half-up rounding and no persisted side effects", async () => {
    const rulesBefore = await prisma.riderCompensationRule.count();
    const auditsBefore = await prisma.riderCompensationRuleAudit.count();
    const journalsBefore = await prisma.journalEntry.count();
    const previewBase = { riderId: riderIds.percentage, townshipId, previewDate: "2035-03-01", eligibleParcelCount: 1, feeBase: 1 };

    await expect(previewRiderCompensationRule({ ...previewBase, method: "PERCENTAGE", percentageRateBps: 5_000 }, actor("operations")))
      .resolves.toMatchObject({ nonPosting: true, financialSideEffects: false, feeBase: 10_000, maxCompensation: 10_000, withinFeeLimit: true, fixedComponent: 0, percentageComponent: 5_000, finalAmount: 5_000, rounding: { method: "NEAREST_WHOLE_MMK_HALF_UP", denominator: 10_000 } });
    await expect(previewRiderCompensationRule({ ...previewBase, eligibleParcelCount: 3, feeBase: 0, method: "FIXED", fixedUnit: "PER_DELIVERY", baseAmount: 900 }, actor("operations")))
      .resolves.toMatchObject({ fixedComponent: 900, percentageComponent: 0, finalAmount: 900 });
    await expect(previewRiderCompensationRule({ ...previewBase, eligibleParcelCount: 3, feeBase: 0, method: "FIXED", fixedUnit: "PER_PARCEL", baseAmount: 1_200 }, actor("auditor")))
      .resolves.toMatchObject({ fixedComponent: 3_600, percentageComponent: 0, finalAmount: 3_600 });
    await expect(previewRiderCompensationRule({ ...previewBase, eligibleParcelCount: 3, feeBase: 2_000, method: "HYBRID", fixedUnit: "BASE_PLUS_ADDITIONAL", baseAmount: 1_000, additionalParcelAmount: 500, percentageRateBps: 2_500 }, actor("finance")))
      .resolves.toMatchObject({ fixedComponent: 2_000, percentageComponent: 2_500, finalAmount: 4_500, selectedRule: { status: "PROPOSED" } });

    expect(await prisma.riderCompensationRule.count()).toBe(rulesBefore);
    expect(await prisma.riderCompensationRuleAudit.count()).toBe(auditsBefore);
    expect(await prisma.journalEntry.count()).toBe(journalsBefore);
  });

  test("fails closed for historical fee previews and rules ending before the hub-local current date", async () => {
    const yesterday = new Date(`${localToday()}T00:00:00.000Z`);
    yesterday.setUTCDate(yesterday.getUTCDate() - 1);
    const pastDate = yesterday.toISOString().slice(0, 10);
    await expect(previewRiderCompensationRule({
      townshipId, method: "FIXED", fixedUnit: "PER_DELIVERY", baseAmount: 500,
      previewDate: pastDate, eligibleParcelCount: 1,
    }, actor("superadmin"))).rejects.toMatchObject({ code: "DELIVERY_FEE_HISTORY_UNAVAILABLE" });
    await expect(createRiderCompensationRule({
      ...rule(pastDate, pastDate),
    }, actor("finance"))).rejects.toMatchObject({ code: "DELIVERY_FEE_HISTORY_UNAVAILABLE" });
  });

  test("reports percentage, fixed, and hybrid preview amounts above the server township fee", async () => {
    const preview = (method: string, values: Record<string, unknown>) => request(app)
      .post("/api/v1/finance/rider-compensation-rules/preview")
      .set("Authorization", `Bearer ${token("superadmin")}`)
      .send({ townshipId, method, previewDate: "2035-03-01", eligibleParcelCount: 1, feeBase: 1, ...values });
    const percentage = await preview("PERCENTAGE", { percentageRateBps: 10_001 });
    const fixed = await preview("FIXED", { fixedUnit: "PER_DELIVERY", baseAmount: 10_001 });
    const hybrid = await preview("HYBRID", { fixedUnit: "PER_DELIVERY", baseAmount: 5_000, percentageRateBps: 5_001 });
    for (const response of [percentage, fixed, hybrid]) expect(response.status).toBe(200);
    for (const response of [percentage, fixed, hybrid]) expect(response.body.data).toMatchObject({ feeBase: 10_000, maxCompensation: 10_000, withinFeeLimit: false, compensationUnit: "FIRST_PARCEL" });
  });

  test("preview flags an over-limit BASE_PLUS_ADDITIONAL component even when its first parcel is under the fee", async () => {
    const response = await request(app).post("/api/v1/finance/rider-compensation-rules/preview")
      .set("Authorization", `Bearer ${token("superadmin")}`)
      .send({ townshipId, method: "HYBRID", fixedUnit: "BASE_PLUS_ADDITIONAL", baseAmount: 1_000,
        additionalParcelAmount: 10_001, percentageRateBps: 0, previewDate: "2035-03-01", eligibleParcelCount: 1 });
    expect(response.status).toBe(200);
    expect(response.body.data).toMatchObject({
      feeBase: 10_000, finalAmount: 1_000, withinFeeLimit: false,
      offendingAmount: 10_001, compensationUnit: "ADDITIONAL_PARCEL",
    });
  });

  test("configuration preview derives the fee from Township and rejects non-superadmin drafts", async () => {
    const body = { townshipId, method: "FIXED", fixedUnit: "PER_DELIVERY", baseAmount: 10_000, previewDate: "2035-03-01", eligibleParcelCount: 1, feeBase: 1 };
    const response = await request(app).post("/api/v1/finance/rider-compensation-rules/preview").set("Authorization", `Bearer ${token("superadmin")}`).send(body);
    expect(response.status).toBe(200);
    expect(response.body.data).toMatchObject({ rider: null, feeBase: 10_000, maxCompensation: 10_000, withinFeeLimit: true, finalAmount: 10_000 });
    const forbidden = await request(app).post("/api/v1/finance/rider-compensation-rules/preview").set("Authorization", `Bearer ${token("operations")}`).send(body);
    expect(forbidden.status).toBe(403);
  });

  test("enforces roles and hub scope for rules, history, and the salary-only opt-in", async () => {
    const restricted = await createRiderCompensationRule(rule("2095-01-01", "2095-12-31"), actor("finance"));
    await expect(createRiderCompensationRule(rule("2096-01-01"), actor("operations"))).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(createRiderCompensationRule(rule("2096-01-01"), actor("auditor"))).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(listRiderCompensationRules({ riderId: riderIds.otherHub }, actor("finance"))).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(listRiderCompensationRules({}, actor("unscopedAuditor"))).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(createRiderCompensationRule({ ...rule("2096-01-01"), riderId: riderIds.otherHub }, actor("finance"))).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(setRiderVariableCompensation(riderIds.salary, true, actor("dispatcher"))).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(setRiderVariableCompensation(riderIds.salary, true, actor("financeOtherHub"))).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(getRiderCompensationRuleHistory(restricted.id, actor("auditor"))).resolves.toEqual(expect.arrayContaining([
      expect.objectContaining({ id: restricted.id, createdById: userIds.finance }),
    ]));
  });

  test("requires audited salary-only opt-in before preview and records enabled/disabled history", async () => {
    const salaryRule = await createRiderCompensationRule({
      riderId: riderIds.salary, townshipId, method: "PERCENTAGE", percentageRateBps: 2_500, effectiveFrom: "2097-01-01",
    }, actor("finance"));
    await expect(previewRiderCompensationRule({
      riderId: riderIds.salary, townshipId, ruleId: salaryRule.id, previewDate: "2097-01-01", eligibleParcelCount: 1, feeBase: 8_000,
    }, actor("finance"))).rejects.toMatchObject({ code: "SALARY_VARIABLE_COMPENSATION_DISABLED" });

    await expect(setRiderVariableCompensation(riderIds.salary, true, actor("operations"))).resolves.toEqual({ riderId: riderIds.salary, enabled: true, changed: true });
    await expect(previewRiderCompensationRule({
      riderId: riderIds.salary, townshipId, ruleId: salaryRule.id, previewDate: "2097-01-01", eligibleParcelCount: 1, feeBase: 8_000,
    }, actor("finance"))).resolves.toMatchObject({ percentageComponent: 2_500, finalAmount: 2_500 });

    const history = await getRiderVariableCompensationHistory(riderIds.salary, actor("auditor"));
    expect(history).toEqual(expect.arrayContaining([
      expect.objectContaining({ action: "RIDER_VARIABLE_COMPENSATION_ENABLED", actorId: userIds.operations, createdAt: expect.any(Date) }),
    ]));
    await expect(setRiderVariableCompensation(riderIds.percentage, true, actor("finance"))).rejects.toMatchObject({ code: "SALARY_ONLY_OPT_IN" });
    await expect(setRiderVariableCompensation(riderIds.salary, false, actor("superadmin"))).resolves.toMatchObject({ enabled: false, changed: true });
    await expect(getRiderVariableCompensationHistory(riderIds.salary, actor("finance"))).resolves.toEqual(expect.arrayContaining([
      expect.objectContaining({ action: "RIDER_VARIABLE_COMPENSATION_DISABLED", actorId: userIds.superadmin }),
    ]));
  });

  test("exposes the authorized management API and denies writes to view-only roles", async () => {
    const body = { riderId: riderIds.percentage, townshipId, method: "PERCENTAGE", percentageRateBps: 4_000, effectiveFrom: "2098-01-01" };
    const latest = await prisma.riderCompensationRule.findFirst({ where: { riderId: riderIds.percentage, townshipId }, orderBy: { version: "desc" }, select: { version: true } });
    const created = await request(app).post("/api/v1/finance/rider-compensation-rules").set("Authorization", `Bearer ${token("finance")}`).send(body);
    expect(created.status).toBe(201);
    expect(created.body.data).toMatchObject({ riderId: riderIds.percentage, townshipId, version: (latest?.version ?? 0) + 1, method: "PERCENTAGE" });

    const audited = await request(app).get(`/api/v1/finance/rider-compensation-rules/${created.body.data.id}/history`).set("Authorization", `Bearer ${token("auditor")}`);
    expect(audited.status).toBe(200);
    expect(audited.body.data).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: created.body.data.id, createdById: userIds.finance }),
    ]));
    const denied = await request(app).post("/api/v1/finance/rider-compensation-rules").set("Authorization", `Bearer ${token("operations")}`).send(body);
    expect(denied.status).toBe(403);

    const preview = await request(app).post("/api/v1/finance/rider-compensation-rules/preview").set("Authorization", `Bearer ${token("auditor")}`).send({
      riderId: riderIds.percentage, townshipId, method: "PERCENTAGE", percentageRateBps: 5_000,
      previewDate: "2098-02-01", eligibleParcelCount: 1, feeBase: 1,
    });
    expect(preview.status).toBe(200);
    expect(preview.body.data).toMatchObject({ nonPosting: true, feeBase: 10_000, fixedComponent: 0, percentageComponent: 5_000, finalAmount: 5_000 });
  });

  test("rejects unsafe global fee decreases for active or scheduled rules without mutating fees or rules", async () => {
    const effectiveFrom = localToday();
    const currentRule = await createRiderCompensationRule({
      riderId: riderIds.percentage, townshipId: otherTownshipId, method: "FIXED", fixedUnit: "PER_DELIVERY", baseAmount: 2_000, effectiveFrom, effectiveTo: effectiveFrom,
    }, actor("superadmin"));
    const scheduledAdditionalRule = await createRiderCompensationRule({
      riderId: riderIds.concurrentSuccessor, townshipId: otherTownshipId, method: "HYBRID", fixedUnit: "BASE_PLUS_ADDITIONAL",
      baseAmount: 1_000, additionalParcelAmount: 2_000, percentageRateBps: 0, effectiveFrom: "2098-01-01",
    }, actor("superadmin"));
    const before = await prisma.riderCompensationRule.findUniqueOrThrow({ where: { id: currentRule.id } });
    const rejected = await request(app).patch("/api/v1/master-data/locations/townships/delivery-fees")
      .set("Authorization", `Bearer ${token("superadmin")}`).send({ townshipIds: [otherTownshipId], deliveryFee: 1_500 });
    expect(rejected.status).toBe(409);
    expect(rejected.body.error.code).toBe("DELIVERY_FEE_COMPENSATION_CONFLICT");
    expect(rejected.body.error.details.conflicts).toEqual(expect.arrayContaining([
      expect.objectContaining({ riderId: riderIds.percentage, ruleId: currentRule.id, deliveryFee: 1_500, compensation: 2_000 }),
      expect.objectContaining({ riderId: riderIds.concurrentSuccessor, ruleId: scheduledAdditionalRule.id, method: "HYBRID", deliveryFee: 1_500, compensation: 2_000, compensationUnit: "ADDITIONAL_PARCEL" }),
    ]));
    const operationsConflict = await request(app).patch("/api/v1/master-data/locations/townships/delivery-fees")
      .set("Authorization", `Bearer ${token("operations")}`).send({ townshipIds: [otherTownshipId], deliveryFee: 1_500 });
    expect(operationsConflict.status).toBe(409);
    expect(operationsConflict.body.error.details.conflicts).toHaveLength(1);
    expect(operationsConflict.body.error.details.conflicts[0]).toMatchObject({ townshipId: otherTownshipId, townshipName: expect.any(String) });
    expect(operationsConflict.body.error.details.conflicts[0].conflictCount).toBeGreaterThanOrEqual(2);
    expect(JSON.stringify(operationsConflict.body.error.details)).not.toContain(riderIds.percentage);
    expect(JSON.stringify(operationsConflict.body.error.details)).not.toContain(currentRule.id);
    expect(await prisma.township.findUnique({ where: { id: otherTownshipId }, select: { deliveryFee: true } })).toEqual({ deliveryFee: 10_000 });
    expect(await prisma.riderCompensationRule.findUniqueOrThrow({ where: { id: currentRule.id } })).toEqual(before);

    const currentTownship = await prisma.township.findUniqueOrThrow({ where: { id: otherTownshipId }, include: { district: { include: { regionState: true } } } });
    const importAttempt = await request(app).post("/api/v1/master-data/locations/import").set("Authorization", `Bearer ${token("superadmin")}`).send({
      source: "MIMU verified safety fixture", version: "test", rows: [{
        regionCode: currentTownship.district.regionState.code, regionNameEn: currentTownship.district.regionState.nameEn, regionNameMy: currentTownship.district.regionState.nameMy || "Region Myanmar",
        districtCode: currentTownship.district.code, districtNameEn: currentTownship.district.nameEn, districtNameMy: currentTownship.district.nameMy || "District Myanmar",
        townshipCode: currentTownship.code, townshipNameEn: currentTownship.nameEn, townshipNameMy: currentTownship.nameMy, deliveryFee: 1_500,
      }],
    });
    expect(importAttempt.status).toBe(409);
    expect(importAttempt.body.error.code).toBe("DELIVERY_FEE_COMPENSATION_CONFLICT");
    expect(await prisma.township.findUnique({ where: { id: otherTownshipId }, select: { deliveryFee: true } })).toEqual({ deliveryFee: 10_000 });

    const accepted = await request(app).patch("/api/v1/master-data/locations/townships/delivery-fees")
      .set("Authorization", `Bearer ${token("superadmin")}`).send({ townshipIds: [otherTownshipId], deliveryFee: 3_000 });
    expect(accepted.status).toBe(200);
    expect(await prisma.township.findUnique({ where: { id: otherTownshipId }, select: { deliveryFee: true } })).toEqual({ deliveryFee: 3_000 });
    expect(await prisma.riderCompensationRule.findUniqueOrThrow({ where: { id: currentRule.id } })).toEqual(before);
  });

  test("requires a configured fee baseline, while zero-fee zero compensation remains valid", async () => {
    const body = { townshipId: noFeeTownshipId, method: "PERCENTAGE", percentageRateBps: 0, previewDate: localToday(), eligibleParcelCount: 1 };
    const missingFee = await request(app).post("/api/v1/finance/rider-compensation-rules/preview").set("Authorization", `Bearer ${token("superadmin")}`).send(body);
    expect(missingFee.status).toBe(400);
    expect(missingFee.body.error.code).toBe("DELIVERY_FEE_NOT_CONFIGURED");

    const zeroFee = await request(app).patch("/api/v1/master-data/locations/townships/delivery-fees").set("Authorization", `Bearer ${token("superadmin")}`).send({ townshipIds: [noFeeTownshipId], deliveryFee: 0 });
    expect(zeroFee.status).toBe(200);
    const zeroCompensation = await request(app).post("/api/v1/finance/rider-compensation-rules/preview").set("Authorization", `Bearer ${token("superadmin")}`).send(body);
    expect(zeroCompensation.status).toBe(200);
    expect(zeroCompensation.body.data).toMatchObject({ feeBase: 0, maxCompensation: 0, withinFeeLimit: true, finalAmount: 0 });
  });
});
