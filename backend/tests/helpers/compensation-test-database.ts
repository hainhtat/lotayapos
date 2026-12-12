import { tmpdir } from "node:os";
import { dirname, isAbsolute, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const temporaryDatabaseDirectoryPrefix = "lotaya-compensation-foundation-";

/** Reject all targets except an explicitly supplied SQLite file in a runner-owned temp directory. */
export function assertCompensationFoundationTestDatabaseUrl(value: string | undefined): string {
  if (!value) {
    throw new Error(
      "Compensation foundation persistence tests require COMPENSATION_FOUNDATION_TEST_DATABASE_URL. " +
      "Run `npm run test:compensation-foundation` to provision a disposable SQLite database.",
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error("COMPENSATION_FOUNDATION_TEST_DATABASE_URL must be an absolute file: URL in a temporary test directory");
  }
  if (parsed.protocol !== "file:" || parsed.search || parsed.hash || parsed.hostname || !parsed.pathname.startsWith("/")) {
    throw new Error("Compensation foundation persistence tests only accept an isolated temporary SQLite file URL");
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
