import assert from "node:assert/strict";
import { test } from "node:test";
import { logger } from "../lib/logger";
import { callHandler } from "../test-support/fake-http";
import { useFakePrisma } from "../test-support/fake-prisma";
import { getOverdueWork, getStudentDevelopmentCareOverview } from "./care-overview.controller";

const staff = { role: "STUDENT_DEVELOPMENT" as const };

test("ช่วงวันที่ผิดถูกปฏิเสธก่อนอ่านข้อมูล", async () => {
  assert.equal((await callHandler(getStudentDevelopmentCareOverview, { ...staff, query: { from: "2027-02-30", to: "x" } })).status, 400);
});

test("ฐานข้อมูลล่มตอบข้อความทั่วไป และไม่ให้เบราว์เซอร์เก็บข้อมูล", async (t) => {
  t.mock.method(logger, "error", () => undefined);
  const down = async () => { throw new Error("secret detail"); };
  const table = { findMany: down, count: down, groupBy: down };
  useFakePrisma(t, Object.fromEntries(["user", "caseReferral", "careRecord", "learningIssue", "alert", "surveyResponse", "mentalHealthAppointment", "consultationRequest", "$queryRaw"]
    .map((name) => [name, name === "$queryRaw" ? down : table])));
  for (const handler of [getStudentDevelopmentCareOverview, getOverdueWork]) {
    const result = await callHandler(handler, { ...staff, query: { period: "all" } });
    assert.deepEqual([result.status, result.headers["cache-control"]], [500, "private, no-store"]);
    assert.equal(JSON.stringify(result.body).includes("secret"), false);
  }
});
