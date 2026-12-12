import { CompensationError } from "./errors.js";
import type { CompensationCalculation, CompensationCalculationInput, CompensationFixedUnit, CompensationRuleMethod } from "./types.js";

const MAX_PRISMA_INT = 2_147_483_647n;
const BASIS_POINT_DENOMINATOR = 10_000n;

function requireNonNegativeInt(value: number | null | undefined, field: string, required: boolean): number | null {
  if (value == null) {
    if (!required) return null;
    throw new CompensationError("INVALID_RULE_INPUT", `${field} is required`, { field });
  }
  if (!Number.isSafeInteger(value)) {
    throw new CompensationError("INVALID_RULE_INPUT", `${field} must be a safe whole number`, { field });
  }
  if (value < 0) throw new CompensationError("NEGATIVE_AMOUNT", `${field} must not be negative`, { field, value });
  if (BigInt(value) > MAX_PRISMA_INT) {
    throw new CompensationError("COMPENSATION_AMOUNT_OVERFLOW", `${field} exceeds the supported Prisma Int range`, { field, value });
  }
  return value;
}

function normalizeInputs(input: CompensationCalculationInput) {
  const method = input.rule.method;
  if (method !== "PERCENTAGE" && method !== "FIXED" && method !== "HYBRID") {
    throw new CompensationError("INVALID_COMPENSATION_METHOD", "Method must be PERCENTAGE, FIXED, or HYBRID", { method });
  }
  if (!Number.isSafeInteger(input.eligibleParcelCount) || input.eligibleParcelCount < 1 || BigInt(input.eligibleParcelCount) > MAX_PRISMA_INT) {
    throw new CompensationError("INVALID_ELIGIBLE_PARCEL_COUNT", "eligibleParcelCount must be a positive Prisma Int", { eligibleParcelCount: input.eligibleParcelCount });
  }
  if (input.feeSnapshot == null) {
    throw new CompensationError("MISSING_FEE_SNAPSHOT", "A persisted delivery-fee snapshot is required");
  }
  const feeSnapshot = requireNonNegativeInt(input.feeSnapshot, "feeSnapshot", true)!;

  const hasFixed = method === "FIXED" || method === "HYBRID";
  const hasPercentage = method === "PERCENTAGE" || method === "HYBRID";
  const percentageRateBps = requireNonNegativeInt(input.rule.percentageRateBps, "percentageRateBps", hasPercentage);
  const baseAmount = requireNonNegativeInt(input.rule.baseAmount, "baseAmount", hasFixed);
  const additionalParcelAmount = requireNonNegativeInt(input.rule.additionalParcelAmount, "additionalParcelAmount", input.rule.fixedUnit === "BASE_PLUS_ADDITIONAL");
  let fixedUnit: CompensationFixedUnit | null = null;

  if (hasFixed) {
    if (input.rule.fixedUnit !== "PER_DELIVERY" && input.rule.fixedUnit !== "PER_PARCEL" && input.rule.fixedUnit !== "BASE_PLUS_ADDITIONAL") {
      throw new CompensationError("INVALID_FIXED_UNIT", "Fixed unit must be PER_DELIVERY, PER_PARCEL, or BASE_PLUS_ADDITIONAL", { fixedUnit: input.rule.fixedUnit });
    }
    fixedUnit = input.rule.fixedUnit;
  } else if (input.rule.fixedUnit != null || input.rule.baseAmount != null || input.rule.additionalParcelAmount != null) {
    throw new CompensationError("INVALID_RULE_INPUT", "Fixed fields are only valid for FIXED or HYBRID rules");
  }

  if (!hasPercentage && input.rule.percentageRateBps != null) {
    throw new CompensationError("INVALID_RULE_INPUT", "Percentage rate is only valid for PERCENTAGE or HYBRID rules");
  }
  if (fixedUnit !== "BASE_PLUS_ADDITIONAL" && input.rule.additionalParcelAmount != null) {
    throw new CompensationError("INVALID_RULE_INPUT", "Additional-parcel amount is only valid for BASE_PLUS_ADDITIONAL");
  }

  return { method: method as CompensationRuleMethod, fixedUnit, feeSnapshot, count: BigInt(input.eligibleParcelCount), baseAmount, additionalParcelAmount, percentageRateBps };
}

/** Deterministic rule formula equivalent to the existing nonposting preview. */
export function calculateCompensation(input: CompensationCalculationInput): CompensationCalculation {
  const normalized = normalizeInputs(input);
  const { method, fixedUnit, feeSnapshot, count, baseAmount, additionalParcelAmount, percentageRateBps } = normalized;
  const base = BigInt(baseAmount ?? 0);
  const additional = BigInt(additionalParcelAmount ?? 0);
  const fee = BigInt(feeSnapshot);

  let fixed = 0n;
  if (method !== "PERCENTAGE") {
    if (fixedUnit === "PER_PARCEL") fixed = base * count;
    else if (fixedUnit === "BASE_PLUS_ADDITIONAL") fixed = base + additional * (count > 1n ? count - 1n : 0n);
    else fixed = base;
  }

  const numerator = method === "FIXED" ? 0n : fee * BigInt(percentageRateBps ?? 0);
  const percentage = (numerator + BASIS_POINT_DENOMINATOR / 2n) / BASIS_POINT_DENOMINATOR;
  const total = fixed + percentage;
  for (const [field, value] of [["fixedComponent", fixed], ["percentageComponent", percentage], ["finalAmount", total]] as const) {
    if (value < 0n) throw new CompensationError("NEGATIVE_AMOUNT", `${field} must not be negative`, { field, value: value.toString() });
    if (value > MAX_PRISMA_INT) throw new CompensationError("COMPENSATION_AMOUNT_OVERFLOW", `${field} exceeds the supported Prisma Int range`, { field, value: value.toString() });
  }
  if (total > fee) {
    throw new CompensationError("COMPENSATION_EXCEEDS_FEE", "Calculated compensation exceeds the persisted delivery-fee snapshot", {
      compensation: total.toString(),
      feeSnapshot,
    });
  }

  return {
    method,
    fixedUnit,
    eligibleParcelCount: Number(count),
    feeSnapshot,
    fixedInputs: { baseAmount, additionalParcelAmount },
    percentageRateBps,
    fixedComponent: Number(fixed),
    percentageComponent: Number(percentage),
    finalAmount: Number(total),
    rounding: {
      method: "NEAREST_WHOLE_MMK_HALF_UP",
      percentageNumerator: numerator.toString(),
      denominator: 10_000,
    },
    feeCeiling: { maximumAmount: feeSnapshot, withinFeeLimit: true },
  };
}
