import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { Client } from "pg";

const schemaPrefix = "lotaya_compensation_foundation_";
const localhostHosts = new Set(["127.0.0.1", "localhost", "[::1]"]);

export function parseIsolatedPostgresUrl(value) {
  if (!value) throw new Error("Set TEST_POSTGRES_URL to an isolated localhost PostgreSQL database ending in _test");
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error("TEST_POSTGRES_URL must be a valid PostgreSQL URL");
  }
  if (!["postgres:", "postgresql:"].includes(parsed.protocol)
    || !localhostHosts.has(parsed.hostname)
    || !/^\/[a-zA-Z0-9_]+_test$/.test(parsed.pathname)) {
    throw new Error("PostgreSQL compensation tests require a localhost database name ending in _test");
  }
  return parsed;
}

function schemaNameFromUuid(uuid) {
  const normalized = uuid.replaceAll("-", "");
  if (!/^[a-f0-9]{32}$/i.test(normalized)) {
    throw new Error("Temporary PostgreSQL schema identity must be a UUID");
  }
  return `${schemaPrefix}${normalized.toLowerCase()}`;
}

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}

function runCommand(args, env, cwd) {
  const result = spawnSync("npx", args, { cwd, env, stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`Command failed: npx ${args.join(" ")}`);
}

/**
 * Runs the compensation persistence suite inside a unique schema and attempts
 * every independent cleanup operation, even when another cleanup step fails.
 * Dependencies are injectable so the lifecycle can be tested without a DB.
 */
export async function runCompensationFoundationPostgres({
  baseUrl = process.env.TEST_POSTGRES_URL,
  createClient = (connectionString) => new Client({ connectionString, ssl: false }),
  run = runCommand,
  uuid = randomUUID,
  environment = process.env,
  cwd = process.cwd(),
} = {}) {
  const databaseUrl = parseIsolatedPostgresUrl(baseUrl);
  const schema = schemaNameFromUuid(uuid());
  databaseUrl.searchParams.delete("schema");
  databaseUrl.searchParams.delete("options");

  const admin = createClient(databaseUrl.toString());
  let connected = false;
  let schemaCreated = false;
  let primaryFailure;
  const cleanupFailures = [];

  try {
    await admin.connect();
    connected = true;
    await admin.query(`CREATE SCHEMA "${schema}"`);
    schemaCreated = true;

    databaseUrl.searchParams.set("schema", schema);
    databaseUrl.searchParams.set("options", `-c search_path=${schema}`);
    const isolatedUrl = databaseUrl.toString();
    const env = {
      ...environment,
      NODE_ENV: "test",
      DATABASE_PROVIDER: "postgresql",
      DATABASE_URL: isolatedUrl,
      DIRECT_DATABASE_URL: isolatedUrl,
      COMPENSATION_FOUNDATION_TEST_DATABASE_URL: isolatedUrl,
    };
    run(["prisma", "generate", "--schema", "prisma/schema.postgresql.prisma"], env, cwd);
    run(["prisma", "migrate", "deploy", "--schema", "prisma/schema.postgresql.prisma"], env, cwd);
    run(["jest", "--runInBand", "tests/compensation-test-database.test.ts", "tests/compensation-foundation.persistence.test.ts"], env, cwd);
  } catch (error) {
    primaryFailure = error;
  } finally {
    if (schemaCreated) {
      try {
        await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      } catch (error) {
        cleanupFailures.push(new Error(`Failed to drop temporary PostgreSQL schema ${schema}: ${errorMessage(error)}`, { cause: error }));
      }
    }

    if (connected) {
      try {
        await admin.end();
      } catch (error) {
        cleanupFailures.push(new Error(`Failed to close PostgreSQL test connection: ${errorMessage(error)}`, { cause: error }));
      }
    }

    try {
      run(["prisma", "generate", "--schema", "prisma/schema.prisma"], {
        ...environment,
        NODE_ENV: "test",
        DATABASE_PROVIDER: "sqlite",
        DATABASE_URL: "file:./dev.db",
        DIRECT_DATABASE_URL: "",
      }, cwd);
    } catch (error) {
      cleanupFailures.push(new Error(`Failed to regenerate the SQLite Prisma client: ${errorMessage(error)}`, { cause: error }));
    }
  }

  if (primaryFailure && cleanupFailures.length) {
    throw new AggregateError(
      [primaryFailure, ...cleanupFailures],
      `PostgreSQL compensation tests failed: ${errorMessage(primaryFailure)}; cleanup also failed: ${cleanupFailures.map(errorMessage).join("; ")}`,
      { cause: primaryFailure },
    );
  }
  if (primaryFailure) throw primaryFailure;
  if (cleanupFailures.length) {
    throw new AggregateError(cleanupFailures, `PostgreSQL compensation test cleanup failed: ${cleanupFailures.map(errorMessage).join("; ")}`, {
      cause: cleanupFailures[0],
    });
  }
  return { schema };
}

const invokedPath = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href : null;
if (invokedPath === import.meta.url) {
  const { schema } = await runCompensationFoundationPostgres();
  console.info(`Removed isolated PostgreSQL schema ${schema}.`);
}
