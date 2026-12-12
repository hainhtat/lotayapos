import { Prisma, PrismaClient } from "@prisma/client";
import { calculateCompensation } from "./calculator.js";
import { resolveCompensationRule } from "./rule-resolver.js";
import type { CompensationCalculation, CompensationRuleResolution, CompensationRuleSnapshot } from "./types.js";

type EventStore = Pick<Prisma.TransactionClient, "riderCompensationEvent">;
type EventCreateData = Prisma.RiderCompensationEventUncheckedCreateInput;

export type CompensationEarningEvidence = {
  eventId: string;
  resolution: CompensationRuleResolution;
  calculation: CompensationCalculation;
};

export class CompensationEventIdentityConflict extends Error {
  readonly code = "COMPENSATION_EVENT_IDENTITY_CONFLICT";

  constructor(eventKey: string) {
    super(`Compensation event identity ${eventKey} already exists with different immutable context`);
    this.name = "CompensationEventIdentityConflict";
  }
}

export class CompensationEarningPersistenceError extends Error {
  readonly code:
    | "COMPENSATION_EVENT_NOT_FOUND"
    | "LEGACY_COMPENSATION_EVENT"
    | "EARNING_EVENT_CONTEXT_MISMATCH"
    | "INVALID_EARNING_EVIDENCE"
    | "COMPENSATION_RULE_MISMATCH";

  constructor(code: CompensationEarningPersistenceError["code"], message: string) {
    super(message);
    this.name = "CompensationEarningPersistenceError";
    this.code = code;
  }
}

export class CompensationEventProvenanceError extends Error {
  readonly code = "COMPENSATION_EVENT_PROVENANCE_INVALID";

  constructor(message: string) {
    super(message);
    this.name = "CompensationEventProvenanceError";
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function sameRuleSnapshot(left: unknown, right: CompensationRuleSnapshot): boolean {
  const candidate = asRecord(left);
  if (!candidate) return false;
  const fields: (keyof CompensationRuleSnapshot)[] = [
    "id", "riderId", "townshipId", "version", "active", "effectiveFrom", "effectiveTo",
    "method", "fixedUnit", "baseAmount", "additionalParcelAmount", "percentageRateBps",
  ];
  return fields.every((field) => {
    if (field === "effectiveFrom" || field === "effectiveTo") {
      return sameInstant(candidate[field] as Date | string | null | undefined, right[field]);
    }
    return candidate[field] === right[field];
  });
}

function sameCalculation(left: unknown, right: CompensationCalculation): boolean {
  const candidate = asRecord(left);
  if (!candidate) return false;
  const fixedInputs = asRecord(candidate.fixedInputs);
  const rounding = asRecord(candidate.rounding);
  const feeCeiling = asRecord(candidate.feeCeiling);
  return candidate.method === right.method
    && candidate.fixedUnit === right.fixedUnit
    && candidate.eligibleParcelCount === right.eligibleParcelCount
    && candidate.feeSnapshot === right.feeSnapshot
    && fixedInputs?.baseAmount === right.fixedInputs.baseAmount
    && fixedInputs?.additionalParcelAmount === right.fixedInputs.additionalParcelAmount
    && candidate.percentageRateBps === right.percentageRateBps
    && candidate.fixedComponent === right.fixedComponent
    && candidate.percentageComponent === right.percentageComponent
    && candidate.finalAmount === right.finalAmount
    && rounding?.method === right.rounding.method
    && rounding?.percentageNumerator === right.rounding.percentageNumerator
    && rounding?.denominator === right.rounding.denominator
    && feeCeiling?.maximumAmount === right.feeCeiling.maximumAmount
    && feeCeiling?.withinFeeLimit === true;
}

function businessDateAtUtcMidnight(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? date : null;
}

async function validateParcelEventProvenance(
  tx: Prisma.TransactionClient,
  input: EventCreateData,
) {
  if (input.scope !== "PARCEL" || !input.sourceParcelId || !input.sourceWayId || input.linkGroupId) {
    throw new CompensationEventProvenanceError("Parcel compensation events require one parcel and its completed delivery way");
  }
  const [parcel, way] = await Promise.all([
    tx.parcel.findUnique({ where: { id: input.sourceParcelId }, select: { id: true, batchId: true, riderId: true, townshipId: true, linkGroupId: true } }),
    tx.deliveryWay.findUnique({ where: { id: input.sourceWayId }, select: { id: true, parcelId: true, riderId: true, outcome: true, completedAt: true } }),
  ]);
  if (!parcel || !way || way.parcelId !== parcel.id || way.outcome !== "DELIVERED" || !way.completedAt || parcel.linkGroupId) {
    throw new CompensationEventProvenanceError("Source parcel and completed delivery way do not describe an eligible unlinked delivery");
  }
  const batch = await tx.batch.findUnique({ where: { id: parcel.batchId }, select: { id: true, hubId: true, compensationEngine: true } });
  if (!batch
    || input.batchId !== parcel.batchId
    || input.batchId !== batch.id
    || input.batchEngine !== batch.compensationEngine
    || input.batchEngine !== "NEW"
    || input.completingRiderId !== way.riderId
    || input.completingRiderId !== parcel.riderId
    || input.townshipId !== parcel.townshipId
    || input.hubId !== batch.hubId
    || input.sourceEventReference !== way.id
    || input.eventKey !== `parcel:${encodeURIComponent(way.id)}`
    || !sameInstant(input.eventAt, way.completedAt)) {
    throw new CompensationEventProvenanceError("Compensation event context does not match its persisted parcel, batch, rider, township, hub, or delivery way");
  }
}

function sameInstant(left: Date | string | null | undefined, right: Date | string | null | undefined) {
  if (left == null || right == null) return left == null && right == null;
  const leftDate = left instanceof Date ? left : new Date(left);
  const rightDate = right instanceof Date ? right : new Date(right);
  return Number.isFinite(leftDate.getTime())
    && Number.isFinite(rightDate.getTime())
    && leftDate.getTime() === rightDate.getTime();
}

function sameImmutableContext(
  existing: Awaited<ReturnType<EventStore["riderCompensationEvent"]["findUnique"]>>,
  input: EventCreateData,
): boolean {
  if (!existing) return false;
  return existing.eventKey === input.eventKey
    && existing.scope === input.scope
    && existing.sourceEventReference === input.sourceEventReference
    && (existing.sourceReferencesJson ?? null) === (input.sourceReferencesJson ?? null)
    && (existing.sourceParcelId ?? null) === (input.sourceParcelId ?? null)
    && (existing.sourceWayId ?? null) === (input.sourceWayId ?? null)
    && (existing.linkGroupId ?? null) === (input.linkGroupId ?? null)
    && existing.batchId === input.batchId
    && existing.batchEngine === input.batchEngine
    && (existing.completingRiderId ?? null) === (input.completingRiderId ?? null)
    && (existing.townshipId ?? null) === (input.townshipId ?? null)
    && (existing.hubId ?? null) === (input.hubId ?? null)
    && sameInstant(existing.eventAt, input.eventAt)
    && sameInstant(existing.businessDate, input.businessDate)
    && existing.hubTimezone === input.hubTimezone;
}

function assertSameImmutableContext(
  existing: Awaited<ReturnType<EventStore["riderCompensationEvent"]["findUnique"]>>,
  input: EventCreateData,
) {
  if (!sameImmutableContext(existing, input)) throw new CompensationEventIdentityConflict(input.eventKey);
}

/**
 * Transaction-level idempotency helper. A concurrent unique-key race is left
 * to the caller to retry after its transaction rolls back.
 */
export async function createOrGetCompensationEventInTransaction(
  tx: Prisma.TransactionClient,
  input: EventCreateData,
) {
  const existing = await tx.riderCompensationEvent.findUnique({ where: { eventKey: input.eventKey } });
  if (existing) {
    assertSameImmutableContext(existing, input);
    await validateParcelEventProvenance(tx, input);
    return { event: existing, created: false } as const;
  }
  await validateParcelEventProvenance(tx, input);
  const event = await tx.riderCompensationEvent.create({ data: input });
  return { event, created: true } as const;
}

/**
 * Create or retrieve an event under its unique stable identity. If concurrent
 * transactions race, the unique index elects one winner; matching retries
 * return that row, while a reused key with different context is rejected.
 */
export async function createOrGetCompensationEvent(
  db: PrismaClient,
  input: EventCreateData,
) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await db.$transaction((tx) => createOrGetCompensationEventInTransaction(tx, input), {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      });
    } catch (error) {
      const code = (error as { code?: string } | null)?.code;
      if ((code !== "P2002" && code !== "P2034") || attempt === 2) throw error;
    }
  }
  throw new Error("Compensation event retry exhausted");
}

/**
 * Insert-only earning persistence boundary. Lifecycle updates are deliberately
 * not exposed here; a later posting milestone must whitelist lifecycle fields.
 */
export async function createCompensationEarningSnapshotInTransaction(
  tx: Prisma.TransactionClient,
  input: CompensationEarningEvidence,
) {
  const evidence = asRecord(input);
  const resolutionInput = asRecord(evidence?.resolution);
  const calculationInput = asRecord(evidence?.calculation);
  const resolutionRule = asRecord(resolutionInput?.rule);
  if (!evidence || typeof evidence.eventId !== "string" || !resolutionInput || !resolutionRule
    || typeof resolutionInput.businessDate !== "string"
    || typeof resolutionInput.eventAt !== "string"
    || typeof resolutionInput.timeZone !== "string"
    || !calculationInput) {
    throw new CompensationEarningPersistenceError("INVALID_EARNING_EVIDENCE", "Validated rule resolution and calculation evidence are required");
  }
  const event = await tx.riderCompensationEvent.findUnique({
    where: { id: evidence.eventId },
    include: { sourceParcel: { select: { id: true, batchId: true, riderId: true, townshipId: true, deliveryFee: true, linkGroupId: true } } },
  });
  if (!event) throw new CompensationEarningPersistenceError("COMPENSATION_EVENT_NOT_FOUND", "Compensation event not found");
  try {
    await validateParcelEventProvenance(tx, event);
  } catch (error) {
    throw new CompensationEarningPersistenceError("EARNING_EVENT_CONTEXT_MISMATCH", `Persisted event provenance is invalid: ${(error as Error).message}`);
  }
  if (event.batchEngine !== "NEW") {
    throw new CompensationEarningPersistenceError("LEGACY_COMPENSATION_EVENT", "A NEW-engine earning cannot be attached to a LEGACY event");
  }
  if (event.scope !== "PARCEL"
    || !event.sourceParcel
    || !event.sourceWayId
    || event.sourceParcel.linkGroupId
    || event.sourceParcel.batchId !== event.batchId
    || event.status !== "READY"
    || !event.completingRiderId
    || !event.townshipId
    || !event.hubId
    || !event.businessDate
    || event.sourceParcel.riderId !== event.completingRiderId
    || event.sourceParcel.townshipId !== event.townshipId) {
    throw new CompensationEarningPersistenceError("EARNING_EVENT_CONTEXT_MISMATCH", "Earning context must match a ready NEW parcel event and its persisted source");
  }
  const resolution = resolutionInput as unknown as CompensationRuleResolution;
  const candidates = await tx.riderCompensationRule.findMany({ where: { riderId: event.completingRiderId!, townshipId: event.townshipId! } });
  const ruleSnapshots: CompensationRuleSnapshot[] = candidates.map((rule) => ({
    id: rule.id, riderId: rule.riderId, townshipId: rule.townshipId, version: rule.version,
    active: rule.active, effectiveFrom: rule.effectiveFrom, effectiveTo: rule.effectiveTo,
    method: rule.method, fixedUnit: rule.fixedUnit, baseAmount: rule.baseAmount,
    additionalParcelAmount: rule.additionalParcelAmount, percentageRateBps: rule.percentageRateBps,
  }));
  let persistedResolution: CompensationRuleResolution;
  try {
    persistedResolution = resolveCompensationRule({
      riderId: event.completingRiderId,
      townshipId: event.townshipId,
      eventAt: event.eventAt,
      timeZone: event.hubTimezone,
      candidates: ruleSnapshots,
    });
  } catch (error) {
    throw new CompensationEarningPersistenceError("COMPENSATION_RULE_MISMATCH", `Persisted compensation rule cannot be resolved: ${(error as Error).message}`);
  }
  if (!sameRuleSnapshot(resolution.rule, persistedResolution.rule)
    || resolution.rule.id !== persistedResolution.rule.id
    || resolution.rule.version !== persistedResolution.rule.version
    || resolution.businessDate !== persistedResolution.businessDate
    || !sameInstant(resolution.eventAt, persistedResolution.eventAt)
    || resolution.timeZone !== persistedResolution.timeZone
    || !sameInstant(event.businessDate, businessDateAtUtcMidnight(persistedResolution.businessDate))) {
    throw new CompensationEarningPersistenceError("COMPENSATION_RULE_MISMATCH", "Rule resolution identity, version, date, or context does not match persisted rule data");
  }

  let recomputed: CompensationCalculation;
  try {
    recomputed = calculateCompensation({
      rule: persistedResolution.rule,
      eligibleParcelCount: 1,
      feeSnapshot: event.sourceParcel.deliveryFee,
    });
  } catch (error) {
    throw new CompensationEarningPersistenceError("INVALID_EARNING_EVIDENCE", `Persisted event cannot produce a valid earning: ${(error as Error).message}`);
  }
  if (!sameCalculation(calculationInput, recomputed)) {
    throw new CompensationEarningPersistenceError("INVALID_EARNING_EVIDENCE", "Calculation evidence does not match the persisted rule and delivery-fee snapshot");
  }

  return tx.riderCompensation.create({ data: {
    eventId: event.id,
    riderId: event.completingRiderId,
    townshipId: event.townshipId,
    hubId: event.hubId,
    businessDate: event.businessDate,
    ruleId: persistedResolution.rule.id,
    ruleVersion: persistedResolution.rule.version,
    method: recomputed.method,
    fixedUnit: recomputed.fixedUnit,
    percentageRateBps: recomputed.percentageRateBps,
    baseAmount: recomputed.fixedInputs.baseAmount,
    additionalParcelAmount: recomputed.fixedInputs.additionalParcelAmount,
    eligibleParcelCount: recomputed.eligibleParcelCount,
    feeSnapshot: recomputed.feeSnapshot,
    fixedComponent: recomputed.fixedComponent,
    percentageComponent: recomputed.percentageComponent,
    finalAmount: recomputed.finalAmount,
    roundingMethod: recomputed.rounding.method,
    roundingEvidence: JSON.stringify({
      percentageNumerator: recomputed.rounding.percentageNumerator,
      denominator: recomputed.rounding.denominator,
    }),
  } });
}
