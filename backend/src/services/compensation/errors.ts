export type CompensationErrorCode =
  | "INVALID_EVENT_TIMESTAMP"
  | "INVALID_TIME_ZONE"
  | "MISSING_RIDER"
  | "MISSING_TOWNSHIP"
  | "INVALID_RULE_PERIOD"
  | "INACTIVE_RULE"
  | "MISSING_RULE"
  | "AMBIGUOUS_RULE"
  | "INVALID_COMPENSATION_METHOD"
  | "INVALID_FIXED_UNIT"
  | "INVALID_RULE_INPUT"
  | "INVALID_ELIGIBLE_PARCEL_COUNT"
  | "MISSING_FEE_SNAPSHOT"
  | "NEGATIVE_AMOUNT"
  | "COMPENSATION_EXCEEDS_FEE"
  | "COMPENSATION_AMOUNT_OVERFLOW"
  | "INVALID_EVENT_IDENTITY"
  | "INVALID_STATE_TRANSITION";

export class CompensationError extends Error {
  readonly code: CompensationErrorCode;
  readonly details?: Readonly<Record<string, unknown>>;

  constructor(code: CompensationErrorCode, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = "CompensationError";
    this.code = code;
    this.details = details ? Object.freeze({ ...details }) : undefined;
  }
}
