import assert from "node:assert/strict";
import { test } from "node:test";
import { Role, type Prisma } from "@prisma/client";
import type { Request, Response } from "express";
import {
  describeHealthConsent, HEALTH_DATA_CONSENT_REQUIRED, HEALTH_DATA_CONSENT_VERSION, healthConsentGate, healthConsentInput,
  HealthDataConsentRequiredError, requireHealthDataConsentForWrite,
} from "./health-data-consent";

const current = { version: HEALTH_DATA_CONSENT_VERSION, granted: true, createdAt: new Date("2026-12-13T00:00:00Z") };

test("only the latest grant for the current health consent version enables a student", async () => {
  for (const latest of [null, { ...current, version: "previous" }, { ...current, granted: false }]) {
    const result = await exerciseGate(latest);
    assert.equal(result.status, 403);
    assert.equal(result.payload?.code, HEALTH_DATA_CONSENT_REQUIRED);
    assert.deepEqual(result.lookups, [lookupForStudent]);
    assert.equal(result.allowed, false);
  }
  assert.equal((await exerciseGate(current)).allowed, true);
  assert.equal(describeHealthConsent(current).granted, true);
});

test("health consent gate denies staff before loading any student consent", async () => {
  const result = await exerciseGate(current, Role.ADMIN);
  assert.equal(result.status, 403);
  assert.equal(result.allowed, false);
  assert.deepEqual(result.lookups, []);
});

test("health consent payload requires an explicit boolean and rejects an account override", () => {
  const input = { version: HEALTH_DATA_CONSENT_VERSION, granted: false };
  assert.equal(healthConsentInput.safeParse(input).success, true);
  assert.equal(healthConsentInput.safeParse({ ...input, granted: "false" }).success, false);
  assert.equal(healthConsentInput.safeParse({ ...input, studentId: "someone-else" }).success, false);
});

const lookupForStudent = {
  where: { studentId: "student-fixture" },
  orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  select: { version: true, granted: true, createdAt: true },
};

async function exerciseGate(latest: typeof current | null, role: Role = Role.STUDENT) {
  let allowed = false;
  let status: number | undefined;
  let payload: { code?: string } | undefined;
  const lookups: unknown[] = [];
  const db = { healthDataConsent: {
    async findFirst(input: unknown) {
      lookups.push(input);
      return latest;
    },
  } } as unknown as Pick<Prisma.TransactionClient, "healthDataConsent">;
  const res = { status(value: number) { status = value; return this; }, json(value: typeof payload) { payload = value; } };
  const req = { user: { userId: "student-fixture", role } } as Request;
  await healthConsentGate(db)(req, res as unknown as Response, () => { allowed = true; });
  return { allowed, status, payload, lookups };
}

test("a request that passed middleware rechecks consent under the account lock before writing", async () => {
  assert.equal((await exerciseGate(current)).allowed, true);
  const steps: string[] = [];
  let consent = { ...current };
  const tx = {
    $queryRaw: async (_query: TemplateStringsArray, id: string) => {
      assert.equal(id, "student-fixture");
      steps.push("lock");
    },
    healthDataConsent: { findFirst: async (query: unknown) => {
      assert.deepEqual(query, lookupForStudent);
      steps.push("read-latest");
      return consent;
    } },
  } as unknown as Prisma.TransactionClient;
  const write = async () => {
    await requireHealthDataConsentForWrite(tx, "student-fixture");
    steps.push("write");
  };
  consent = { ...consent, granted: false };
  await assert.rejects(write, HealthDataConsentRequiredError);
  assert.deepEqual(steps, ["lock", "read-latest"]);
  consent = current;
  await write();
  assert.deepEqual(steps.slice(2), ["lock", "read-latest", "write"]);
});
