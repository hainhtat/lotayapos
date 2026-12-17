import type { Request } from "express";
import { validationResult } from "express-validator";
import { parcelTownshipIdsValidation } from "../src/validators/parcels.js";

async function validateTownshipIds(value: unknown) {
  const req = { body: {}, params: {}, query: { townshipIds: value }, headers: {} } as unknown as Request;
  await parcelTownshipIdsValidation.run(req);
  return validationResult(req);
}

describe("parcel list townshipIds query contract", () => {
  test("accepts an omitted or comma-separated list of unique township IDs", async () => {
    expect((await validateTownshipIds(undefined)).isEmpty()).toBe(true);
    expect((await validateTownshipIds("township-a, township-b")).isEmpty()).toBe(true);
  });

  const invalidCases: Array<[unknown, string]> = [
    ["", "empty list"],
    ["township-a,,township-b", "empty item"],
    ["township-a,township-a", "duplicate item"],
    [Array.from({ length: 51 }, (_, index) => `township-${index}`).join(","), "over limit"],
    [["township-a", "township-b"], "repeated query values"],
  ];
  test.each(invalidCases)("rejects %s (%s)", async (value: unknown) => {
    expect((await validateTownshipIds(value)).isEmpty()).toBe(false);
  });
});
