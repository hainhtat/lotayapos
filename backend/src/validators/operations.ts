import { body, param, query } from "express-validator";

export const parcelIdValidation = [param("id").isString().trim().notEmpty()];
export const alertIdValidation = [param("id").isString().trim().notEmpty()];
export const batchIdValidation = [param("id").isString().trim().notEmpty()];

export const batchListValidation = [
  query("view").optional().isIn(["active", "history"]),
  query("page").optional().isInt({ min: 1, max: 100000 }).toInt(),
  query("pageSize").optional().isInt({ min: 1, max: 200 }).toInt(),
  query("shopId").optional().isString().trim().notEmpty(),
  query("hubId").optional().isString().trim().notEmpty(),
  query("dateFrom").optional().matches(/^\d{4}-\d{2}-\d{2}$/).withMessage("dateFrom must be YYYY-MM-DD").bail().isISO8601({ strict: true }),
  query("dateTo").optional().matches(/^\d{4}-\d{2}-\d{2}$/).withMessage("dateTo must be YYYY-MM-DD").bail().isISO8601({ strict: true }),
  query("search").optional().isString().trim().isLength({ min: 1, max: 150 }),
];

export const overdueUnsentValidation = [
  query("page").optional().isInt({ min: 1, max: 100000 }).toInt(),
  query("pageSize").optional().isInt({ min: 1, max: 100 }).toInt(),
  query("days").optional().isInt({ min: 3, max: 30 }).toInt(),
  query("hubId").optional().isString().trim().notEmpty(),
];

export const createBatchValidation = [
  body("shopId").isString().trim().notEmpty(),
  body("pickupDate").isISO8601(),
  body("batchName").isString().trim().isLength({min:2,max:150}),
  body("advancePaid").isInt({min:0}).toInt(),
  body("fundingWallet").optional().isIn(["CASH", "KBZ_PAY", "WAVE_PAY"]),
  body("wallets").optional().isObject(),
  body("wallets.cash").if(body("wallets").exists()).isInt({ min: 0 }).toInt(),
  body("wallets.kbzPay").if(body("wallets").exists()).isInt({ min: 0 }).toInt(),
  body("wallets.wavePay").if(body("wallets").exists()).isInt({ min: 0 }).toInt(),
  body("idempotencyKey").optional().isString().trim().isLength({ min: 8, max: 150 }),
  body("hubId").optional().isString().trim().notEmpty(),
  body("parcels").not().exists().withMessage("Create the batch first, then use the bulk parcel endpoint"),
];

export const bulkParcelCreateValidation = [
  param("id").isString().trim().notEmpty(),
  body("parcels").isArray({min:1,max:500}),
  // Legacy clients may still send their preview value; the server allocates the authoritative value.
  body("parcels.*.trackingNumber").optional().isString().trim().notEmpty(),
  body("parcels.*.orderId").optional({nullable:true}).isString().trim().isLength({max:255}),
  body("parcels.*.customerName").isString().trim().notEmpty(),
  body("parcels.*.customerPhone").optional().isString().trim().isLength({max:50}),
  body("parcels.*.address").isString().trim().notEmpty(),
  body("parcels.*.codAmount").isInt({min:0}).toInt(),
  body("parcels.*.townshipId").isString().trim().notEmpty(),
  body("parcels.*.manifestImported").optional().isBoolean().toBoolean(),
  body("parcels.*.zoneId").optional().isString().trim().notEmpty(),
];

export const parcelLocationSuggestionsValidation = [
  param("id").isString().trim().notEmpty(),
  body("rows").isArray({ min: 1, max: 500 }),
  body("rows.*.customerName").isString().trim().isLength({ max: 255 }),
  body("rows.*.customerPhone").optional().isString().trim().isLength({ max: 50 }),
  body("rows.*.address").optional().isString().trim().isLength({ max: 1000 }),
  body("rows.*.townshipId").optional().isString().trim().isLength({ max: 100 }),
];

export const pickupAdvanceValidation = [
  body("fundingWallet").isIn(["CASH", "KBZ_PAY", "WAVE_PAY"]),
];

export const bulkAssignmentValidation = [
  body("dispatch").optional().isBoolean().toBoolean(),
  body("parcelIds").isArray({ min: 1, max: 500 }),
  body("parcelIds.*").isString().trim().notEmpty(),
  body("riderId").isString().trim().notEmpty(),
];

const manifestStatuses = ["CREATED", "PICKED_UP", "ASSIGNED", "OUT_FOR_DELIVERY", "DELIVERED", "PARTIAL", "FAILED", "REJECTED", "PENDING_RETURN", "RETURNED"];

export const manifestDownloadValidation = [
  body("riderIds").optional().isArray({ min: 0, max: 50 }),
  body("riderIds.*").optional().isString().trim().notEmpty(),
  body("hubId").optional().isString().trim().notEmpty(),
  body("dateFrom").optional().isISO8601(),
  body("dateTo").optional().isISO8601(),
  body("statuses").optional().isArray({ max: 12 }),
  body("statuses.*").optional().isIn(manifestStatuses),
];

export const linkParcelsValidation = [
  body().isObject(),
  body("parcelIds").isArray({ min: 2, max: 20 }),
  body("parcelIds.*").isString().trim().notEmpty(),
  body("parcelIds").custom((ids: string[]) => new Set(ids).size === ids.length).withMessage("parcelIds must be unique"),
  body("responsibleRiderId").isString().trim().notEmpty(),
  body("reason").isString().trim().isLength({ min: 3, max: 500 }),
];

export const linkSuggestionsValidation = [query("hubId").optional().isString().trim().notEmpty()];

export const unlinkParcelsValidation = [
  param("id").isString().trim().notEmpty(),
  body("reason").isString().trim().isLength({ min: 3, max: 500 }),
  body("businessDate").isISO8601(),
  body("idempotencyKey").isString().trim().isLength({ min: 8, max: 100 }).matches(/^[A-Za-z0-9._:-]+$/),
];

export const reassignParcelValidation = [
  body("riderId").isString().trim().notEmpty(),
  body("reason").isString().trim().isLength({ min: 3, max: 500 }),
];

export const pendingReturnExtensionValidation = [
  body("days").isInt({ min: 1, max: 30 }).toInt(),
  body("reason").isString().trim().isLength({ min: 3, max: 500 }),
];
export const failedDecisionValidation = [
  body("action").isIn(["RETRY_TOMORROW", "RESCHEDULE", "RETURN_TO_OS"]),
  body("plannedDeliveryDate").if(body("action").equals("RESCHEDULE")).matches(/^\d{4}-\d{2}-\d{2}$/).isISO8601({ strict: true }),
  body("reason").isString().trim().isLength({ min: 3, max: 500 }),
  body("note").optional().isString().trim().isLength({ max: 1000 }),
];
export const returnHandoverValidation = [body("parcelIds").isArray({ min: 1, max: 500 }), body("parcelIds.*").isString().trim().notEmpty(), body("parcelIds").custom((ids: string[]) => new Set(ids).size === ids.length).withMessage("parcelIds must be unique"), body("hubId").optional().isString().trim().notEmpty()];

export const paidToOsHandoverValidation = [
  body("hubId").optional().isString().trim().notEmpty(),
  body("shopId").optional().isString().trim().notEmpty(),
  body("riderId").optional().isString().trim().notEmpty(),
  body("dateFrom").optional().matches(/^\d{4}-\d{2}-\d{2}$/).withMessage("dateFrom must be YYYY-MM-DD").bail().isISO8601({ strict: true }),
  body("dateTo").optional().matches(/^\d{4}-\d{2}-\d{2}$/).withMessage("dateTo must be YYYY-MM-DD").bail().isISO8601({ strict: true }),
];

export const confirmPaidToOsValidation = [
  body("businessDate").matches(/^\d{4}-\d{2}-\d{2}$/).withMessage("businessDate must be YYYY-MM-DD").bail().isISO8601({ strict: true }),
  body("idempotencyKey").isString().trim().isLength({ min: 8, max: 120 }),
];

export const combinedOsHandoverValidation = [
  body("parcelIds").optional().isArray({ max: 500 }),
  body("parcelIds.*").optional().isString().trim().notEmpty(),
  body("parcelIds").optional().custom((ids: string[]) => new Set(ids).size === ids.length).withMessage("parcelIds must be unique"),
  ...paidToOsHandoverValidation,
];
