const physicalReturnEligibleStatuses = new Set(["FAILED", "REJECTED", "PENDING_RETURN", "PARTIAL"]);
const physicalReturnConfirmationRoles = new Set(["SUPERADMIN", "FINANCE", "OPERATIONS_MANAGER"]);

/** Mirrors the existing physical-return receive endpoint's batch cap and statuses for UI visibility only. */
export function canConfirmPhysicalReturnSelection(parcels: readonly { status: string }[], selectedCount = parcels.length) {
  return selectedCount > 0
    && selectedCount <= 50
    && parcels.length === selectedCount
    && parcels.every((parcel) => physicalReturnEligibleStatuses.has(parcel.status));
}

/** Keep controls aligned with the roles authorized by the existing receive endpoint. */
export function canConfirmPhysicalReturnsForRole(role?: string) {
  return Boolean(role && physicalReturnConfirmationRoles.has(role));
}
