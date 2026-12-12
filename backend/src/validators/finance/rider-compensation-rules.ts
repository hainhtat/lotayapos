import { body, param, query } from "express-validator";

const dateField = (name: string, required: boolean) => {
  const field = body(name);
  return (required ? field : field.optional({ nullable: true })).isISO8601({ strict: true }).matches(/^\d{4}-\d{2}-\d{2}$/);
};

export const riderCompensationRuleListValidators = [
  query("riderId").optional().isString().trim().notEmpty(),
  query("townshipId").optional().isString().trim().notEmpty(),
  query("hubId").optional().isString().trim().notEmpty(),
  query("status").optional().isIn(["ACTIVE", "SCHEDULED", "EXPIRED", "INACTIVE"]),
];
export const riderCompensationRuleIdValidators = [param("id").isString().trim().notEmpty()];
export const riderIdValidators = [param("riderId").isString().trim().notEmpty()];

const ruleFields = [
  body("method").isIn(["PERCENTAGE", "FIXED", "HYBRID"]),
  body("fixedUnit").optional({ nullable: true }).isIn(["PER_DELIVERY", "PER_PARCEL", "BASE_PLUS_ADDITIONAL"]),
  body("baseAmount").optional({ nullable: true }).isInt({ min: 0, max: 2_147_483_647 }).toInt(),
  body("additionalParcelAmount").optional({ nullable: true }).isInt({ min: 0, max: 2_147_483_647 }).toInt(),
  body("percentageRateBps").optional({ nullable: true }).isInt({ min: 0, max: 2_147_483_647 }).toInt(),
];

export const createRiderCompensationRuleValidators = [
  body("riderId").isString().trim().notEmpty(), body("townshipId").isString().trim().notEmpty(), ...ruleFields,
  dateField("effectiveFrom", true), dateField("effectiveTo", false),
];
export const createRiderCompensationRuleVersionValidators = [
  ...ruleFields, dateField("effectiveFrom", true), dateField("effectiveTo", false),
];
export const riderCompensationPreviewValidators = [
  body("riderId").optional().isString().trim().notEmpty(), body("townshipId").isString().trim().notEmpty(),
  body("ruleId").optional().isString().trim().notEmpty(),
  body("method").optional().isIn(["PERCENTAGE", "FIXED", "HYBRID"]),
  body("fixedUnit").optional({ nullable: true }).isIn(["PER_DELIVERY", "PER_PARCEL", "BASE_PLUS_ADDITIONAL"]),
  body("baseAmount").optional({ nullable: true }).isInt({ min: 0, max: 2_147_483_647 }).toInt(),
  body("additionalParcelAmount").optional({ nullable: true }).isInt({ min: 0, max: 2_147_483_647 }).toInt(),
  body("percentageRateBps").optional({ nullable: true }).isInt({ min: 0, max: 2_147_483_647 }).toInt(),
  dateField("previewDate", true), body("eligibleParcelCount").isInt({ min: 1, max: 2_147_483_647 }).toInt(),
  // Kept optional for old clients; service always derives the authoritative fee server-side.
  body("feeBase").optional().isInt({ min: 0, max: 2_147_483_647 }).toInt(),
];
export const setRiderVariableCompensationValidators = [...riderIdValidators, body("enabled").isBoolean().toBoolean()];
