import assert from "node:assert/strict";
import { test } from "node:test";
import { Prisma } from "@prisma/client";
import { callHandler } from "../test-support/fake-http";
import { useFakePrisma } from "../test-support/fake-prisma";
import { deleteSurveyLink, getSurveyLinks, putSurveyLink } from "./survey-link.controller";

const staff = { role: "STUDENT_DEVELOPMENT" as const };
const survey = (id: string) => ({ id, title: `แบบ ${id}`, status: "PUBLISHED", instrumentCode: "CUSTOM", frequency: "ONE_SHOT", questions: [{ id: "q", type: "TEXT", options: null }], versions: [], _count: { questions: 1 } });
const body = { fromSurveyId: "a", toSurveyId: "b", condition: "ALWAYS", orUrgent: false };

test("เพิ่ม แก้ ลบเส้น บันทึกประวัติเป็นประโยค และส่งแผนผังล่าสุดกลับ", async (t) => {
  const audits: any[] = [];
  let links: any[] = [];
  useFakePrisma(t, {
    survey: { findMany: async () => [survey("a"), survey("b")] },
    surveyLink: {
      findMany: async () => links,
      create: async ({ data }) => { links = [{ id: "x", ...data }]; return { id: "x" }; },
      update: async ({ data }) => { links = [{ id: "x", ...data }]; return { id: "x" }; },
      delete: async () => { links = []; return { id: "x", fromSurvey: { title: "แบบ a" }, toSurvey: { title: "แบบ b" } }; },
    },
    auditLog: { create: async ({ data }) => { audits.push(data); return data; } },
  });
  const created = await callHandler(putSurveyLink, { ...staff, body });
  assert.deepEqual([created.status, created.body.links.length, created.body.surveys.length], [201, 1, 2]);
  assert.equal((await callHandler(putSurveyLink, { ...staff, body })).status, 409);
  assert.equal((await callHandler(putSurveyLink, { ...staff, body, params: { linkId: "x" } })).status, 200);
  assert.equal((await callHandler(getSurveyLinks, staff)).headers["cache-control"], "private, no-store");
  assert.deepEqual((await callHandler(deleteSurveyLink, { ...staff, params: { linkId: "x" } })).body.links, []);
  assert.deepEqual(audits.map(({ action }) => action), ["create", "update", "delete"].map((name) => `admin.survey.link.${name}`));
  assert.match(audits[0].description, /โยง แบบ a ไป แบบ b เมื่อทุกครั้งที่ทำเสร็จ/);
});

test("ข้อมูลผิด เส้นที่ลบไปแล้ว และฐานข้อมูลขัดข้อง", async (t) => {
  assert.equal((await callHandler(putSurveyLink, { ...staff, body: { ...body, extra: 1 } })).status, 400);
  const gone = new Prisma.PrismaClientKnownRequestError("gone", { code: "P2025", clientVersion: "test" });
  useFakePrisma(t, {
    surveyLink: { delete: async () => { throw gone; }, findMany: async () => { throw new Error("down"); } },
    survey: { findMany: async () => [] },
  });
  assert.equal((await callHandler(deleteSurveyLink, { ...staff, params: { linkId: "x" } })).status, 404);
  assert.match(String((await callHandler(getSurveyLinks, staff)).error), /down/);
  assert.match(String((await callHandler(putSurveyLink, { ...staff, body })).error), /down/);
});
