import { tmpdir } from "node:os";
import { dirname, isAbsolute, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const temporaryDatabaseDirectoryPrefix = "lotaya-compensation-foundation-";
const temporaryPostgresSchemaPrefix = "lotaya_compensation_foundation_";

/** Reject every compensation test target except runner-owned disposable SQLite files or PostgreSQL schemas. */
export function assertCompensationFoundationTestDatabaseUrl(value: string | undefined): string {
  if (!value) {
    throw new Error(
      "Compensation foundation persistence tests require COMPENSATION_FOUNDATION_TEST_DATABASE_URL. " +
      "Run `npm run test:compensation-foundation` for SQLite or `npm run test:compensation-foundation:postgresql` for PostgreSQL.",
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error("COMPENSATION_FOUNDATION_TEST_DATABASE_URL must be a runner-owned temporary database URL");
  }
  if (["postgres:", "postgresql:"].includes(parsed.protocol)) {
    const schema = parsed.searchParams.get("schema");
    const options = parsed.searchParams.get("options") ?? "";
    if (!new Set(["127.0.0.1", "localhost", "[::1]"]).has(parsed.hostname)
      || !/^\/[a-zA-Z0-9_]+_test$/.test(parsed.pathname)
      || !schema?.startsWith(temporaryPostgresSchemaPrefix)
      || !/^[a-z0-9_]+$/.test(schema)
      || !options.includes(`search_path=${schema}`)) {
      throw new Error("Compensation foundation PostgreSQL tests require a runner-owned schema in a localhost database ending in _test");
    }
    return value;
  }
  if (parsed.protocol !== "file:" || parsed.search || parsed.hash || parsed.hostname || !parsed.pathname.startsWith("/")) {
    throw new Error("Compensation foundation persistence tests only accept an isolated temporary SQLite file or PostgreSQL schema URL");
  }

  let databasePath: string;
  try {
    databasePath = fileURLToPath(parsed);
  } catch {
    throw new Error("Compensation foundation persistence tests only accept an absolute temporary SQLite file URL");
  }
  const resolvedPath = resolve(databasePath);
  const temporaryRoot = resolve(tmpdir()) + sep;
  const directory = dirname(resolvedPath);
  if (!isAbsolute(databasePath) || !directory.startsWith(temporaryRoot) ||
      !directory.slice(temporaryRoot.length).startsWith(temporaryDatabaseDirectoryPrefix) ||
      !resolvedPath.endsWith("/compensation-foundation.db")) {
    throw new Error(
      "Compensation foundation persistence tests rejected this database path. " +
      "Use the disposable SQLite database created by `npm run test:compensation-foundation`; development and shared databases are not allowed.",
    );
  }
  return value;
}
