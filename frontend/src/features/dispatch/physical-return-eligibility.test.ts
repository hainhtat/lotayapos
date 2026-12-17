import { describe, expect, it } from "vitest";
import { canConfirmPhysicalReturnSelection, canConfirmPhysicalReturnsForRole } from "./physical-return-eligibility";

describe("physical return confirmation eligibility", () => {
  it("allows only complete selections of eligible pending physical returns within the API cap", () => {
    expect(canConfirmPhysicalReturnSelection([{ status: "FAILED" }, { status: "PARTIAL" }])).toBe(true);
    expect(canConfirmPhysicalReturnSelection([{ status: "CREATED" }])).toBe(false);
    expect(canConfirmPhysicalReturnSelection([{ status: "REJECTED" }], 2)).toBe(false);
    expect(canConfirmPhysicalReturnSelection(Array.from({ length: 51 }, () => ({ status: "PENDING_RETURN" })))).toBe(false);
  });

  it("matches the existing physical receipt endpoint roles without granting Dispatcher access", () => {
    expect(canConfirmPhysicalReturnsForRole("SUPERADMIN")).toBe(true);
    expect(canConfirmPhysicalReturnsForRole("OPERATIONS_MANAGER")).toBe(true);
    expect(canConfirmPhysicalReturnsForRole("FINANCE")).toBe(true);
    expect(canConfirmPhysicalReturnsForRole("DISPATCHER")).toBe(false);
    expect(canConfirmPhysicalReturnsForRole("AUDITOR")).toBe(false);
  });
});
