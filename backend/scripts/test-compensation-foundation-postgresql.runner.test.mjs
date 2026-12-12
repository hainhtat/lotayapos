import assert from "node:assert/strict";
import test from "node:test";
import { parseIsolatedPostgresUrl, runCompensationFoundationPostgres } from "./test-compensation-foundation-postgresql.mjs";

const testUrl = "postgresql://localhost/lotaya_test?sslmode=disable";
const fixedUuid = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
const expectedSchema = "lotaya_compensation_foundation_aaaaaaaabbbbccccddddeeeeeeeeeeee";

function createHarness({ dropError, testError, restoreError, endError, uuid = fixedUuid } = {}) {
  const calls = [];
  let connectionString;
  const admin = {
    async connect() { calls.push("connect"); },
    async query(sql) {
      calls.push(sql);
      if (sql.startsWith("DROP SCHEMA") && dropError) throw dropError;
    },
    async end() {
      calls.push("end");
      if (endError) throw endError;
    },
  };
  const run = (args, env) => {
    calls.push({ args, env });
    if (args[0] === "jest" && testError) throw testError;
    if (args[0] === "prisma" && args.includes("prisma/schema.prisma") && restoreError) throw restoreError;
  };
  const execute = (baseUrl = testUrl) => runCompensationFoundationPostgres({
    baseUrl,
    createClient: (value) => { connectionString = value; return admin; },
    run,
    uuid: () => uuid,
    environment: { SENTINEL: "preserved" },
    cwd: "/test/repo/backend",
  });
  return { calls, execute, getConnectionString: () => connectionString };
}

test("successful run drops only its generated schema, closes the connection, then restores SQLite", async () => {
  const harness = createHarness();
  await assert.doesNotReject(harness.execute());
  assert.deepEqual(harness.calls.filter((call) => typeof call === "string"), [
    "connect",
    `CREATE SCHEMA "${expectedSchema}"`,
    `DROP SCHEMA IF EXISTS "${expectedSchema}" CASCADE`,
    "end",
  ]);
  const commands = harness.calls.filter((call) => typeof call === "object").map((call) => call.args);
  assert.deepEqual(commands.map((args) => args[1]), [
    "generate", "migrate", "--runInBand", "generate",
  ]);
  assert.deepEqual(commands.at(-1), ["prisma", "generate", "--schema", "prisma/schema.prisma"]);
});

test("schema deletion failure still closes PostgreSQL and attempts SQLite regeneration", async () => {
  const harness = createHarness({ dropError: new Error("drop failed") });
  await assert.rejects(harness.execute(), (error) => {
    assert(error instanceof AggregateError);
    assert.match(error.message, /Failed to drop temporary PostgreSQL schema/);
    return true;
  });
  assert(harness.calls.includes("end"));
  assert.deepEqual(harness.calls.at(-1).args, ["prisma", "generate", "--schema", "prisma/schema.prisma"]);
});

test("SQLite regeneration still runs after PostgreSQL cleanup fails", async () => {
  const harness = createHarness({ dropError: new Error("drop failed") });
  await assert.rejects(harness.execute());
  assert(harness.calls.some((call) => typeof call === "object" && call.args[0] === "prisma" && call.args.includes("prisma/schema.prisma")));
});

test("original test failure remains available when schema cleanup also fails", async () => {
  const primary = new Error("Jest failed");
  const cleanup = new Error("schema deletion failed");
  const harness = createHarness({ testError: primary, dropError: cleanup });
  await assert.rejects(harness.execute(), (error) => {
    assert(error instanceof AggregateError);
    assert.equal(error.errors[0], primary);
    assert.equal(error.cause, primary);
    assert.match(error.message, /Jest failed/);
    assert.match(error.message, /schema deletion failed/);
    return true;
  });
  assert(harness.calls.includes("end"));
  assert.deepEqual(harness.calls.at(-1).args, ["prisma", "generate", "--schema", "prisma/schema.prisma"]);
});

test("cleanup failure is surfaced if the tests themselves succeed", async () => {
  const harness = createHarness({ dropError: new Error("drop failed") });
  await assert.rejects(harness.execute(), (error) => {
    assert(error instanceof AggregateError);
    assert.match(error.message, /cleanup failed/);
    return true;
  });
});

test("user-supplied schema values cannot become the cleanup target", async () => {
  const harness = createHarness();
  await harness.execute("postgresql://localhost/lotaya_test?schema=public&options=-c%20search_path%3Dpublic");
  assert.equal(new URL(harness.getConnectionString()).searchParams.has("schema"), false);
  assert.equal(harness.calls.includes('DROP SCHEMA IF EXISTS "public" CASCADE'), false);
  assert(harness.calls.includes(`DROP SCHEMA IF EXISTS "${expectedSchema}" CASCADE`));
  const jestEnvironment = harness.calls.find((call) => typeof call === "object" && call.args[0] === "jest").env;
  assert.equal(new URL(jestEnvironment.DATABASE_URL).searchParams.get("schema"), expectedSchema);
  assert.equal(jestEnvironment.COMPENSATION_FOUNDATION_TEST_DATABASE_URL, jestEnvironment.DATABASE_URL);
});

test("separate runner invocations use separate generated schemas", async () => {
  const firstUuid = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
  const secondUuid = "bbbbbbbb-cccc-dddd-eeee-ffffffffffff";
  const first = createHarness({ uuid: firstUuid });
  const second = createHarness({ uuid: secondUuid });

  await first.execute();
  await second.execute();

  const firstSchema = `lotaya_compensation_foundation_${firstUuid.replaceAll("-", "")}`;
  const secondSchema = `lotaya_compensation_foundation_${secondUuid.replaceAll("-", "")}`;
  assert.notEqual(firstSchema, secondSchema);
  assert(first.calls.includes(`CREATE SCHEMA "${firstSchema}"`));
  assert(first.calls.includes(`DROP SCHEMA IF EXISTS "${firstSchema}" CASCADE`));
  assert(second.calls.includes(`CREATE SCHEMA "${secondSchema}"`));
  assert(second.calls.includes(`DROP SCHEMA IF EXISTS "${secondSchema}" CASCADE`));
});

test("rejects non-local hosts and non-test database names", () => {
  assert.throws(() => parseIsolatedPostgresUrl("postgresql://db.example/lotaya_test"), /localhost/);
  assert.throws(() => parseIsolatedPostgresUrl("postgresql://localhost/lotaya_dev"), /localhost database name ending in _test/);
  assert.throws(() => parseIsolatedPostgresUrl("postgresql://localhost/lotaya_test;DROP_SCHEMA"), /localhost database name ending in _test/);
});
