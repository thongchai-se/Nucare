import assert from "node:assert/strict";
import { test } from "node:test";
import type { PrismaClient } from "@prisma/client";
import { deliverEmailBlast, emailBlastAudienceWhere, emailBlastHtml, emailBlastInput, isEmailBlastStalled } from "./email-blast";

test("audiences only ever reach active accounts of the chosen group", () => {
  assert.deepEqual(emailBlastAudienceWhere("everyone"), { isActive: true });
  assert.deepEqual(emailBlastAudienceWhere("students"), { isActive: true, role: "STUDENT" });
  assert.deepEqual(emailBlastAudienceWhere("year-3"), { isActive: true, role: "STUDENT", studyYear: 3 });
  assert.deepEqual(emailBlastAudienceWhere("staff"), { isActive: true, role: { not: "STUDENT" } });
});

test("the form refuses unknown audiences, blank text, header injection and extra fields", () => {
  const valid = { audience: "students", subject: "ประกาศ", body: "ข้อความ" };
  assert.equal(emailBlastInput.safeParse(valid).success, true);
  for (const bad of [
    { ...valid, audience: "year-9" }, { ...valid, audience: "all" }, { ...valid, subject: " " }, { ...valid, body: "" },
    { ...valid, subject: "หัวข้อ\r\nBcc: someone@example.invalid" }, { ...valid, to: "someone@example.invalid" },
  ]) assert.equal(emailBlastInput.safeParse(bad).success, false);
});

test("text from the form cannot add markup to the email", () => {
  assert.equal(emailBlastHtml("บรรทัด 1\nบรรทัด 2\n\n<img src=x onerror='x'>"),
    "<p>บรรทัด 1<br>บรรทัด 2</p><p>&#60;img src=x onerror=&#39;x&#39;&#62;</p>");
});

test("each person gets a separate email and failures are counted without stopping the rest", async () => {
  const updates: Record<string, unknown>[] = [];
  const db = { emailBlast: { update: async ({ data }: { data: Record<string, unknown> }) => { updates.push(data); } } } as unknown as PrismaClient;
  const to: string[] = [];
  const recipients = Array.from({ length: 7 }, (_, index) => `person-${index}@example.invalid`);
  await deliverEmailBlast(db, { id: "blast", subject: "หัวข้อ", body: "ข้อความ" }, recipients, async (message) => {
    to.push(message.to);
    if (message.to.startsWith("person-1@")) throw new Error("fixture failure");
    return { ok: !message.to.startsWith("person-6@"), provider: "smtp" };
  });
  assert.deepEqual(to, recipients);
  assert.deepEqual(updates, [{ sentCount: 4, failedCount: 1 }, { sentCount: 5, failedCount: 2 }, { status: "COMPLETED" }]);
});

test("a run with no progress for five minutes is shown as stopped", () => {
  const now = new Date("2026-12-31T03:00:00Z");
  const at = (minutes: number) => new Date(+now - minutes * 60_000);
  assert.equal(isEmailBlastStalled({ status: "SENDING", updatedAt: at(4) }, now), false);
  assert.equal(isEmailBlastStalled({ status: "SENDING", updatedAt: at(6) }, now), true);
  assert.equal(isEmailBlastStalled({ status: "COMPLETED", updatedAt: at(60) }, now), false);
});
