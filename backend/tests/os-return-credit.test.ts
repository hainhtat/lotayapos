import { physicalReturnCreditAmount } from "../src/services/finance/os-returns.js";

describe("OS physical return credit amount", () => {
  test.each([
    ["partial collection of 60,000", "PARTIAL", 70000, 60000, 10000],
    ["partial collection of 40,000", "PARTIAL", 70000, 40000, 30000],
    ["fully cancelled parcel", "FAILED", 70000, 0, 70000],
    ["partial parcel after receipt status update", "RETURNED", 70000, 60000, 10000],
  ])("uses returned-goods value for %s", (_label, status, codAmount, actualCodCollected, expected) => {
    expect(physicalReturnCreditAmount({ status, codAmount, actualCodCollected })).toBe(expected);
  });

  test.each([null, -1, 70001])("rejects invalid Partial COD collection %s", (actualCodCollected) => {
    expect(() => physicalReturnCreditAmount({ status: "PARTIAL", codAmount: 70000, actualCodCollected }))
      .toThrow("Partial return requires actual COD collected");
  });

  test("does not calculate a physical return credit for Delivered parcels", () => {
    expect(() => physicalReturnCreditAmount({ status: "DELIVERED", codAmount: 70000, actualCodCollected: null }))
      .toThrow("Only a cancelled or Partial parcel confirmed as physically returned");
  });
});
