import assert from "node:assert/strict";
import { test } from "node:test";
import { Prisma } from "@prisma/client";
import { contentPageInput, isDuplicateSlug, publicPageQuery, publicPageSelect } from "./content-page";

const page = {
  kind: "COURSE", slug: "nursing-specialty-4m", title: "หลักสูตรตัวอย่าง", summary: "", body: "เนื้อหา",
  metaTitle: "", metaDescription: "", isPublished: false, sortOrder: 0,
};

test("ลิงก์ของหน้าใช้ได้เฉพาะตัวอังกฤษเล็ก ตัวเลข และขีดกลาง", () => {
  assert.equal(contentPageInput.parse({ ...page, slug: " Nursing-Specialty-4M " }).slug, "nursing-specialty-4m");
  for (const slug of ["หลักสูตร", "a b", "../admin", "-start", "end-", "a--b", "a", "x".repeat(81)]) {
    assert.equal(contentPageInput.safeParse({ ...page, slug }).success, false, slug);
  }
});

test("ไม่รับหน้าว่าง ช่องที่ไม่รู้จัก และชนิดที่ไม่มี", () => {
  assert.equal(contentPageInput.safeParse({ ...page, body: "  " }).success, false);
  assert.equal(contentPageInput.safeParse({ ...page, updatedByUserId: "x" }).success, false);
  assert.equal(publicPageQuery.safeParse({ kind: "DRAFT", slug: "about" }).success, false);
});

test("หน้าสาธารณะไม่ส่งชื่อผู้แก้และสถานะฉบับร่าง", () => {
  assert.equal("updatedByUserId" in publicPageSelect || "isPublished" in publicPageSelect, false);
});

test("แยกลิงก์ซ้ำออกจากข้อผิดพลาดอื่น", () => {
  const known = (code: string) => new Prisma.PrismaClientKnownRequestError("x", { code, clientVersion: "test" });
  assert.equal(isDuplicateSlug(known("P2002")), true);
  assert.equal(isDuplicateSlug(known("P2025")), false);
  assert.equal(isDuplicateSlug(new Error("P2002")), false);
});
