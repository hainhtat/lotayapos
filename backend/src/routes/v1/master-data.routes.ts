import { Router } from "express";
import { body, param, query } from "express-validator";
import { requireAuth } from "../../middleware/auth.js";
import { validation } from "../../middleware/error.js";
import { asyncHandler } from "../../utils/async-handler.js";
import { createHub,createReasonCode,createRider,createShop,createZone,dashboard,getShop,importLocations,list,listRiders,listDistricts,listReasonCodes,listRegions,listShops,listTownships,listZones,updateReasonCode,updateRider,updateTownshipDeliveryFees,updateTownshipDeliveryFeesIndividually } from "../../controllers/master-data.controller.js";
export const masterDataRouter=Router();
masterDataRouter.use(requireAuth);
masterDataRouter.get("/",asyncHandler(list));
masterDataRouter.get("/riders",[
  query("page").optional().isInt({min:1,max:100_000}).toInt(),
  query("pageSize").optional().isInt({min:1,max:100}).toInt(),
  query("search").optional().isString().trim().isLength({max:100}),
],validation,asyncHandler(listRiders));
masterDataRouter.get("/dashboard",asyncHandler(dashboard));
masterDataRouter.get("/locations/regions",asyncHandler(listRegions));
masterDataRouter.get("/locations/districts",[query("regionStateId").isString().trim().notEmpty()],validation,asyncHandler(listDistricts));
masterDataRouter.get("/locations/townships",[query("districtId").optional().isString().trim().notEmpty()],validation,asyncHandler(listTownships));
masterDataRouter.get("/locations/zones",[query("townshipId").isString().trim().notEmpty(),query("hubId").optional().isString().trim().notEmpty()],validation,asyncHandler(listZones));
masterDataRouter.patch("/locations/townships/delivery-fees",[
  body("townshipIds").isArray({min:1,max:500}),
  body("townshipIds.*").isString().trim().notEmpty(),
  body("deliveryFee").isInt({min:0,max:2_147_483_647}).toInt(),
],validation,asyncHandler(updateTownshipDeliveryFees));
masterDataRouter.patch("/locations/townships/delivery-fees/bulk",[
  body("rows").isArray({min:1,max:500}),
  body("rows.*.townshipId").isString().trim().notEmpty(),
  body("rows.*.deliveryFee").isInt({min:0,max:2_147_483_647}).toInt(),
],validation,asyncHandler(updateTownshipDeliveryFeesIndividually));
masterDataRouter.post("/locations/import",[
  body("source").isString().trim().isLength({min:2,max:150}), body("version").isString().trim().isLength({min:1,max:50}), body("rows").isArray({min:1,max:500}),
  body("rows.*.regionCode").isString().trim().notEmpty(), body("rows.*.regionNameEn").isString().trim().notEmpty(), body("rows.*.regionNameMy").isString().trim().notEmpty(),
  body("rows.*.districtCode").isString().trim().notEmpty(), body("rows.*.districtNameEn").isString().trim().notEmpty(), body("rows.*.districtNameMy").isString().trim().notEmpty(),
  body("rows.*.townshipCode").isString().trim().notEmpty(), body("rows.*.townshipNameEn").isString().trim().notEmpty(), body("rows.*.townshipNameMy").optional().isString().trim(), body("rows.*.deliveryFee").optional({nullable:true}).isInt({min:0,max:2_147_483_647}).toInt(),
],validation,asyncHandler(importLocations));
masterDataRouter.get("/reason-codes", [query("outcome").optional().isIn(["PARTIAL", "FAILED", "REJECTED"])], validation, asyncHandler(listReasonCodes));
masterDataRouter.post("/reason-codes", [
  body("code").isString().trim().matches(/^[A-Za-z0-9_]{2,50}$/),
  body("labelEn").isString().trim().isLength({min:2,max:150}),
  body("labelMy").isString().trim().isLength({min:1,max:150}),
  body("outcome").isIn(["PARTIAL", "FAILED", "REJECTED"]),
  body("noteRequired").optional().isBoolean().toBoolean(),
], validation, asyncHandler(createReasonCode));
masterDataRouter.patch("/reason-codes/:id", [
  param("id").isString().trim().notEmpty(),
  body("labelEn").optional().isString().trim().isLength({min:2,max:150}),
  body("labelMy").optional().isString().trim().isLength({min:1,max:150}),
  body("noteRequired").optional().isBoolean().toBoolean(),
  body("active").optional().isBoolean().toBoolean(),
  body().custom((value) => ["labelEn", "labelMy", "noteRequired", "active"].some((key) => key in value)).withMessage("At least one editable field is required"),
], validation, asyncHandler(updateReasonCode));
masterDataRouter.post("/hubs",[body("name").isString().trim().isLength({min:2,max:100})],validation,asyncHandler(createHub));
masterDataRouter.post("/shops",[body("name").isString().trim().isLength({min:2,max:150}),body("includeDeliveryFeeInOsCredit").optional().isBoolean().toBoolean()],validation,asyncHandler(createShop));
masterDataRouter.get("/shops",asyncHandler(listShops));
masterDataRouter.get("/shops/:id",[param("id").isString().trim().notEmpty()],validation,asyncHandler(getShop));
masterDataRouter.post("/zones",[body("name").isString().trim().isLength({min:2,max:100}),body("hubId").isString().trim().notEmpty(),body("townshipId").isString().trim().notEmpty()],validation,asyncHandler(createZone));
masterDataRouter.post("/riders",[
  body("name").isString().trim().isLength({min:2,max:100}),
  body("username").isString().trim().matches(/^[A-Za-z0-9._-]{3,50}$/),
  body("email").isEmail().normalizeEmail(),
  body("password").isLength({min:8,max:128}),
  body("hubId").isString().trim().notEmpty(),
  body("payModel").isIn(["PERCENTAGE","SALARY","SALARY_PLUS_PERCENTAGE"]),
  body("commissionRateBps").isInt({min:0,max:2_147_483_647}).toInt(),
  body("monthlySalary").isInt({min:0,max:2_147_483_647}).toInt(),
  body("variableCompensationEnabled").optional().isBoolean().toBoolean(),
  body("compensationRules").optional().isArray({max:500}),
  body("compensationRules.*.townshipId").isString().trim().notEmpty(),
  body("compensationRules.*.method").isIn(["PERCENTAGE","FIXED","HYBRID"]),
  body("compensationRules.*.fixedUnit").optional({nullable:true}).isIn(["PER_DELIVERY","PER_PARCEL","BASE_PLUS_ADDITIONAL"]),
  body("compensationRules.*.baseAmount").optional({nullable:true}).isInt({min:0,max:2_147_483_647}).toInt(),
  body("compensationRules.*.additionalParcelAmount").optional({nullable:true}).isInt({min:0,max:2_147_483_647}).toInt(),
  body("compensationRules.*.percentageRateBps").optional({nullable:true}).isInt({min:0,max:2_147_483_647}).toInt(),
  body("compensationRules.*.effectiveFrom").isISO8601({strict:true}).matches(/^\d{4}-\d{2}-\d{2}$/),
  body("compensationRules.*.effectiveTo").optional({nullable:true}).isISO8601({strict:true}).matches(/^\d{4}-\d{2}-\d{2}$/),
  body("compensationRules").optional().custom((rows) => rows.every((row: Record<string, unknown>) => Object.keys(row).every((key) => ["townshipId","method","fixedUnit","baseAmount","additionalParcelAmount","percentageRateBps","effectiveFrom","effectiveTo"].includes(key)))).withMessage("Compensation rules contain unsupported fields"),
],validation,asyncHandler(createRider));
masterDataRouter.patch("/riders/:id",[
  param("id").isString().trim().notEmpty(),
  body("name").optional().isString().trim().isLength({min:2,max:100}),
  body("hubId").optional().isString().trim().notEmpty(),
  body("payModel").optional().isIn(["PERCENTAGE","SALARY","SALARY_PLUS_PERCENTAGE"]),
  body("commissionRateBps").optional().isInt({min:0,max:2_147_483_647}).toInt(),
  body("monthlySalary").optional().isInt({min:0,max:2_147_483_647}).toInt(),
  body().custom((value)=>["name","hubId","payModel","commissionRateBps","monthlySalary"].some((key)=>key in value)).withMessage("At least one editable field is required"),
],validation,asyncHandler(updateRider));
