export type LinkedManifestParcel = {
  linkGroup?: { id: string; totalDeliveryFee: number; parcelStatuses?: string[] } | null;
  deliveryFee?: number | null;
};

export type RiderManifestParcel = LinkedManifestParcel & {
  codAmount: number;
  actualCodCollected?: number | null;
  status?: string;
  collectionMode?: string;
  paidToOsFeeIncluded?: boolean;
  commissionAmount?: number;
};

export type RiderManifestMoney = {
  riderCod: number;
  riderFees: number;
  paidToOs: number;
  commission: number;
  riderPayable: number;
};

export function isPaidToOs(parcel: Pick<RiderManifestParcel, "collectionMode">) {
  return parcel.collectionMode === "PAID_BY_OS";
}

/**
 * Values describe money the rider must hand over. Paid-to-OS funds are shown
 * separately, and commission reduces the rider balance even when no cash moved
 * through the rider.
 */
export function riderManifestMoney(parcels: RiderManifestParcel[]): RiderManifestMoney {
  const countedGroups = new Set<string>();
  return parcels.reduce<RiderManifestMoney>((totals, parcel) => {
    const paidToOs = isPaidToOs(parcel);
    const group = parcel.linkGroup;
    const firstGroupMember = !group || !countedGroups.has(group.id);
    if (group && firstGroupMember) countedGroups.add(group.id);

    const riderCod = parcel.status === "PARTIAL"
      ? parcel.actualCodCollected ?? 0
      : parcel.codAmount;
    if (!paidToOs) totals.riderCod += riderCod;
    else totals.paidToOs += parcel.codAmount;

    if (firstGroupMember) {
      const fee = group ? group.totalDeliveryFee : parcel.deliveryFee ?? 0;
      const groupComplete = !group?.parcelStatuses || group.parcelStatuses.every((status) => status === "DELIVERED");
      if (!group || groupComplete) {
        if (paidToOs && parcel.paidToOsFeeIncluded) totals.paidToOs += fee;
        else totals.riderFees += fee;
      }
    }
    totals.commission += parcel.commissionAmount ?? 0;
    totals.riderPayable = totals.riderCod + totals.riderFees - totals.commission;
    return totals;
  }, { riderCod: 0, riderFees: 0, paidToOs: 0, commission: 0, riderPayable: 0 });
}

/** Keep visible group members together without changing which parcels were selected. */
export function groupManifestParcels<T extends LinkedManifestParcel>(parcels: T[]): T[] {
  const groups = new Map<string, T[]>();
  for (const parcel of parcels) {
    const id = parcel.linkGroup?.id;
    if (id) groups.set(id, [...(groups.get(id) ?? []), parcel]);
  }
  const emitted = new Set<string>();
  return parcels.flatMap((parcel) => {
    const id = parcel.linkGroup?.id;
    if (!id) return [parcel];
    if (emitted.has(id)) return [];
    emitted.add(id);
    return groups.get(id) ?? [parcel];
  });
}

/** A linked delivery has one shared fee, even when only some members pass the manifest filters. */
export function manifestFeeTotal(parcels: LinkedManifestParcel[]): number {
  const counted = new Set<string>();
  return parcels.reduce((sum, parcel) => {
    const group = parcel.linkGroup;
    if (!group) return sum + (parcel.deliveryFee ?? 0);
    if (counted.has(group.id)) return sum;
    counted.add(group.id);
    return sum + group.totalDeliveryFee;
  }, 0);
}
