import { Prisma, PrismaClient } from "@prisma/client";

type EventStore = Pick<Prisma.TransactionClient, "riderCompensationEvent">;
type EventCreateData = Prisma.RiderCompensationEventUncheckedCreateInput;
type EarningCreateData = Prisma.RiderCompensationUncheckedCreateInput;

export class CompensationEventIdentityConflict extends Error {
  readonly code = "COMPENSATION_EVENT_IDENTITY_CONFLICT";

  constructor(eventKey: string) {
    super(`Compensation event identity ${eventKey} already exists with different immutable context`);
    this.name = "CompensationEventIdentityConflict";
  }
}

export class CompensationEarningPersistenceError extends Error {
  readonly code: "COMPENSATION_EVENT_NOT_FOUND" | "LEGACY_COMPENSATION_EVENT" | "EARNING_EVENT_CONTEXT_MISMATCH";

  constructor(code: CompensationEarningPersistenceError["code"], message: string) {
    super(message);
    this.name = "CompensationEarningPersistenceError";
    this.code = code;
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
    return { event: existing, created: false } as const;
  }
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
  const existing = await db.riderCompensationEvent.findUnique({ where: { eventKey: input.eventKey } });
  if (existing) {
    assertSameImmutableContext(existing, input);
    return { event: existing, created: false } as const;
  }

  try {
    const result = await db.$transaction((tx) => createOrGetCompensationEventInTransaction(tx, input), {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
    });
    return result;
  } catch (error) {
    const code = (error as { code?: string } | null)?.code;
    if (code !== "P2002" && code !== "P2034") throw error;
    const winner = await db.riderCompensationEvent.findUnique({ where: { eventKey: input.eventKey } });
    if (!winner) throw error;
    assertSameImmutableContext(winner, input);
    return { event: winner, created: false } as const;
  }
}

/**
 * Insert-only earning persistence boundary. Lifecycle updates are deliberately
 * not exposed here; a later posting milestone must whitelist lifecycle fields.
 */
export async function createCompensationEarningSnapshotInTransaction(
  tx: Prisma.TransactionClient,
  input: EarningCreateData,
) {
  const event = await tx.riderCompensationEvent.findUnique({ where: { id: input.eventId } });
  if (!event) throw new CompensationEarningPersistenceError("COMPENSATION_EVENT_NOT_FOUND", "Compensation event not found");
  if (event.batchEngine !== "NEW") {
    throw new CompensationEarningPersistenceError("LEGACY_COMPENSATION_EVENT", "A NEW-engine earning cannot be attached to a LEGACY event");
  }
  if (event.status !== "READY"
    || !event.completingRiderId
    || !event.townshipId
    || !event.hubId
    || !event.businessDate
    || input.riderId !== event.completingRiderId
    || input.townshipId !== event.townshipId
    || input.hubId !== event.hubId
    || !sameInstant(input.businessDate, event.businessDate)) {
    throw new CompensationEarningPersistenceError("EARNING_EVENT_CONTEXT_MISMATCH", "Earning context must match a ready NEW compensation event");
  }
  return tx.riderCompensation.create({ data: input });
}
