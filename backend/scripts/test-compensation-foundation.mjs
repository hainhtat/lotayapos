import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { spawnSync } from "node:child_process";

const temporaryDirectory = mkdtempSync(join(tmpdir(), "lotaya-compensation-foundation-"));
const databasePath = join(temporaryDirectory, "compensation-foundation.db");
const databaseUrl = `file:${databasePath}`;
const testEnvironment = {
  ...process.env,
  NODE_ENV: "test",
  DATABASE_PROVIDER: "sqlite",
  DATABASE_URL: databaseUrl,
  COMPENSATION_FOUNDATION_TEST_DATABASE_URL: databaseUrl,
};

function run(command, args) {
  const result = spawnSync(command, args, { cwd: process.cwd(), env: testEnvironment, stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exitCode = result.status ?? 1;
  return result.status === 0;
}

try {
  const database = new Database(databasePath);
  try {
    const migrationsDirectory = join(process.cwd(), "prisma", "migrations");
    const migrations = readdirSync(migrationsDirectory, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
    for (const migration of migrations) {
      database.exec(readFileSync(join(migrationsDirectory, migration, "migration.sql"), "utf8"));
    }
    console.info(`Applied ${migrations.length} SQLite migrations to the disposable compensation test database.`);
  } finally {
    database.close();
  }
  run("npx", ["jest", "--runInBand", "tests/compensation-test-database.test.ts", "tests/compensation-foundation.persistence.test.ts"]);
} finally {
  // This directory was created uniquely by this runner, and Jest has exited.
  rmSync(temporaryDirectory, { recursive: true, force: true });
}

console.info("Removed the disposable compensation test database and its temporary directory.");

process.exit(process.exitCode ?? 0);
