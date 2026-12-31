import assert from "node:assert/strict";
import { test } from "node:test";
import { academicYearOf, academicYearSchema, defaultTermStarts, termStartsProblem, termStartsSchema } from "./academic-calendar";

const starts = { first: "2026-06-22", second: "2026-11-16", summer: "2027-04-19" };

test("AC-01 ปีการศึกษาเปลี่ยนตอนเที่ยงคืนของวันแรกของภาคต้นตามเวลาไทย", () => {
  assert.equal(academicYearOf(new Map(), new Date("2026-05-31T16:59:59Z")), 2568);
  assert.equal(academicYearOf(new Map(), new Date("2026-05-31T17:00:00Z")), 2569);
  assert.equal(academicYearOf(new Map([[2569, starts]]), new Date("2026-06-01T05:00:00Z")), 2568);
  assert.equal(academicYearOf(new Map(), new Date("2026-12-31T18:00:00Z")), 2569);
});

test("AC-02 ปฏิเสธภาคที่สลับลำดับหรือทับกับปีข้างเคียง", () => {
  const problem = (changed: Partial<typeof starts>, calendar = new Map()) => termStartsProblem(calendar, 2569, { ...starts, ...changed });
  assert.equal(problem({}), null);
  assert.equal(termStartsProblem(new Map(), 2569, defaultTermStarts(2569)), null);
  assert.match(problem({ first: "2025-06-22" })!, /พ\.ศ\. 2569/);
  assert.match(problem({ second: "2026-06-22" })!, /ภาคปลาย/);
  assert.match(problem({ summer: "2026-11-01" })!, /ภาคฤดูร้อน/);
  assert.match(problem({ first: "2026-03-01" })!, /2568/);
  assert.match(problem({ summer: "2027-06-01" })!, /2570/);
  assert.equal(problem({ summer: "2027-06-01" }, new Map([[2570, { first: "2027-06-28", second: "2027-11-15", summer: "2028-04-17" }]])), null);
});

test("AC-03 รับเฉพาะวันที่จริงและไม่รับค่าที่ไม่รู้จัก", () => {
  assert.equal(termStartsSchema.safeParse(starts).success, true);
  for (const input of [{ ...starts, first: "2026-02-30" }, { ...starts, first: "22/06/2026" }, { first: starts.first }, { ...starts, note: "x" }]) {
    assert.equal(termStartsSchema.safeParse(input).success, false, JSON.stringify(input));
  }
  assert.equal(academicYearSchema.safeParse("2026").success, false);
  assert.equal(academicYearSchema.parse("2569"), 2569);
});
