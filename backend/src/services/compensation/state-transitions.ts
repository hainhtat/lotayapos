import { CompensationError } from "./errors.js";

export type EarningStatus = "PENDING" | "POSTED" | "FAILED";
export type ExceptionStatus = "OPEN" | "ACKNOWLEDGED" | "RESOLVED";
export type OutboxStatus = "PENDING" | "PROCESSING" | "COMPLETED" | "FAILED";
export type PostingAttemptStatus = "STARTED" | "POSTED" | "FAILED" | "ABANDONED";
export type CompensationStateEntity = "earning" | "exception" | "outbox" | "postingAttempt";

const transitions: Record<CompensationStateEntity, Record<string, readonly string[]>> = {
  earning: {
    PENDING: ["POSTED", "FAILED"],
    FAILED: ["POSTED"],
    POSTED: [],
  },
  exception: {
    OPEN: ["ACKNOWLEDGED", "RESOLVED"],
    ACKNOWLEDGED: ["RESOLVED"],
    RESOLVED: ["OPEN"],
  },
  outbox: {
    PENDING: ["PROCESSING"],
    PROCESSING: ["COMPLETED", "FAILED", "PENDING"],
    FAILED: ["PENDING"],
    COMPLETED: [],
  },
  postingAttempt: {
    STARTED: ["POSTED", "FAILED", "ABANDONED"],
    POSTED: [],
    FAILED: [],
    ABANDONED: [],
  },
};

export function canTransitionCompensationState(entity: CompensationStateEntity, from: string, to: string): boolean {
  return transitions[entity][from]?.includes(to) ?? false;
}

export function assertCompensationStateTransition(entity: CompensationStateEntity, from: string, to: string): void {
  if (!canTransitionCompensationState(entity, from, to)) {
    throw new CompensationError("INVALID_STATE_TRANSITION", `Cannot change ${entity} state from ${from} to ${to}`, { entity, from, to });
  }
}
