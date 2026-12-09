import { body, param } from "express-validator";

export const createLinkedPricingRuleValidators = [
  body("scope").isIn(["COMPANY", "HUB", "SHOP", "HUB_SHOP"]),
  body("hubId").optional({ nullable: true }).isString().trim().notEmpty(),
  body("shopId").optional({ nullable: true }).isString().trim().notEmpty(),
  body("effectiveFrom").isISO8601({ strict: true }),
  body("effectiveTo").optional({ nullable: true }).isISO8601({ strict: true }),
  body("additionalParcelAmount").isInt({ min: 0, max: 2_147_483_647 }).toInt(),
];

export const linkedPricingRuleIdValidators = [param("id").isString().trim().notEmpty()];
