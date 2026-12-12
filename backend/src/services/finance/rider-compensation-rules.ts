import { Prisma } from "@prisma/client";
import { prisma } from "../../config/database.js";
import { env } from "../../config/env.js";
import { ApiError } from "../../utils/api-error.js";
import { businessDateUtcBoundary } from "../../utils/business-date.js";

export type CompensationRuleMethod = "PERCENTAGE" | "FIXED" | "HYBRID";
export type CompensationFixedUnit = "PER_DELIVERY" | "PER_PARCEL" | "BASE_PLUS_ADDITIONAL";
export type CompensationActor = { id: string; role: string };
type Db = Prisma.TransactionClient | typeof prisma;
type RuleInput = {
  method: CompensationRuleMethod; fixedUnit?: CompensationFixedUnit | null; baseAmount?: number | null;
  additionalParcelAmount?: number | null; percentageRateBps?: number | null; effectiveFrom: string; effectiveTo?: string | null;
};
type RuleValues = Omit<RuleInput, "effectiveFrom" | "effectiveTo"> & { effectiveFrom: Date; effectiveTo: Date | null };
export type InitialRiderCompensationRuleInput = { townshipId: string } & RuleInput;
export type ValidatedInitialRiderCompensationRule = { townshipId: string; values: RuleValues };
const readRoles = ["SUPERADMIN", "FINANCE", "OPERATIONS_MANAGER", "AUDITOR"];
const manageRoles = ["SUPERADMIN", "FINANCE"];
const optInRoles = ["SUPERADMIN", "FINANCE", "OPERATIONS_MANAGER"];
const maxInteger = 2_147_483_647;

function localDate(at: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: env.hubTimezone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(at);
  const value = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value;
  return `${value("year")}-${value("month")}-${value("day")}`;
}

async function activeActor(db: Db, actor: CompensationActor) {
  const user = await db.user.findUnique({ where: { id: actor.id }, select: { id: true, role: true, active: true, hubId: true } });
  if (!user?.active || user.role !== actor.role) throw new ApiError(403, "FORBIDDEN", "Active user scope required");
  return user;
}

async function requireReadActor(db: Db, actor: CompensationActor) {
  const user = await activeActor(db, actor);
  if (!readRoles.includes(user.role)) throw new ApiError(403, "FORBIDDEN", "You may not view rider compensation rules");
  if (user.role !== "SUPERADMIN" && !user.hubId) throw new ApiError(403, "FORBIDDEN", "An assigned hub scope is required");
  return user;
}

async function requireManager(db: Db, actor: CompensationActor) {
  const user = await activeActor(db, actor);
  if (!manageRoles.includes(user.role)) throw new ApiError(403, "FORBIDDEN", "Only Superadmin or Finance may manage rider compensation rules");
  if (user.role === "FINANCE" && !user.hubId) throw new ApiError(403, "FORBIDDEN", "A hub scope is required");
  return user;
}

async function requireOptInActor(db: Db, actor: CompensationActor) {
  const user = await activeActor(db, actor);
  if (!optInRoles.includes(user.role)) throw new ApiError(403, "FORBIDDEN", "You may not change rider variable compensation opt-in");
  if (["FINANCE", "OPERATIONS_MANAGER"].includes(user.role) && !user.hubId) throw new ApiError(403, "FORBIDDEN", "A hub scope is required");
  return user;
}

function assertRequestedHub(user: { role: string; hubId: string | null }, requestedHubId?: string) {
  if (!requestedHubId || user.role === "SUPERADMIN") return;
  if (!user.hubId || user.hubId !== requestedHubId) throw new ApiError(403, "FORBIDDEN", "Hub is outside your scope");
}

async function accessibleRider(db: Db, riderId: string, user: { role: string; hubId: string | null }, requestedHubId?: string) {
  assertRequestedHub(user, requestedHubId);
  const rider = await db.rider.findUnique({ where: { id: riderId }, select: { id: true, hubId: true, userId: true, payModel: true, variableCompensationEnabled: true, user: { select: { name: true, active: true } } } });
  if (!rider) throw new ApiError(404, "RIDER_NOT_FOUND", "Rider not found");
  const requiredHub = requestedHubId ?? user.hubId;
  if (user.role !== "SUPERADMIN" && (!requiredHub || rider.hubId !== requiredHub)) {
    throw new ApiError(403, "FORBIDDEN", "Rider is outside your hub scope");
  }
  return rider;
}

function dateBoundary(value: string, field: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new ApiError(400, "INVALID_DATE", `${field} must use YYYY-MM-DD`);
  try { return businessDateUtcBoundary(value, env.hubTimezone); }
  catch (error) { if (error instanceof ApiError) throw error; throw new ApiError(400, "INVALID_DATE", `${field} is invalid`); }
}

function nonNegativeInteger(value: number | null | undefined, field: string, required: boolean) {
  if (value == null && !required) return null;
  if (!Number.isSafeInteger(value) || value! < 0 || value! > maxInteger) throw new ApiError(400, "INVALID_COMPENSATION_RULE", `${field} must be a non-negative whole MMK or basis-point value`);
  return value!;
}

function normalizeRuleInput(input: RuleInput): RuleValues {
  if (!["PERCENTAGE", "FIXED", "HYBRID"].includes(input.method)) throw new ApiError(400, "INVALID_COMPENSATION_METHOD", "Method must be PERCENTAGE, FIXED, or HYBRID");
  const percentageMethod = input.method === "PERCENTAGE" || input.method === "HYBRID";
  const fixedMethod = input.method === "FIXED" || input.method === "HYBRID";
  const percentageRateBps = nonNegativeInteger(input.percentageRateBps, "percentageRateBps", percentageMethod);
  if (!percentageMethod && input.percentageRateBps != null) throw new ApiError(400, "INVALID_COMPENSATION_RULE", "Percentage rate is only valid for PERCENTAGE or HYBRID rules");
  const fixedUnit = input.fixedUnit ?? null;
  const baseAmount = nonNegativeInteger(input.baseAmount, "baseAmount", fixedMethod);
  let additionalParcelAmount: number | null = null;
  if (fixedMethod) {
    if (!["PER_DELIVERY", "PER_PARCEL", "BASE_PLUS_ADDITIONAL"].includes(fixedUnit ?? "")) throw new ApiError(400, "INVALID_FIXED_UNIT", "Fixed unit must be PER_DELIVERY, PER_PARCEL, or BASE_PLUS_ADDITIONAL");
    if (fixedUnit === "BASE_PLUS_ADDITIONAL") additionalParcelAmount = nonNegativeInteger(input.additionalParcelAmount, "additionalParcelAmount", true);
    else if (input.additionalParcelAmount != null) throw new ApiError(400, "INVALID_COMPENSATION_RULE", "Additional-parcel amount is only valid for BASE_PLUS_ADDITIONAL");
  } else if (fixedUnit != null || input.baseAmount != null || input.additionalParcelAmount != null) {
    throw new ApiError(400, "INVALID_COMPENSATION_RULE", "Fixed fields are only valid for FIXED or HYBRID rules");
  }
  const effectiveFrom = dateBoundary(input.effectiveFrom, "effectiveFrom");
  const effectiveTo = input.effectiveTo ? dateBoundary(input.effectiveTo, "effectiveTo") : null;
  if (effectiveTo && effectiveTo < effectiveFrom) throw new ApiError(400, "INVALID_EFFECTIVE_PERIOD", "effectiveTo cannot be before effectiveFrom");
  return { method: input.method, fixedUnit: fixedMethod ? fixedUnit : null, baseAmount, additionalParcelAmount, percentageRateBps, effectiveFrom, effectiveTo };
}

function derivedStatus(rule: { active: boolean; effectiveFrom: Date; effectiveTo: Date | null }, today: Date) {
  if (!rule.active) return "INACTIVE";
  if (rule.effectiveFrom > today) return "SCHEDULED";
  if (rule.effectiveTo && rule.effectiveTo < today) return "EXPIRED";
  return "ACTIVE";
}

function assertFeeHistoryAvailable(values: Pick<RuleValues, "effectiveFrom" | "effectiveTo">) {
  const today = dateBoundary(localDate(new Date()), "today");
  if (values.effectiveFrom < today || (values.effectiveTo && values.effectiveTo < today)) {
    throw new ApiError(400, "DELIVERY_FEE_HISTORY_UNAVAILABLE", "Historical township delivery fees are unavailable, so compensation rules cannot be validated for past dates");
  }
}

function serializeRule<T extends { effectiveFrom: Date; effectiveTo: Date | null; active: boolean }>(rule: T, today = dateBoundary(localDate(new Date()), "today")) {
  return { ...rule, effectiveFrom: localDate(rule.effectiveFrom), effectiveTo: rule.effectiveTo ? localDate(rule.effectiveTo) : null, status: derivedStatus(rule, today) };
}

function intervalWhere(values: Pick<RuleValues, "effectiveFrom" | "effectiveTo">): Prisma.RiderCompensationRuleWhereInput {
  return { AND: [
    { OR: [{ effectiveTo: null }, { effectiveTo: { gte: values.effectiveFrom } }] },
    ...(values.effectiveTo ? [{ effectiveFrom: { lte: values.effectiveTo } }] : []),
  ] };
}

async function assertNoOverlap(tx: Prisma.TransactionClient, riderId: string, townshipId: string, values: RuleValues, excludeRuleId?: string) {
  const overlap = await tx.riderCompensationRule.findFirst({ where: { riderId, townshipId, active: true, ...(excludeRuleId ? { id: { not: excludeRuleId } } : {}), ...intervalWhere(values) }, select: { id: true } });
  if (overlap) throw new ApiError(409, "COMPENSATION_RULE_OVERLAP", "This rider already has an active rule for the township during the selected dates");
}

/** Validate a draft against the server-owned current township fee. */
export function validateRiderRuleAgainstDeliveryFee(input: RuleInput, deliveryFee: number | null, eligibleParcelCount = 1) {
  if (deliveryFee == null) throw new ApiError(400, "DELIVERY_FEE_NOT_CONFIGURED", "Set the township delivery fee before configuring rider compensation");
  const values = normalizeRuleInput(input);
  const amounts = previewAmount(values, eligibleParcelCount, deliveryFee);
  const additionalParcelAmount = values.fixedUnit === "BASE_PLUS_ADDITIONAL"
    ? (values.additionalParcelAmount ?? 0) + amounts.percentageComponent
    : null;
  if (amounts.finalAmount > deliveryFee || (additionalParcelAmount != null && additionalParcelAmount > deliveryFee)) {
    const invalidAmount = amounts.finalAmount > deliveryFee ? amounts.finalAmount : additionalParcelAmount!;
    throw new ApiError(400, "COMPENSATION_EXCEEDS_DELIVERY_FEE", `Calculated rider compensation (${invalidAmount}) cannot exceed the township delivery fee (${deliveryFee})`, {
      deliveryFee, maxCompensation: deliveryFee, finalAmount: invalidAmount,
      compensationUnit: amounts.finalAmount > deliveryFee ? "FIRST_PARCEL" : "ADDITIONAL_PARCEL",
    });
  }
  return { values, amounts, deliveryFee };
}

/** Read effective active rules and reject a global fee change that would make one unsafe. */
export async function assertTownshipFeesSafeForActiveRules(
  db: Prisma.TransactionClient | typeof prisma,
  proposedFees: Array<{ townshipId: string; deliveryFee: number | null }>,
  actorRole: string,
) {
  const feeByTownship = new Map(proposedFees.map((row) => [row.townshipId, row.deliveryFee]));
  if (!feeByTownship.size) return;
  const today = dateBoundary(localDate(new Date()), "today");
  const rules = await db.riderCompensationRule.findMany({
    where: {
      townshipId: { in: [...feeByTownship.keys()] }, active: true,
      OR: [{ effectiveTo: null }, { effectiveTo: { gte: today } }],
    },
    select: { id: true, riderId: true, townshipId: true, method: true, fixedUnit: true, baseAmount: true, additionalParcelAmount: true, percentageRateBps: true, rider: { select: { user: { select: { name: true } } } }, township: { select: { nameEn: true } } },
  });
  const conflicts: Array<{ townshipId: string; townshipName: string; riderId: string; riderName: string; ruleId: string; method: string; deliveryFee: number | null | undefined; compensation: number; compensationUnit: string }> = [];
  for (const rule of rules) {
    const deliveryFee = feeByTownship.get(rule.townshipId);
    const values = {
      method: rule.method as CompensationRuleMethod,
      fixedUnit: rule.fixedUnit as CompensationFixedUnit | null,
      baseAmount: rule.baseAmount,
      additionalParcelAmount: rule.additionalParcelAmount,
      percentageRateBps: rule.percentageRateBps,
    };
    const firstParcelAmount = previewAmount(values, 1, deliveryFee ?? 0).finalAmount;
    const additionalParcelAmount = rule.fixedUnit === "BASE_PLUS_ADDITIONAL"
      ? (rule.additionalParcelAmount ?? 0) + previewAmount(values, 1, deliveryFee ?? 0).percentageComponent
      : null;
    const unit = firstParcelAmount > (deliveryFee ?? 0) ? "FIRST_PARCEL" : additionalParcelAmount != null && additionalParcelAmount > (deliveryFee ?? 0) ? "ADDITIONAL_PARCEL" : null;
    const amount = unit === "ADDITIONAL_PARCEL" ? additionalParcelAmount! : firstParcelAmount;
    if (unit) conflicts.push({ townshipId: rule.townshipId, townshipName: rule.township.nameEn, riderId: rule.riderId, riderName: rule.rider.user.name, ruleId: rule.id, method: rule.method, deliveryFee, compensation: amount, compensationUnit: unit });
  }
  if (conflicts.length) {
    const safeConflicts = actorRole === "SUPERADMIN"
      ? conflicts
      : [...new Map(conflicts.map((conflict) => [conflict.townshipId, {
        townshipId: conflict.townshipId,
        townshipName: conflict.townshipName,
        conflictCount: conflicts.filter((item) => item.townshipId === conflict.townshipId).length,
      }])).values()];
    throw new ApiError(409, "DELIVERY_FEE_COMPENSATION_CONFLICT", "The delivery fee change would make active rider compensation exceed the customer fee", { conflicts: safeConflicts });
  }
}

/** Persist initial rules within a caller-owned rider-creation transaction. */
export async function validateInitialRiderCompensationRules(
  tx: Prisma.TransactionClient,
  rules: InitialRiderCompensationRuleInput[],
) {
  if (new Set(rules.map((rule) => rule.townshipId)).size !== rules.length) throw new ApiError(400, "DUPLICATE_TOWNSHIP_RULE", "Each township may have only one initial compensation rule");
  const result: ValidatedInitialRiderCompensationRule[] = [];
  for (const input of rules) {
    const township = await tx.township.findUnique({ where: { id: input.townshipId }, select: { id: true, deliveryFee: true } });
    if (!township) throw new ApiError(404, "TOWNSHIP_NOT_FOUND", "Township not found");
    assertFeeHistoryAvailable(normalizeRuleInput(input));
    const { values } = validateRiderRuleAgainstDeliveryFee(input, township.deliveryFee, 1);
    result.push({ townshipId: input.townshipId, values });
  }
  return result;
}

export async function persistInitialRiderCompensationRules(
  tx: Prisma.TransactionClient,
  riderId: string,
  rules: ValidatedInitialRiderCompensationRule[],
  actor: CompensationActor,
) {
  const result = [];
  for (const { townshipId, values } of rules) {
    await assertNoOverlap(tx, riderId, townshipId, values);
    const rule = await tx.riderCompensationRule.create({ data: { ...values, riderId, townshipId, version: 1, createdById: actor.id } });
    await tx.riderCompensationRuleAudit.create({ data: { ruleId: rule.id, actorId: actor.id, action: "CREATED", afterJson: JSON.stringify(rule) } });
    result.push(rule);
  }
  return result;
}

function previousLocalDate(value: string) {
  const date = new Date(`${value}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
}

const ruleInclude = {
  rider: { select: { id: true, hubId: true, payModel: true, variableCompensationEnabled: true, user: { select: { name: true } } } },
  township: { select: { id: true, code: true, nameEn: true, nameMy: true, district: { select: { nameEn: true, regionState: { select: { nameEn: true } } } } } },
  createdBy: { select: { id: true, name: true, role: true } },
  updatedBy: { select: { id: true, name: true, role: true } },
} satisfies Prisma.RiderCompensationRuleInclude;

export async function listRiderCompensationRules(input: { riderId?: string; townshipId?: string; hubId?: string; status?: string }, actor: CompensationActor) {
  const user = await requireReadActor(prisma, actor);
  assertRequestedHub(user, input.hubId);
  if (input.riderId) await accessibleRider(prisma, input.riderId, user, input.hubId);
  const hubId = input.hubId ?? user.hubId;
  const where: Prisma.RiderCompensationRuleWhereInput = {
    ...(input.riderId ? { riderId: input.riderId } : {}), ...(input.townshipId ? { townshipId: input.townshipId } : {}),
    ...(hubId ? { rider: { hubId } } : {}),
  };
  const rows = await prisma.riderCompensationRule.findMany({ where, include: ruleInclude, orderBy: [{ rider: { user: { name: "asc" } } }, { township: { nameEn: "asc" } }, { version: "desc" }] });
  return rows.map((row) => serializeRule(row)).filter((row) => !input.status || row.status === input.status);
}

export async function createRiderCompensationRule(input: { riderId: string; townshipId: string } & RuleInput, actor: CompensationActor) {
  const values = normalizeRuleInput(input);
  assertFeeHistoryAvailable(values);
  const user = await requireManager(prisma, actor);
  await accessibleRider(prisma, input.riderId, user);
  if (!(await prisma.township.findUnique({ where: { id: input.townshipId }, select: { id: true } }))) throw new ApiError(404, "TOWNSHIP_NOT_FOUND", "Township not found");
  try {
    return await prisma.$transaction(async (tx) => {
      const txUser = await requireManager(tx, actor);
      const rider = await accessibleRider(tx, input.riderId, txUser);
      const township = await tx.township.findUnique({ where: { id: input.townshipId }, select: { id: true, deliveryFee: true } });
      if (!township) throw new ApiError(404, "TOWNSHIP_NOT_FOUND", "Township not found");
      validateRiderRuleAgainstDeliveryFee(input, township.deliveryFee, 1);
      await assertNoOverlap(tx, rider.id, input.townshipId, values);
      const latest = await tx.riderCompensationRule.findFirst({ where: { riderId: rider.id, townshipId: input.townshipId }, orderBy: { version: "desc" }, select: { version: true } });
      const rule = await tx.riderCompensationRule.create({ data: { ...values, riderId: rider.id, townshipId: input.townshipId, version: (latest?.version ?? 0) + 1, createdById: actor.id } });
      await tx.riderCompensationRuleAudit.create({ data: { ruleId: rule.id, actorId: actor.id, action: latest ? "VERSION_CREATED" : "CREATED", afterJson: JSON.stringify(rule) } });
      return serializeRule(await tx.riderCompensationRule.findUniqueOrThrow({ where: { id: rule.id }, include: ruleInclude }));
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && (error.code === "P2002" || error.code === "P2034")) throw new ApiError(409, "COMPENSATION_RULE_CONFLICT", "The rule changed concurrently; reload and try again");
    throw error;
  }
}

export async function createRiderCompensationRuleVersion(id: string, input: RuleInput, actor: CompensationActor) {
  const values = normalizeRuleInput(input);
  assertFeeHistoryAvailable(values);
  const user = await requireManager(prisma, actor);
  const source = await prisma.riderCompensationRule.findUnique({ where: { id }, select: { id: true, riderId: true } });
  if (!source) throw new ApiError(404, "COMPENSATION_RULE_NOT_FOUND", "Rider compensation rule not found");
  await accessibleRider(prisma, source.riderId, user);
  try {
    return await prisma.$transaction(async (tx) => {
      const txUser = await requireManager(tx, actor);
      const current = await tx.riderCompensationRule.findUnique({ where: { id }, include: ruleInclude });
      if (!current) throw new ApiError(404, "COMPENSATION_RULE_NOT_FOUND", "Rider compensation rule not found");
      await accessibleRider(tx, current.riderId, txUser);
      const township = await tx.township.findUnique({ where: { id: current.townshipId }, select: { id: true, deliveryFee: true } });
      if (!township) throw new ApiError(404, "TOWNSHIP_NOT_FOUND", "Township not found");
      validateRiderRuleAgainstDeliveryFee(input, township.deliveryFee, 1);

      const closesOpenEndedSource = current.active && current.effectiveTo === null;
      let predecessorAfterJson: string | null = null;
      if (closesOpenEndedSource) {
        if (input.effectiveFrom < localDate(new Date())) {
          throw new ApiError(409, "INVALID_SUCCESSOR_EFFECTIVE_DATE", "A successor to an open-ended rule cannot start in the past");
        }
        const sourceStart = localDate(current.effectiveFrom);
        if (input.effectiveFrom <= sourceStart) {
          throw new ApiError(409, "INVALID_SUCCESSOR_EFFECTIVE_DATE", "A successor must start after the predecessor's effective start date");
        }
        const predecessorEnd = dateBoundary(previousLocalDate(input.effectiveFrom), "effectiveTo");
        await assertNoOverlap(tx, current.riderId, current.townshipId, values, current.id);
        const predecessorAfter = await tx.riderCompensationRule.update({
          where: { id: current.id },
          data: { effectiveTo: predecessorEnd, updatedById: actor.id },
        });
        predecessorAfterJson = JSON.stringify(predecessorAfter);
      } else {
        await assertNoOverlap(tx, current.riderId, current.townshipId, values);
      }

      const latest = await tx.riderCompensationRule.findFirst({ where: { riderId: current.riderId, townshipId: current.townshipId }, orderBy: { version: "desc" }, select: { version: true } });
      const rule = await tx.riderCompensationRule.create({ data: { ...values, riderId: current.riderId, townshipId: current.townshipId, version: (latest?.version ?? 0) + 1, createdById: actor.id } });
      if (predecessorAfterJson) {
        await tx.riderCompensationRuleAudit.create({ data: {
          ruleId: current.id,
          actorId: actor.id,
          action: "SUCCESSOR_SCHEDULED",
          beforeJson: JSON.stringify(current),
          afterJson: predecessorAfterJson,
        } });
      }
      await tx.riderCompensationRuleAudit.create({ data: { ruleId: rule.id, actorId: actor.id, action: "VERSION_CREATED", beforeJson: JSON.stringify(current), afterJson: JSON.stringify(rule) } });
      return serializeRule(await tx.riderCompensationRule.findUniqueOrThrow({ where: { id: rule.id }, include: ruleInclude }));
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && (error.code === "P2002" || error.code === "P2034")) throw new ApiError(409, "COMPENSATION_RULE_CONFLICT", "The rule changed concurrently; reload and try again");
    throw error;
  }
}

async function scopedRule(id: string, actor: CompensationActor) {
  const user = await requireReadActor(prisma, actor);
  const rule = await prisma.riderCompensationRule.findUnique({ where: { id }, include: ruleInclude });
  if (!rule) throw new ApiError(404, "COMPENSATION_RULE_NOT_FOUND", "Rider compensation rule not found");
  await accessibleRider(prisma, rule.riderId, user);
  return { user, rule };
}

export async function deactivateRiderCompensationRule(id: string, actor: CompensationActor) {
  const user = await requireManager(prisma, actor);
  const source = await prisma.riderCompensationRule.findUnique({ where: { id }, select: { id: true, riderId: true } });
  if (!source) throw new ApiError(404, "COMPENSATION_RULE_NOT_FOUND", "Rider compensation rule not found");
  await accessibleRider(prisma, source.riderId, user);
  return prisma.$transaction(async (tx) => {
    const txUser = await requireManager(tx, actor);
    await accessibleRider(tx, source.riderId, txUser);
    const before = await tx.riderCompensationRule.findUniqueOrThrow({ where: { id } });
    if (!before.active) return serializeRule(await tx.riderCompensationRule.findUniqueOrThrow({ where: { id }, include: ruleInclude }));
    const after = await tx.riderCompensationRule.update({ where: { id }, data: { active: false, updatedById: actor.id } });
    await tx.riderCompensationRuleAudit.create({ data: { ruleId: id, actorId: actor.id, action: "DEACTIVATED", beforeJson: JSON.stringify(before), afterJson: JSON.stringify(after) } });
    return serializeRule(await tx.riderCompensationRule.findUniqueOrThrow({ where: { id }, include: ruleInclude }));
  });
}

export async function getRiderCompensationRuleHistory(id: string, actor: CompensationActor) {
  const { rule } = await scopedRule(id, actor);
  const versions = await prisma.riderCompensationRule.findMany({
    where: { riderId: rule.riderId, townshipId: rule.townshipId },
    include: {
      ...ruleInclude,
      audits: { include: { actor: { select: { id: true, name: true, role: true } } }, orderBy: { createdAt: "asc" } },
    },
    orderBy: { version: "desc" },
  });
  return versions.map((version) => serializeRule(version));
}

type PreviewInput = {
  riderId?: string; townshipId: string; previewDate: string; eligibleParcelCount: number; feeBase?: number;
  ruleId?: string; method?: CompensationRuleMethod; fixedUnit?: CompensationFixedUnit | null;
  baseAmount?: number | null; additionalParcelAmount?: number | null; percentageRateBps?: number | null;
};

function previewAmount(values: Pick<RuleValues, "method" | "fixedUnit" | "baseAmount" | "additionalParcelAmount" | "percentageRateBps">, eligibleParcelCount: number, feeBase: number) {
  const count = BigInt(eligibleParcelCount);
  const base = BigInt(feeBase);
  let fixed = 0n;
  if (values.method !== "PERCENTAGE") {
    const amount = BigInt(values.baseAmount ?? 0);
    fixed = values.fixedUnit === "PER_PARCEL" ? amount * count
      : values.fixedUnit === "BASE_PLUS_ADDITIONAL" ? amount + BigInt(values.additionalParcelAmount ?? 0) * (count > 1n ? count - 1n : 0n)
        : amount;
  }
  const numerator = values.method === "FIXED" ? 0n : base * BigInt(values.percentageRateBps ?? 0);
  const percentage = (numerator + 5000n) / 10000n;
  const total = fixed + percentage;
  if (total > BigInt(maxInteger)) throw new ApiError(400, "COMPENSATION_AMOUNT_OVERFLOW", "Previewed compensation exceeds the supported integer MMK amount");
  return { fixedComponent: Number(fixed), percentageComponent: Number(percentage), finalAmount: Number(total), rounding: { method: "NEAREST_WHOLE_MMK_HALF_UP", percentageNumerator: numerator.toString(), denominator: 10000 } };
}

export async function previewRiderCompensationRule(input: PreviewInput, actor: CompensationActor) {
  const user = await requireReadActor(prisma, actor);
  if (!input.riderId && (!input.method || input.ruleId)) throw new ApiError(400, "INVALID_COMPENSATION_PREVIEW", "Initial configuration preview requires a proposed method and cannot reference a saved rule");
  const rider = input.riderId ? await accessibleRider(prisma, input.riderId, user) : null;
  if (!rider && user.role !== "SUPERADMIN") throw new ApiError(403, "FORBIDDEN", "Only Superadmin may preview initial rider compensation configuration");
  const township = await prisma.township.findUnique({ where: { id: input.townshipId }, select: { id: true, code: true, nameEn: true, nameMy: true, deliveryFee: true } });
  if (!township) throw new ApiError(404, "TOWNSHIP_NOT_FOUND", "Township not found");
  const at = dateBoundary(input.previewDate, "previewDate");
  if (at < dateBoundary(localDate(new Date()), "today")) {
    throw new ApiError(400, "DELIVERY_FEE_HISTORY_UNAVAILABLE", "Historical township delivery fees are unavailable, so past compensation cannot be previewed");
  }
  if (township.deliveryFee == null) throw new ApiError(400, "DELIVERY_FEE_NOT_CONFIGURED", "Set the township delivery fee before configuring rider compensation");
  if (rider?.payModel === "SALARY" && !rider.variableCompensationEnabled) throw new ApiError(409, "SALARY_VARIABLE_COMPENSATION_DISABLED", "Enable variable compensation for this salary-only rider before previewing a township rule");
  if (!Number.isInteger(input.eligibleParcelCount) || input.eligibleParcelCount < 1 || input.eligibleParcelCount > maxInteger) throw new ApiError(400, "INVALID_ELIGIBLE_PARCEL_COUNT", "eligibleParcelCount must be a positive whole number");
  let rule: Prisma.RiderCompensationRuleGetPayload<{ include: typeof ruleInclude }> | null = null;
  let values: RuleValues;
  if (input.ruleId) {
    const scoped = await scopedRule(input.ruleId, actor);
    if (scoped.rule.riderId !== input.riderId || scoped.rule.townshipId !== input.townshipId) throw new ApiError(400, "COMPENSATION_RULE_SCOPE_MISMATCH", "Selected rule does not belong to this rider and township");
    if (!scoped.rule.active || scoped.rule.effectiveFrom > at || (scoped.rule.effectiveTo && scoped.rule.effectiveTo < at)) throw new ApiError(409, "COMPENSATION_RULE_NOT_EFFECTIVE", "Selected rule is not active on the preview date");
    rule = scoped.rule;
    values = { method: rule.method as CompensationRuleMethod, fixedUnit: rule.fixedUnit as CompensationFixedUnit | null, baseAmount: rule.baseAmount, additionalParcelAmount: rule.additionalParcelAmount, percentageRateBps: rule.percentageRateBps, effectiveFrom: rule.effectiveFrom, effectiveTo: rule.effectiveTo };
  } else if (input.method) {
    values = normalizeRuleInput({ ...input, method: input.method, effectiveFrom: input.previewDate, effectiveTo: input.previewDate });
  } else {
    const rules = await prisma.riderCompensationRule.findMany({ where: { riderId: input.riderId, townshipId: input.townshipId, active: true, effectiveFrom: { lte: at }, OR: [{ effectiveTo: null }, { effectiveTo: { gte: at } }] }, include: ruleInclude });
    if (rules.length === 0) throw new ApiError(404, "COMPENSATION_RULE_NOT_FOUND", "No active rider compensation rule applies on the preview date");
    if (rules.length > 1) throw new ApiError(409, "COMPENSATION_RULE_OVERLAP", "More than one active rider compensation rule applies on the preview date");
    rule = rules[0]!;
    values = { method: rule.method as CompensationRuleMethod, fixedUnit: rule.fixedUnit as CompensationFixedUnit | null, baseAmount: rule.baseAmount, additionalParcelAmount: rule.additionalParcelAmount, percentageRateBps: rule.percentageRateBps, effectiveFrom: rule.effectiveFrom, effectiveTo: rule.effectiveTo };
  }
  const feeBase = township.deliveryFee;
  const amounts = previewAmount(values, input.eligibleParcelCount, feeBase);
  const additionalParcelAmount = values.fixedUnit === "BASE_PLUS_ADDITIONAL"
    ? (values.additionalParcelAmount ?? 0) + previewAmount(values, 1, feeBase).percentageComponent
    : null;
  const compensationUnit = amounts.finalAmount > feeBase
    ? "FIRST_PARCEL"
    : additionalParcelAmount != null && additionalParcelAmount > feeBase ? "ADDITIONAL_PARCEL" : null;
  const offendingAmount = compensationUnit === "FIRST_PARCEL" ? amounts.finalAmount
    : compensationUnit === "ADDITIONAL_PARCEL" ? additionalParcelAmount : undefined;
  return {
    nonPosting: true,
    financialSideEffects: false,
    rider: rider ? { id: rider.id, name: rider.user.name, payModel: rider.payModel, variableCompensationEnabled: rider.variableCompensationEnabled } : null,
    township,
    selectedRule: rule ? serializeRule(rule, at) : { ...values, effectiveFrom: localDate(values.effectiveFrom), effectiveTo: values.effectiveTo ? localDate(values.effectiveTo) : null, status: "PROPOSED" },
    previewDate: input.previewDate,
    eligibleParcelCount: input.eligibleParcelCount,
    feeBase,
    maxCompensation: feeBase,
    withinFeeLimit: compensationUnit === null,
    ...(compensationUnit ? { offendingAmount, compensationUnit } : {}),
    ...amounts,
  };
}

export async function setRiderVariableCompensation(riderId: string, enabled: boolean, actor: CompensationActor) {
  const user = await requireOptInActor(prisma, actor);
  await accessibleRider(prisma, riderId, user);
  return prisma.$transaction(async (tx) => {
    const txUser = await requireOptInActor(tx, actor);
    await accessibleRider(tx, riderId, txUser);
    const rider = await tx.rider.findUnique({ where: { id: riderId }, include: { user: { select: { id: true, name: true } } } });
    if (!rider) throw new ApiError(404, "RIDER_NOT_FOUND", "Rider not found");
    if (rider.payModel !== "SALARY") throw new ApiError(409, "SALARY_ONLY_OPT_IN", "Variable compensation opt-in is only available for SALARY riders");
    if (rider.variableCompensationEnabled === enabled) return { riderId, enabled, changed: false };
    const updated = await tx.rider.update({ where: { id: riderId }, data: { variableCompensationEnabled: enabled } });
    await tx.userAdminAudit.create({ data: {
      action: enabled ? "RIDER_VARIABLE_COMPENSATION_ENABLED" : "RIDER_VARIABLE_COMPENSATION_DISABLED",
      actorId: actor.id, targetUserId: rider.user.id,
      beforeJson: JSON.stringify({ riderId, payModel: rider.payModel, variableCompensationEnabled: rider.variableCompensationEnabled }),
      afterJson: JSON.stringify({ riderId, payModel: updated.payModel, variableCompensationEnabled: updated.variableCompensationEnabled }),
    } });
    return { riderId, enabled: updated.variableCompensationEnabled, changed: true };
  });
}

export async function getRiderVariableCompensationHistory(riderId: string, actor: CompensationActor) {
  const user = await requireReadActor(prisma, actor);
  const rider = await accessibleRider(prisma, riderId, user);
  return prisma.userAdminAudit.findMany({
    where: { targetUserId: rider.userId, action: { in: ["RIDER_VARIABLE_COMPENSATION_ENABLED", "RIDER_VARIABLE_COMPENSATION_DISABLED"] } },
    include: { actor: { select: { id: true, name: true, role: true } } }, orderBy: { createdAt: "desc" },
  });
}
