import { buildParcelListWhere } from "../src/services/parcel.service.js";

const scope = { id: "manager", role: "OPERATIONS_MANAGER", hubId: "hub-a", riderId: null };

describe("dispatch work queues", () => {
  afterEach(() => jest.restoreAllMocks());

  test("excludes voided entries when requested without changing the audit list", () => {
    expect(buildParcelListWhere(scope, false, { excludeVoided: true })).toEqual({ AND: [
      { batch: { hubId: "hub-a" } },
      { status: { not: "VOIDED" } },
    ] });
    expect(buildParcelListWhere(scope, false, { status: "VOIDED" })).toEqual({ AND: [
      { batch: { hubId: "hub-a" } },
      { status: "VOIDED" },
    ] });
  });

  test("excludes completed parcels before pagination while preserving other filters", () => {
    expect(buildParcelListWhere(scope, false, { excludeVoided: true, excludeCompleted: true, shopId: "shop-a" })).toEqual({ AND: [
      { batch: { hubId: "hub-a" } },
      { status: { not: "VOIDED" } },
      { status: { notIn: ["DELIVERED", "RETURNED"] } },
      { batch: { shopId: "shop-a" } },
    ] });
    expect(buildParcelListWhere(scope, false, { excludeVoided: true, status: "DELIVERED" })).toEqual({ AND: [
      { batch: { hubId: "hub-a" } },
      { status: { not: "VOIDED" } },
      { status: "DELIVERED" },
    ] });
  });

  test("overdue uses first recorded timestamp and keeps hub and batch scope", () => {
    jest.spyOn(Date, "now").mockReturnValue(Date.parse("2026-09-16T12:00:00Z"));
    expect(buildParcelListWhere(scope, false, { queue: "overdue", batchId: "old-batch" })).toEqual({ AND: [
      { batch: { hubId: "hub-a" } },
      { status: { notIn: ["DELIVERED", "RETURNED", "VOIDED"] }, createdAt: { lte: new Date("2026-09-13T12:00:00Z") } },
      { batchId: "old-batch" },
    ] });
  });

  test("rescheduled work excludes physical OS returns and completed deliveries", () => {
    expect(buildParcelListWhere(scope, false, { queue: "rescheduled" })).toEqual({ AND: [
      { batch: { hubId: "hub-a" } },
      { status: { notIn: ["DELIVERED", "RETURNED", "PENDING_RETURN", "VOIDED"] }, reasonCode: { in: ["DATE_CHANGE", "DELIVERY_DATE_CHANGE", "RESCHEDULE"] } },
    ] });
    expect(buildParcelListWhere(scope, false, { queue: "return-to-os" })).toEqual({ AND: [
      { batch: { hubId: "hub-a" } },
      { status: { in: ["PENDING_RETURN", "REJECTED"] } },
    ] });
  });

  test("with-riders shows only parcels currently out for delivery", () => {
    expect(buildParcelListWhere(scope, false, { queue: "with-riders" })).toEqual({ AND: [
      { batch: { hubId: "hub-a" } },
      { status: "OUT_FOR_DELIVERY" },
    ] });
  });

  test("matches any selected township while AND-composing other filters", () => {
    expect(buildParcelListWhere(scope, false, { townshipIds: ["township-a", "township-b"], batchId: "batch-a" })).toEqual({ AND: [
      { batch: { hubId: "hub-a" } },
      { batchId: "batch-a" },
      { townshipId: { in: ["township-a", "township-b"] } },
    ] });
  });

  test("keeps legacy scalar township filtering unchanged", () => {
    expect(buildParcelListWhere(scope, false, { townshipId: "township-a" })).toEqual({ AND: [
      { batch: { hubId: "hub-a" } },
      { townshipId: "township-a" },
    ] });
  });
});
