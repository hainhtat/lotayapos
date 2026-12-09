import type { Prisma } from "@prisma/client";
import { prisma } from "../../config/database.js";
import { ApiError } from "../../utils/api-error.js";

export type LinkedPricingScope = "COMPANY" | "HUB" | "SHOP" | "HUB_SHOP";
export type LinkedPricingActor = { id: string; role: string };
type Db = Prisma.TransactionClient | typeof prisma;
export type LinkedPricingRuleForResolution = Pick<Prisma.LinkedDeliveryPricingRuleGetPayload<object>, "id" | "scopeKey" | "version" | "effectiveFrom" | "effectiveTo" | "additionalParcelAmount" | "active">;

const adminRoles = ["SUPERADMIN", "FINANCE"];

function scopeKey(scope: LinkedPricingScope, hubId?: string, shopId?: string) {
  if (scope === "COMPANY") return "COMPANY";
  if (scope === "HUB" && hubId) return `HUB:${hubId}`;
  if (scope === "SHOP" && shopId) return `SHOP:${shopId}`;
  if (scope === "HUB_SHOP" && hubId && shopId) return `HUB_SHOP:${hubId}:${shopId}`;
  throw new ApiError(400, "INVALID_PRICING_SCOPE", "Pricing scope requires the matching hub and/or shop identifiers");
}

function assertScopeShape(scope: LinkedPricingScope, hubId?: string | null, shopId?: string | null) {
  const valid = scope === "COMPANY" ? !hubId && !shopId
    : scope === "HUB" ? Boolean(hubId) && !shopId
      : scope === "SHOP" ? !hubId && Boolean(shopId)
        : scope === "HUB_SHOP" ? Boolean(hubId) && Boolean(shopId) : false;
  if (!valid) throw new ApiError(400, "INVALID_PRICING_SCOPE", "Pricing scope requires the matching hub and/or shop identifiers");
}

async function assertPricingAdmin(db: Db, actor: LinkedPricingActor) {
  const user = await db.user.findUnique({ where: { id: actor.id }, select: { role: true, active: true, hubId: true } });
  if (!user?.active || user.role !== actor.role || !adminRoles.includes(user.role)) {
    throw new ApiError(403, "FORBIDDEN", "Only Finance or Superadmin may manage linked-delivery pricing");
  }
  return user;
}

export async function listLinkedDeliveryPricingRules(actor: LinkedPricingActor) {
  const user = await assertPricingAdmin(prisma, actor);
  return prisma.linkedDeliveryPricingRule.findMany({
    where: user.role === "FINANCE"
      ? { OR: [{ scopeKey: "COMPANY" }, ...(user.hubId ? [{ scopeKey: `HUB:${user.hubId}` }, { scopeKey: { startsWith: `HUB_SHOP:${user.hubId}:` } }] : [])] }
      : {},
    include: { audits: { orderBy: { createdAt: "asc" } } },
    orderBy: [{ scopeKey: "asc" }, { version: "asc" }],
  });
}

export async function createLinkedDeliveryPricingRule(input: {
  scope: LinkedPricingScope;
  hubId?: string;
  shopId?: string;
  effectiveFrom: string;
  effectiveTo?: string;
  additionalParcelAmount: number;
}, actor: LinkedPricingActor) {
  const user = await assertPricingAdmin(prisma, actor);
  assertScopeShape(input.scope, input.hubId, input.shopId);
  if (user.role === "FINANCE" && (!user.hubId || !["HUB", "HUB_SHOP"].includes(input.scope) || input.hubId !== user.hubId)) {
    throw new ApiError(403, "FORBIDDEN", "Finance may manage linked pricing only for its own hub and hub-shop scopes");
  }
  if (!Number.isSafeInteger(input.additionalParcelAmount) || input.additionalParcelAmount < 0 || input.additionalParcelAmount > 2_147_483_647) {
    throw new ApiError(400, "INVALID_PRICING_AMOUNT", "Additional-parcel amount must be a non-negative integer MMK amount");
  }
  const effectiveFrom = new Date(input.effectiveFrom);
  const effectiveTo = input.effectiveTo ? new Date(input.effectiveTo) : null;
  if (Number.isNaN(effectiveFrom.getTime()) || (effectiveTo && Number.isNaN(effectiveTo.getTime())) || (effectiveTo && effectiveTo < effectiveFrom)) {
    throw new ApiError(400, "INVALID_EFFECTIVE_PERIOD", "Pricing effective period is invalid");
  }
  if (input.scope === "COMPANY" && effectiveTo) {
    throw new ApiError(400, "COMPANY_DEFAULT_MUST_REMAIN_OPEN", "Company default rules must remain open-ended so a default is always available");
  }
  const key = scopeKey(input.scope, input.hubId, input.shopId);
  if (input.hubId && !(await prisma.hub.findUnique({ where: { id: input.hubId }, select: { id: true } }))) throw new ApiError(404, "HUB_NOT_FOUND", "Hub not found");
  if (input.shopId && !(await prisma.onlineShop.findUnique({ where: { id: input.shopId }, select: { id: true } }))) throw new ApiError(404, "SHOP_NOT_FOUND", "Online shop not found");
  try {
    return await prisma.$transaction(async (tx) => {
      const latest = await tx.linkedDeliveryPricingRule.findFirst({ where: { scopeKey: key }, orderBy: { version: "desc" }, select: { version: true, effectiveFrom: true } });
      if (latest && effectiveFrom <= latest.effectiveFrom) throw new ApiError(409, "PRICING_VERSION_DATE_ORDER", "A new pricing version must have a later effective start than prior versions in its scope");
      const rule = await tx.linkedDeliveryPricingRule.create({
        data: {
          scope: input.scope,
          scopeKey: key,
          hubId: input.hubId ?? null,
          shopId: input.shopId ?? null,
          version: (latest?.version ?? 0) + 1,
          effectiveFrom,
          effectiveTo,
          additionalParcelAmount: input.additionalParcelAmount,
          createdById: actor.id,
        },
      });
      await tx.linkedDeliveryPricingRuleAudit.create({ data: { ruleId: rule.id, actorId: actor.id, action: "CREATED", afterJson: JSON.stringify(rule) } });
      return rule;
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    if ((error as { code?: string }).code === "P2002") throw new ApiError(409, "PRICING_VERSION_CONFLICT", "Pricing scope changed concurrently; reload and retry");
    throw error;
  }
}

export async function deactivateLinkedDeliveryPricingRule(id: string, actor: LinkedPricingActor) {
  await assertPricingAdmin(prisma, actor);
  return prisma.$transaction(async (tx) => {
    const rule = await tx.linkedDeliveryPricingRule.findUnique({ where: { id } });
    if (!rule) throw new ApiError(404, "PRICING_RULE_NOT_FOUND", "Linked-delivery pricing rule not found");
    const user = await assertPricingAdmin(tx, actor);
    if (user.role === "FINANCE" && (!user.hubId || !["HUB", "HUB_SHOP"].includes(rule.scope) || rule.hubId !== user.hubId)) {
      throw new ApiError(403, "FORBIDDEN", "Finance may manage linked pricing only for its own hub and hub-shop scopes");
    }
    if (!rule.active) return rule;
    if (rule.scopeKey === "COMPANY") {
      const now = new Date();
      const remainingDefault = await tx.linkedDeliveryPricingRule.findFirst({
        where: { id: { not: id }, scopeKey: "COMPANY", active: true, effectiveFrom: { lte: now }, OR: [{ effectiveTo: null }, { effectiveTo: { gte: now } }] },
        select: { id: true },
      });
      if (!remainingDefault) throw new ApiError(409, "COMPANY_DEFAULT_REQUIRED", "The active company default cannot be deactivated without another effective company default");
    }
    const updated = await tx.linkedDeliveryPricingRule.update({ where: { id }, data: { active: false } });
    await tx.linkedDeliveryPricingRuleAudit.create({ data: { ruleId: id, actorId: actor.id, action: "DEACTIVATED", beforeJson: JSON.stringify(rule), afterJson: JSON.stringify(updated) } });
    return updated;
  });
}

export function selectLinkedDeliveryPricingRule(candidates: LinkedPricingRuleForResolution[], input: { hubId: string | null; shopIds: string[]; at?: Date }) {
  const at = input.at ?? new Date();
  const uniqueShops = [...new Set(input.shopIds)];
  const keys = uniqueShops.length === 1 && input.hubId
    ? [`HUB_SHOP:${input.hubId}:${uniqueShops[0]}`, `SHOP:${uniqueShops[0]}`, `HUB:${input.hubId}`, "COMPANY"]
    : input.hubId ? [`HUB:${input.hubId}`, "COMPANY"] : ["COMPANY"];
  const eligible = candidates.filter((candidate) => candidate.active && candidate.effectiveFrom <= at && (!candidate.effectiveTo || candidate.effectiveTo >= at));
  const selected = keys.map((key) => eligible.filter((candidate) => candidate.scopeKey === key).sort((a, b) => b.effectiveFrom.getTime() - a.effectiveFrom.getTime())[0]).find(Boolean);
  if (!selected) throw new ApiError(409, "LINKED_PRICING_NOT_CONFIGURED", "No active linked-delivery pricing rule applies to this group");
  return selected;
}

export async function resolveLinkedDeliveryPricingRule(db: Db, input: { hubId: string | null; shopIds: string[]; at?: Date }) {
  const uniqueShops = [...new Set(input.shopIds)];
  const keys = new Set(uniqueShops.length === 1 && input.hubId
    ? [`HUB_SHOP:${input.hubId}:${uniqueShops[0]}`, `SHOP:${uniqueShops[0]}`, `HUB:${input.hubId}`, "COMPANY"]
    : input.hubId ? [`HUB:${input.hubId}`, "COMPANY"] : ["COMPANY"]);
  const candidates = await db.linkedDeliveryPricingRule.findMany({ where: { scopeKey: { in: [...keys] }, active: true } });
  return selectLinkedDeliveryPricingRule(candidates, input);
}
