import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { Pool } from "pg";
import { postgresPoolOptions } from "../../src/config/postgres-pool.js";
import { assertCompensationFoundationTestDatabaseUrl } from "./compensation-test-database.js";

export function compensationPostgresTestSchema(databaseUrl: string): string | undefined {
  const validatedUrl = new URL(assertCompensationFoundationTestDatabaseUrl(databaseUrl));
  if (!["postgres:", "postgresql:"].includes(validatedUrl.protocol)) return undefined;

  const schema = validatedUrl.searchParams.get("schema");
  if (!schema) {
    throw new Error("Compensation foundation PostgreSQL tests require the runner-generated schema");
  }
  return schema;
}

/** Build a test client with the same explicit schema used by Prisma Migrate. */
export async function createCompensationFoundationTestPrisma(databaseUrl: string): Promise<PrismaClient> {
  const validatedUrl = assertCompensationFoundationTestDatabaseUrl(databaseUrl);
  const schema = compensationPostgresTestSchema(validatedUrl);
  if (!schema) return (await import("../../src/config/database.js")).prisma;

  const pool = new Pool(postgresPoolOptions(validatedUrl));
  return new PrismaClient({
    adapter: new PrismaPg(pool, { schema, disposeExternalPool: true }),
  });
}

/** Fail before fixture writes if Prisma and Prisma Migrate do not share the isolated schema. */
export async function assertCompensationFoundationPostgresSchema(
  prisma: PrismaClient,
  databaseUrl: string,
): Promise<string> {
  const schema = compensationPostgresTestSchema(databaseUrl);
  if (!schema) throw new Error("Expected a PostgreSQL compensation foundation test URL");

  const [state] = await prisma.$queryRaw<Array<{
    currentSchema: string | null;
    searchPath: string;
    isolatedHubExists: boolean;
    publicHubExists: boolean;
  }>>`
    SELECT
      current_schema()::text AS "currentSchema",
      current_setting('search_path') AS "searchPath",
      to_regclass(format('%I.%I', ${schema}::text, 'Hub')) IS NOT NULL AS "isolatedHubExists",
      to_regclass('public."Hub"') IS NOT NULL AS "publicHubExists"
  `;

  if (state.currentSchema !== schema || state.searchPath.split(",")[0]?.trim().replaceAll('"', "") !== schema
    || !state.isolatedHubExists || state.publicHubExists) {
    throw new Error(
      `Compensation foundation Prisma schema mismatch: expected=${schema}, current=${state.currentSchema}, `
      + `search_path=${state.searchPath}, isolatedHubExists=${state.isolatedHubExists}, publicHubExists=${state.publicHubExists}`,
    );
  }
  return schema;
}
