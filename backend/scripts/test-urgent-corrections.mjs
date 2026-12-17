import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import Database from "better-sqlite3";

const dir = mkdtempSync(join(tmpdir(), "lotaya-urgent-verification-"));
const url = `file:${join(dir, "urgent-test.db")}`;
try {
  const db = new Database(join(dir, "urgent-test.db"));
  try {
    const root = join(process.cwd(), "prisma", "migrations");
    const migrations = readdirSync(root, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort();
    for (const migration of migrations) db.exec(readFileSync(join(root, migration, "migration.sql"), "utf8"));
    console.info(`Applied ${migrations.length} migrations to disposable SQLite database.`);
  } finally { db.close(); }
  const manifestTests = ["tests/urgent-manifest-samples.test.ts", "tests/manifest-aug14-sample.test.ts", "tests/manifest-import.test.ts",
    "tests/manifest-structured-parser.test.ts", "tests/myanmar-pdf-font.test.ts"];
  const result = spawnSync(process.execPath, ["node_modules/jest/bin/jest.js", "--runInBand",
    ...manifestTests], {
    cwd: process.cwd(), stdio: "inherit",
      env: { ...process.env, NODE_ENV: "test", NODE_OPTIONS: [process.env.NODE_OPTIONS, "--experimental-vm-modules"].filter(Boolean).join(" "), DATABASE_PROVIDER: "sqlite", DATABASE_URL: url, LOTAYA_URGENT_TEST_DATABASE_URL: url, LOTAYA_MANIFEST_HTTP_TEST: process.argv.includes("--http") ? "1" : "0" },
  });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} finally {
  rmSync(dir, { recursive: true, force: true });
  console.info("Removed disposable verification database.");
}
