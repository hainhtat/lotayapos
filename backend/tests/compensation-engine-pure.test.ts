import { calculateCompensation } from "../src/services/compensation/calculator.js";
import { CompensationError } from "../src/services/compensation/errors.js";
import {
  linkedGroupCompensationEventKey,
  parcelCompensationEventKey,
  partialCompensationEventKey,
} from "../src/services/compensation/event-identity.js";
import { resolveCompensationRule } from "../src/services/compensation/rule-resolver.js";
import { assertCompensationStateTransition, canTransitionCompensationState } from "../src/services/compensation/state-transitions.js";
import type { CompensationRuleSnapshot } from "../src/services/compensation/types.js";

const maxInt = 2_147_483_647;

function rule(overrides: Partial<CompensationRuleSnapshot> = {}): CompensationRuleSnapshot {
  return {
    id: "rule-1",
    riderId: "rider-1",
    townshipId: "township-1",
    version: 1,
    active: true,
    effectiveFrom: "2025-03-01",
    effectiveTo: "2025-03-31",
    method: "PERCENTAGE",
    fixedUnit: null,
    baseAmount: null,
    additionalParcelAmount: null,
    percentageRateBps: 4_000,
    ...overrides,
  };
}

function resolve(candidates: CompensationRuleSnapshot[], eventAt = "2025-03-01T12:00:00.000Z", timeZone = "UTC") {
  return resolveCompensationRule({ riderId: "rider-1", townshipId: "township-1", eventAt, timeZone, candidates });
}

function expectCode(action: () => unknown, code: CompensationError["code"]) {
  try {
    action();
    throw new Error(`Expected CompensationError ${code}`);
  } catch (error) {
    expect(error).toBeInstanceOf(CompensationError);
    expect((error as CompensationError).code).toBe(code);
  }
}

describe("pure rider compensation rule resolver", () => {
  test("includes exact effective start and end dates", () => {
    const candidate = rule();
    expect(resolve([candidate], "2025-03-01T00:00:00.000Z").rule.id).toBe(candidate.id);
    expect(resolve([candidate], "2025-03-31T23:59:59.999Z").rule.id).toBe(candidate.id);
  });

  test.each([
    ["before the effective period", "2025-02-28T23:59:59.999Z"],
    ["after the effective period", "2025-04-01T00:00:00.000Z"],
  ])("returns MISSING_RULE for an event %s", (_label, eventAt) => {
    expectCode(() => resolve([rule()], eventAt as string), "MISSING_RULE");
  });

  test("derives the business date in the hub timezone at a year boundary", () => {
    const candidate = rule({ effectiveFrom: "2025-01-01", effectiveTo: null });
    const result = resolve([candidate], "2024-12-31T17:30:00.000Z", "Asia/Yangon");
    expect(result.businessDate).toBe("2025-01-01");
    expect(result.timeZone).toBe("Asia/Yangon");
  });

  test("converts rule date boundaries stored as UTC instants using the hub timezone", () => {
    const candidate = rule({
      effectiveFrom: new Date("2025-02-28T17:30:00.000Z"),
      effectiveTo: new Date("2025-03-30T17:30:00.000Z"),
    });
    expect(resolve([candidate], "2025-03-31T16:59:59.999Z", "Asia/Yangon").businessDate).toBe("2025-03-31");
  });

  test("rejects inactive, ambiguous, malformed-period and invalid-timezone candidates", () => {
    expectCode(() => resolve([rule({ active: false })]), "INACTIVE_RULE");
    expectCode(() => resolve([rule(), rule({ id: "rule-2" })]), "AMBIGUOUS_RULE");
    expectCode(() => resolve([rule({ effectiveFrom: "2025-03-31", effectiveTo: "2025-03-01" })]), "INVALID_RULE_PERIOD");
    expectCode(() => resolve([rule()], "2025-03-01T12:00:00Z", "Mars/Olympus_Mons"), "INVALID_TIME_ZONE");
  });

  test("rejects missing rider, township and invalid timestamps", () => {
    expectCode(() => resolveCompensationRule({ riderId: null, townshipId: "township-1", eventAt: new Date(), timeZone: "UTC", candidates: [] }), "MISSING_RIDER");
    expectCode(() => resolveCompensationRule({ riderId: "rider-1", townshipId: "", eventAt: new Date(), timeZone: "UTC", candidates: [] }), "MISSING_TOWNSHIP");
    expectCode(() => resolve([rule()], "not-a-date"), "INVALID_EVENT_TIMESTAMP");
    expectCode(() => resolve([rule()], "2025-03-01T12:00:00"), "INVALID_EVENT_TIMESTAMP");
  });

  test("ignores candidates outside the completing rider and event township", () => {
    expectCode(() => resolve([rule({ riderId: "other-rider" })]), "MISSING_RULE");
    expectCode(() => resolve([rule({ townshipId: "other-township" })]), "MISSING_RULE");
  });
});

describe("pure rider compensation calculator", () => {
  test("calculates PERCENTAGE with the approved half-up formula", () => {
    const result = calculateCompensation({ rule: rule(), eligibleParcelCount: 1, feeSnapshot: 3_000 });
    expect(result).toMatchObject({ fixedComponent: 0, percentageComponent: 1_200, finalAmount: 1_200, feeCeiling: { maximumAmount: 3_000, withinFeeLimit: true } });
    expect(result.rounding).toEqual({ method: "NEAREST_WHOLE_MMK_HALF_UP", percentageNumerator: "12000000", denominator: 10_000 });
  });

  test.each([
    ["PER_DELIVERY", 1_000, null, 3, 1_000],
    ["PER_PARCEL", 600, null, 3, 1_800],
    ["BASE_PLUS_ADDITIONAL", 1_200, 400, 3, 2_000],
  ] as const)("calculates FIXED %s", (fixedUnit, baseAmount, additionalParcelAmount, eligibleParcelCount, expected) => {
    const result = calculateCompensation({
      rule: { method: "FIXED", fixedUnit, baseAmount, additionalParcelAmount, percentageRateBps: null },
      eligibleParcelCount,
      feeSnapshot: 8_000,
    });
    expect(result).toMatchObject({ fixedComponent: expected, percentageComponent: 0, finalAmount: expected });
  });

  test("calculates HYBRID as the existing fixed component plus percentage component", () => {
    const result = calculateCompensation({
      rule: { method: "HYBRID", fixedUnit: "BASE_PLUS_ADDITIONAL", baseAmount: 1_000, additionalParcelAmount: 500, percentageRateBps: 2_000 },
      eligibleParcelCount: 2,
      feeSnapshot: 5_000,
    });
    expect(result).toMatchObject({ fixedComponent: 1_500, percentageComponent: 1_000, finalAmount: 2_500 });
  });

  test("rounds exact half up and accepts exact fee-ceiling equality", () => {
    const result = calculateCompensation({
      rule: { method: "PERCENTAGE", fixedUnit: null, baseAmount: null, additionalParcelAmount: null, percentageRateBps: 20 },
      eligibleParcelCount: 1,
      feeSnapshot: 1_250,
    });
    expect(result.percentageComponent).toBe(3);
    expect(result.finalAmount).toBe(3);
  });

  test("rejects one MMK above the fee, missing fee, and positive compensation on a zero fee", () => {
    expectCode(() => calculateCompensation({
      rule: { method: "FIXED", fixedUnit: "PER_DELIVERY", baseAmount: 1_001, additionalParcelAmount: null, percentageRateBps: null },
      eligibleParcelCount: 1,
      feeSnapshot: 1_000,
    }), "COMPENSATION_EXCEEDS_FEE");
    expectCode(() => calculateCompensation({ rule: rule(), eligibleParcelCount: 1, feeSnapshot: null }), "MISSING_FEE_SNAPSHOT");
    expectCode(() => calculateCompensation({
      rule: { method: "FIXED", fixedUnit: "PER_DELIVERY", baseAmount: 1, additionalParcelAmount: null, percentageRateBps: null },
      eligibleParcelCount: 1,
      feeSnapshot: 0,
    }), "COMPENSATION_EXCEEDS_FEE");
    expect(calculateCompensation({
      rule: { method: "FIXED", fixedUnit: "PER_DELIVERY", baseAmount: 0, additionalParcelAmount: null, percentageRateBps: null },
      eligibleParcelCount: 1,
      feeSnapshot: 0,
    }).finalAmount).toBe(0);
  });

  test("rejects negative amounts, invalid methods/units and counts", () => {
    expectCode(() => calculateCompensation({
      rule: { method: "FIXED", fixedUnit: "PER_DELIVERY", baseAmount: -1, additionalParcelAmount: null, percentageRateBps: null },
      eligibleParcelCount: 1,
      feeSnapshot: 100,
    }), "NEGATIVE_AMOUNT");
    expectCode(() => calculateCompensation({ rule: { ...rule(), method: "UNKNOWN" }, eligibleParcelCount: 1, feeSnapshot: 100 }), "INVALID_COMPENSATION_METHOD");
    expectCode(() => calculateCompensation({
      rule: { method: "FIXED", fixedUnit: "UNKNOWN", baseAmount: 1, additionalParcelAmount: null, percentageRateBps: null },
      eligibleParcelCount: 1,
      feeSnapshot: 100,
    }), "INVALID_FIXED_UNIT");
    expectCode(() => calculateCompensation({ rule: rule(), eligibleParcelCount: 0, feeSnapshot: 100 }), "INVALID_ELIGIBLE_PARCEL_COUNT");
  });

  test("uses BigInt intermediates and accepts the maximum Prisma Int amount", () => {
    const result = calculateCompensation({
      rule: { method: "PERCENTAGE", fixedUnit: null, baseAmount: null, additionalParcelAmount: null, percentageRateBps: 10_000 },
      eligibleParcelCount: 1,
      feeSnapshot: maxInt,
    });
    expect(result.finalAmount).toBe(maxInt);
    expect(result.rounding.percentageNumerator).toBe((BigInt(maxInt) * 10_000n).toString());
  });

  test("rejects overflow after BigInt calculation without converting the unsafe intermediate", () => {
    expectCode(() => calculateCompensation({
      rule: { method: "PERCENTAGE", fixedUnit: null, baseAmount: null, additionalParcelAmount: null, percentageRateBps: maxInt },
      eligibleParcelCount: 1,
      feeSnapshot: maxInt,
    }), "COMPENSATION_AMOUNT_OVERFLOW");
    expectCode(() => calculateCompensation({
      rule: { method: "FIXED", fixedUnit: "PER_PARCEL", baseAmount: maxInt, additionalParcelAmount: null, percentageRateBps: null },
      eligibleParcelCount: maxInt,
      feeSnapshot: maxInt,
    }), "COMPENSATION_AMOUNT_OVERFLOW");
  });

  test("rejects malformed rule inputs rather than accepting extraneous method fields", () => {
    expectCode(() => calculateCompensation({
      rule: { method: "FIXED", fixedUnit: "PER_DELIVERY", baseAmount: 1, additionalParcelAmount: null, percentageRateBps: 0 },
      eligibleParcelCount: 1,
      feeSnapshot: 10,
    }), "INVALID_RULE_INPUT");
    expectCode(() => calculateCompensation({
      rule: { method: "PERCENTAGE", fixedUnit: null, baseAmount: 1, additionalParcelAmount: null, percentageRateBps: 100 },
      eligibleParcelCount: 1,
      feeSnapshot: 10,
    }), "INVALID_RULE_INPUT");
  });
});

describe("compensation event identities", () => {
  test("uses stable persisted source identities and encodes separators", () => {
    expect(parcelCompensationEventKey("way:1")).toBe("parcel:way%3A1");
    expect(partialCompensationEventKey({ originalPartialWayId: "way-1", deliveredConfirmationId: "delivered-1", physicalReturnConfirmationId: "return-1" }))
      .toBe("partial:way-1:delivered-1:return-1");
    expect(linkedGroupCompensationEventKey({ linkGroupId: "group-1", finalizationEventId: "delivery-8" }))
      .toBe("link-group:group-1:delivery-8");
    expectCode(() => parcelCompensationEventKey("  "), "INVALID_EVENT_IDENTITY");
  });
});

describe("compensation lifecycle state transitions", () => {
  test.each([
    ["earning", "PENDING", "POSTED", true],
    ["earning", "PENDING", "FAILED", true],
    ["earning", "FAILED", "POSTED", true],
    ["earning", "POSTED", "FAILED", false],
    ["exception", "OPEN", "ACKNOWLEDGED", true],
    ["exception", "ACKNOWLEDGED", "RESOLVED", true],
    ["exception", "RESOLVED", "OPEN", true],
    ["outbox", "PENDING", "PROCESSING", true],
    ["outbox", "PROCESSING", "COMPLETED", true],
    ["outbox", "FAILED", "PENDING", true],
    ["outbox", "COMPLETED", "PENDING", false],
    ["postingAttempt", "STARTED", "ABANDONED", true],
    ["postingAttempt", "POSTED", "FAILED", false],
  ] as const)("transition %s %s -> %s is %s", (entity, from, to, expected) => {
    expect(canTransitionCompensationState(entity, from, to)).toBe(expected);
  });

  test("throws a typed error for forbidden transitions", () => {
    expect(() => assertCompensationStateTransition("earning", "POSTED", "PENDING")).toThrow(expect.objectContaining({ code: "INVALID_STATE_TRANSITION" }));
  });
});
