import assert from "node:assert/strict";
import { test } from "node:test";
import { Prisma } from "@prisma/client";
import { callHandler } from "../test-support/fake-http";
import { useFakePrisma } from "../test-support/fake-prisma";
import {
  createContentPage, deleteContentPage, getPublicContentPage, listContentPages, listPublicContentPages, updateContentPage,
} from "./content-page.controller";

const body = {
  kind: "PAGE", slug: "about", title: "เกี่ยวกับเรา", summary: "", body: "เนื้อหา", metaTitle: "", metaDescription: "", isPublished: true, sortOrder: 0,
};
const updatedAt = "2027-01-01T00:00:00.000Z";
const duplicate = () => { throw new Prisma.PrismaClientKnownRequestError("dup", { code: "P2002", clientVersion: "test" }); };
const auditTable = (audits: any[]) => ({ create: async ({ data }: any) => { audits.push(data); return data; } });

test("เฉพาะแอดมินจัดการหน้าเว็บไซต์ได้", async () => {
  for (const handler of [listContentPages, createContentPage, updateContentPage, deleteContentPage]) {
    assert.equal((await callHandler(handler, { role: "STUDENT_DEVELOPMENT", body })).status, 403);
  }
});

test("สร้างหน้าแล้วเก็บประวัติ ลิงก์ซ้ำและข้อมูลผิดไม่ถูกบันทึก", async (t) => {
  const audits: any[] = [];
  const contentPage = { count: async () => 0, findMany: async () => [{ id: "p" }], create: async ({ data }: any) => ({ id: "p", ...data }) };
  useFakePrisma(t, { contentPage, auditLog: auditTable(audits) });
  const created = await callHandler(createContentPage, { role: "ADMIN", body });
  assert.equal(created.status, 201);
  assert.equal(created.body.page.updatedByUserId, "actor");
  assert.equal(audits[0].action, "admin.content-page.create");
  assert.deepEqual((await callHandler(listContentPages, { role: "ADMIN" })).body, { pages: [{ id: "p" }] });
  assert.equal((await callHandler(createContentPage, { role: "ADMIN", body: { ...body, slug: "ไทย" } })).status, 400);

  useFakePrisma(t, { contentPage: { ...contentPage, create: duplicate } });
  assert.equal((await callHandler(createContentPage, { role: "ADMIN", body })).status, 409);
  useFakePrisma(t, { contentPage: { ...contentPage, count: async () => 200 } });
  assert.equal((await callHandler(createContentPage, { role: "ADMIN", body })).status, 409);
  assert.equal(audits.length, 1);
});

test("แก้หน้าที่คนอื่นแก้ไปก่อนไม่ได้", async (t) => {
  const audits: any[] = [];
  let live = 1;
  useFakePrisma(t, {
    contentPage: {
      updateMany: async ({ where }) => { assert.deepEqual(where, { id: "p", updatedAt: new Date(updatedAt) }); return { count: live }; },
      findUniqueOrThrow: async () => ({ id: "p" }),
    },
    auditLog: auditTable(audits),
  });
  const input = { role: "ADMIN" as const, params: { pageId: "p" }, body: { ...body, updatedAt } };
  assert.deepEqual((await callHandler(updateContentPage, input)).body, { page: { id: "p" } });
  live = 0;
  assert.equal((await callHandler(updateContentPage, input)).status, 409);
  assert.equal((await callHandler(updateContentPage, { ...input, body })).status, 400);
  assert.equal(audits.length, 1);
});

test("ลบหน้า และบอกเมื่อหน้าถูกลบไปแล้ว", async (t) => {
  const audits: any[] = [];
  let count = 1;
  useFakePrisma(t, { contentPage: { deleteMany: async () => ({ count: count-- }) }, auditLog: auditTable(audits) });
  const input = { role: "ADMIN" as const, params: { pageId: "p" } };
  assert.equal((await callHandler(deleteContentPage, input)).status, 200);
  assert.equal((await callHandler(deleteContentPage, input)).status, 404);
  assert.equal((await callHandler(deleteContentPage, { role: "ADMIN" })).status, 400);
  assert.deepEqual(audits.map(({ action }) => action), ["admin.content-page.delete"]);
});

test("ผู้เข้าชมเห็นเฉพาะหน้าที่เผยแพร่", async (t) => {
  useFakePrisma(t, {
    contentPage: {
      findMany: async ({ where }) => { assert.deepEqual(where, { isPublished: true }); return []; },
      findFirst: async ({ where }) => { assert.equal(where.isPublished, true); return where.slug === "about" ? { slug: "about" } : null; },
    },
  });
  assert.deepEqual((await callHandler(listPublicContentPages, { role: "STUDENT" })).body, { pages: [] });
  assert.equal((await callHandler(getPublicContentPage, { role: "STUDENT", params: { kind: "PAGE", slug: "about" } })).status, 200);
  assert.equal((await callHandler(getPublicContentPage, { role: "STUDENT", params: { kind: "PAGE", slug: "draft" } })).status, 404);
  assert.equal((await callHandler(getPublicContentPage, { role: "STUDENT", params: { kind: "PAGE", slug: "../x" } })).status, 404);
  useFakePrisma(t, { contentPage: { findMany: async () => { throw new Error("down"); } } });
  assert.match(String((await callHandler(listPublicContentPages, { role: "STUDENT" })).error), /down/);
});
