import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { assertCompensationFoundationTestDatabaseUrl } from "./helpers/compensation-test-database.js";

describe("compensation persistence test database guard", () => {
  test("requires explicit test database configuration", () => {
    expect(() => assertCompensationFoundationTestDatabaseUrl(undefined))
      .toThrow("COMPENSATION_FOUNDATION_TEST_DATABASE_URL");
  });

  test("rejects the default development database URL", () => {
    expect(() => assertCompensationFoundationTestDatabaseUrl("file:./dev.db"))
      .toThrow("development and shared databases are not allowed");
    expect(() => assertCompensationFoundationTestDatabaseUrl(pathToFileURL(join(process.cwd(), "dev.db")).href))
      .toThrow("development and shared databases are not allowed");
  });

  test("accepts only the runner's dedicated temporary SQLite location", () => {
    const directory = mkdtempSync(join(tmpdir(), "lotaya-compensation-foundation-"));
    try {
      const url = pathToFileURL(join(directory, "compensation-foundation.db")).href;
      expect(assertCompensationFoundationTestDatabaseUrl(url)).toBe(url);
      expect(() => assertCompensationFoundationTestDatabaseUrl("postgresql://localhost/lotaya_test"))
        .toThrow("runner-owned schema in a localhost database ending in _test");
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  test("accepts only a runner-owned localhost PostgreSQL test schema", () => {
    const valid = "postgresql://localhost/lotaya_test?schema=lotaya_compensation_foundation_a1b2&options=-c%20search_path%3Dlotaya_compensation_foundation_a1b2";
    expect(assertCompensationFoundationTestDatabaseUrl(valid)).toBe(valid);
    expect(() => assertCompensationFoundationTestDatabaseUrl("postgresql://localhost/lotaya_test"))
      .toThrow("runner-owned schema");
    expect(() => assertCompensationFoundationTestDatabaseUrl("postgresql://db.example/lotaya_test?schema=lotaya_compensation_foundation_a1b2&options=-c%20search_path%3Dlotaya_compensation_foundation_a1b2"))
      .toThrow("runner-owned schema");
  });
});
