export type CompensationRuleMethod = "PERCENTAGE" | "FIXED" | "HYBRID";
export type CompensationFixedUnit = "PER_DELIVERY" | "PER_PARCEL" | "BASE_PLUS_ADDITIONAL";
export type CompensationEventScope = "PARCEL" | "LINK_GROUP";

export interface CompensationRuleSnapshot {
  id: string;
  riderId: string;
  townshipId: string;
  version: number;
  active: boolean;
  effectiveFrom: Date | string;
  effectiveTo: Date | string | null;
  method: string;
  fixedUnit: string | null;
  baseAmount: number | null;
  additionalParcelAmount: number | null;
  percentageRateBps: number | null;
}

export interface CompensationRuleResolutionInput {
  riderId: string | null | undefined;
  townshipId: string | null | undefined;
  eventAt: Date | string;
  timeZone: string;
  candidates: readonly CompensationRuleSnapshot[];
}

export interface CompensationRuleResolution {
  rule: CompensationRuleSnapshot;
  businessDate: string;
  eventAt: string;
  timeZone: string;
}

export interface CompensationCalculationInput {
  rule: Pick<CompensationRuleSnapshot,
    "method" | "fixedUnit" | "baseAmount" | "additionalParcelAmount" | "percentageRateBps">;
  eligibleParcelCount: number;
  /** Persisted parcel fee, or persisted linked-group total fee. */
  feeSnapshot: number | null | undefined;
}

export interface CompensationRoundingEvidence {
  method: "NEAREST_WHOLE_MMK_HALF_UP";
  percentageNumerator: string;
  denominator: 10_000;
}

export interface CompensationCalculation {
  method: CompensationRuleMethod;
  fixedUnit: CompensationFixedUnit | null;
  eligibleParcelCount: number;
  feeSnapshot: number;
  fixedInputs: {
    baseAmount: number | null;
    additionalParcelAmount: number | null;
  };
  percentageRateBps: number | null;
  fixedComponent: number;
  percentageComponent: number;
  finalAmount: number;
  rounding: CompensationRoundingEvidence;
  feeCeiling: {
    maximumAmount: number;
    withinFeeLimit: true;
  };
}
