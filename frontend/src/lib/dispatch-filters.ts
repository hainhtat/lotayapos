export type DispatchFilters = {
  queue: string;
  q: string;
  shopId: string;
  batchId: string;
  riderId: string;
  assignmentStatus: string;
  /** Comma-delimited township master-data IDs for the additive multi-select filter. */
  townshipIds: string;
  /** Legacy scalar text filter retained for existing shared links. */
  township: string;
  trackingNumber: string;
  orderId: string;
  customerName: string;
  status: string;
  showCompleted: string;
  from: string;
  to: string;
  sortBy: string;
  sortDirection: string;
};

export const emptyDispatchFilters: DispatchFilters = {
  queue: "", q: "", shopId: "", batchId: "", riderId: "", assignmentStatus: "", townshipIds: "", township: "",
  trackingNumber: "", orderId: "", customerName: "", status: "", showCompleted: "", from: "", to: "",
  sortBy: "", sortDirection: "",
};

export function dispatchFiltersFromSearch(params: URLSearchParams, lockedQueue = ""): DispatchFilters {
  const filters = { ...emptyDispatchFilters };
  for (const key of Object.keys(filters) as Array<keyof DispatchFilters>) filters[key] = params.get(key) ?? "";
  if (filters.status === "DELIVERED" || filters.status === "RETURNED") filters.showCompleted = "true";
  if (lockedQueue) filters.queue = lockedQueue;
  return filters;
}

export function dispatchFiltersToSearch(filters: DispatchFilters) {
  return new URLSearchParams(Object.entries(filters).filter(([, value]) => value));
}
