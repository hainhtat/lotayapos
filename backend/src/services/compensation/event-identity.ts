import { CompensationError } from "./errors.js";

function segment(value: string, name: string): string {
  if (!value.trim()) throw new CompensationError("INVALID_EVENT_IDENTITY", `${name} is required`, { field: name });
  return encodeURIComponent(value);
}

/** Identity contracts for future event integration; these helpers do not create events. */
export function parcelCompensationEventKey(completedWayId: string): string {
  return `parcel:${segment(completedWayId, "completedWayId")}`;
}

export function partialCompensationEventKey(input: { originalPartialWayId: string; deliveredConfirmationId: string; physicalReturnConfirmationId: string }): string {
  return `partial:${segment(input.originalPartialWayId, "originalPartialWayId")}:${segment(input.deliveredConfirmationId, "deliveredConfirmationId")}:${segment(input.physicalReturnConfirmationId, "physicalReturnConfirmationId")}`;
}

export function linkedGroupCompensationEventKey(input: { linkGroupId: string; finalizationEventId: string }): string {
  return `link-group:${segment(input.linkGroupId, "linkGroupId")}:${segment(input.finalizationEventId, "finalizationEventId")}`;
}
