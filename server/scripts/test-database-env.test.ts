import assert from "node:assert/strict";
import { test } from "node:test";
import { validateTestDatabaseEnvironment } from "./test-database-env";

const fixtureUrl = "postgresql://fixture:fixture@127.0.0.1:5433/nucare_test?schema=public";

test("uses the validated fixture database for both Prisma connection URLs", () => {
  const env = { DATABASE_URL: fixtureUrl, DIRECT_URL: "postgres://localhost:5433/nucare_test" };
  validateTestDatabaseEnvironment(env);
  assert.equal(env.DIRECT_URL, fixtureUrl);
});

test("rejects destinations and query options outside the local fixture", () => {
  for (const bad of [
    "postgresql://db.example.test:5433/nucare_test",
    "postgresql://localhost:5432/nucare_test",
    "postgresql://localhost:5433/nucare",
    `${fixtureUrl}&schema=private`,
    `${fixtureUrl}&host=db.example.test`,
  ]) {
    assert.throws(() => validateTestDatabaseEnvironment({ DATABASE_URL: bad }), /DATABASE_URL/);
    assert.throws(() => validateTestDatabaseEnvironment({ DATABASE_URL: fixtureUrl, DIRECT_URL: bad }), /DIRECT_URL/);
  }
});
