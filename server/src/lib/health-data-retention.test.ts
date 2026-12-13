import assert from "node:assert/strict";
import { test } from "node:test";
import type { PrismaClient } from "@prisma/client";
import { healthRetentionCutoff, inactiveHealthRetentionScope, purgeExpiredStudentHealthData, resolveHealthDataRetentionDays } from "./health-data-retention";

test("health retention is disabled when blank and strictly validates the configured day count", () => {
  assert.equal(resolveHealthDataRetentionDays(undefined), null);
  assert.equal(resolveHealthDataRetentionDays(" "), null);
  assert.equal(resolveHealthDataRetentionDays(" 90 "), 90);
  for (const input of ["0", "-30", "90 days", "1.5", "1e3", "36501"]) {
    assert.throws(() => resolveHealthDataRetentionDays(input), /HEALTH_DATA_RETENTION_DAYS/);
  }
});

test("cutoff is exact in UTC and selects only long-inactive students with closed and old health records", () => {
  const cutoff = healthRetentionCutoff(7, new Date("2026-12-13T00:30:42.132+07:00"));
  assert.equal(cutoff.toISOString(), "2026-12-05T17:30:42.132Z");
  const scope = inactiveHealthRetentionScope(cutoff);
  assert.equal(scope.isActive, false);
  assert.equal(scope.role, "STUDENT");
  assert.deepEqual(scope.updatedAt, { lt: cutoff });
  assert.deepEqual(scope.studentReferrals?.none?.OR, [{ updatedAt: { gte: cutoff } }, { status: { not: "CLOSED" } }]);
  assert.deepEqual(scope.studentEmergencyCases?.none?.OR, [{ updatedAt: { gte: cutoff } }, { status: { not: "RESOLVED" } }]);
  assert.ok(scope.surveyResponses?.none?.OR?.some((rule) => rule.wave));
  assert.deepEqual(scope.erasureRequests, { none: { status: "PENDING" } });
});

test("retention rechecks eligibility after locking and skips students whose state changed", async () => {
  let pages = 0;
  let locked = false;
  const cutoff = new Date("2026-12-01T00:00:00.000Z");
  const db = {
    user: { async findMany() { return pages++ ? [] : [{ id: "student" }]; } },
    async $transaction(run: (tx: unknown) => unknown) {
      return run({
        async $queryRaw() { locked = true; },
        user: { async findFirst({ where }: { where: { id: string; isActive: boolean } }) {
          assert.ok(locked);
          assert.equal(where.id, "student");
          assert.equal(where.isActive, false);
          return null;
        } },
      });
    },
  } as unknown as Pick<PrismaClient, "user" | "$transaction">;
  assert.equal(await purgeExpiredStudentHealthData(db, cutoff), 0);
  assert.equal(pages, 2);
});
