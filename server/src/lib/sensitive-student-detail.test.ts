import assert from "node:assert/strict";
import { test } from "node:test";
import { executiveStudentRosterQuery } from "./sensitive-student-detail";

test("ทะเบียนผู้บริหารแปลงเลขหน้าและชั้นปีจาก query string", () => {
  assert.deepEqual(executiveStudentRosterQuery.parse({}), { page: 1, risk: "all" });
  assert.deepEqual(executiveStudentRosterQuery.parse({ page: "102", year: "4", risk: "crisis", search: " ตัวอย่าง " }), {
    page: 102, year: 4, risk: "crisis", search: "ตัวอย่าง",
  });
});

test("ทะเบียนผู้บริหารปฏิเสธตัวกรองและเลขหน้าที่ไม่รองรับ", () => {
  const invalid = [
    { page: "0" }, { page: "100001" }, { page: "1.5" }, { page: ["1", "2"] },
    { year: "8" }, { risk: "unknown" }, { search: "x" }, { search: "x".repeat(121) }, { pageSize: "1000" },
  ];
  for (const query of invalid) assert.equal(executiveStudentRosterQuery.safeParse(query).success, false);
});
