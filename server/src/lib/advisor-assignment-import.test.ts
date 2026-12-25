import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Role } from "@prisma/client";
import {
  advisorAssignmentImportSchema,
  normalizeAssignmentStudentId,
  planAdvisorAssignments,
} from "./advisor-assignment-import";

const students = [
  { id: "s1", studentId: "690000001-1", name: "นักศึกษาหนึ่ง" },
  { id: "s2", studentId: "690000002-2", name: "นักศึกษาสอง" },
  { id: "s3", studentId: "690000003-3", name: "นักศึกษาสาม" },
];
const advisors = [
  { id: "a1", email: "a1@uni.test", name: "อาจารย์หนึ่ง", role: Role.ADVISOR, additionalRoles: [] },
  { id: "a2", email: "a2@uni.test", name: "อาจารย์สอง", role: Role.EXECUTIVE, additionalRoles: [Role.ADVISOR] },
  { id: "a3", email: "legacy@uni.test", name: "อาจารย์เดิม", role: Role.INSTRUCTOR, additionalRoles: [] },
  { id: "x1", email: "exec@uni.test", name: "ผู้บริหาร", role: Role.EXECUTIVE, additionalRoles: [] },
];

describe("normalizeAssignmentStudentId", () => {
  it("รับแบบมีขีดและ 10 หลัก", () => {
    assert.equal(normalizeAssignmentStudentId("6900000011"), "690000001-1");
    assert.equal(normalizeAssignmentStudentId(" 690000001-1 "), "690000001-1");
    assert.equal(normalizeAssignmentStudentId("69000-1"), null);
  });
});

describe("planAdvisorAssignments", () => {
  it("แยกคู่ใหม่ เปลี่ยนที่ปรึกษา และคู่เดิม", () => {
    const plan = planAdvisorAssignments(
      [
        { studentId: "6900000011", advisorEmail: "A1@uni.test" },
        { studentId: "690000002-2", advisorEmail: "a2@uni.test" },
        { studentId: "690000003-3", advisorEmail: "legacy@uni.test" },
      ],
      students,
      advisors,
      [
        { studentUserId: "s2", advisorUserId: "a1", advisorName: "อาจารย์หนึ่ง" },
        { studentUserId: "s3", advisorUserId: "a3", advisorName: "อาจารย์เดิม" },
      ]
    );
    assert.deepEqual(plan.errors, []);
    assert.deepEqual(plan.summary, { create: 1, change: 1, unchanged: 1 });
    assert.equal(plan.pairs[1].previousAdvisorName, "อาจารย์หนึ่ง");
    assert.equal(plan.advisors.length, 3);
  });

  it("แจ้งเมื่อไม่มีบัญชี ไม่มีบทบาทอาจารย์ หรือจับคู่ซ้ำคนละคน", () => {
    const plan = planAdvisorAssignments(
      [
        { studentId: "690000009-9", advisorEmail: "a1@uni.test", sourceRow: 2 },
        { studentId: "690000001-1", advisorEmail: "nobody@uni.test", sourceRow: 3 },
        { studentId: "690000002-2", advisorEmail: "exec@uni.test", sourceRow: 4 },
        { studentId: "690000003-3", advisorEmail: "a1@uni.test", sourceRow: 5 },
        { studentId: "690000003-3", advisorEmail: "a1@uni.test", sourceRow: 6 },
        { studentId: "690000003-3", advisorEmail: "a2@uni.test", sourceRow: 7 },
        { studentId: "abc", advisorEmail: "a1@uni.test", sourceRow: 8 },
      ],
      students,
      advisors,
      []
    );
    assert.deepEqual(
      plan.errors.map((error) => [error.sourceRow, error.field]),
      [
        [2, "studentId"],
        [3, "advisorEmail"],
        [4, "advisorEmail"],
        [7, "studentId"],
        [8, "studentId"],
      ]
    );
    assert.equal(plan.pairs.length, 1);
  });

  it("จับคู่ด้วยชื่ออาจารย์ได้ ไม่สนคำนำหน้าและช่องว่าง", () => {
    const named = [
      { ...advisors[0], name: "รศ. ดร. สมใจ ตัวอย่าง" },
      { ...advisors[1], name: "อ. มานะ สมมติ" },
      { ...advisors[2], id: "a4", email: "a4@uni.test", name: "ผศ. มานะ สมมติ" },
      { ...advisors[3], name: "ผู้บริหาร ทดสอบ" },
    ];
    const plan = planAdvisorAssignments(
      [
        { studentId: "690000001-1", advisorName: "รศ.ดร สมใจ  ตัวอย่าง", sourceRow: 2 },
        { studentId: "690000001-1", advisorEmail: "a1@uni.test", sourceRow: 3 },
        { studentId: "690000002-2", advisorName: "อ.มานะ สมมติ", sourceRow: 4 },
        { studentId: "690000003-3", advisorName: "ไม่มี ในระบบ", sourceRow: 5 },
        { studentId: "690000003-3", advisorName: "ผู้บริหาร ทดสอบ", sourceRow: 6 },
        { studentId: "690000003-3", advisorName: "", sourceRow: 7 },
      ],
      students,
      named,
      []
    );
    assert.deepEqual(plan.pairs.map((pair) => [pair.studentId, pair.advisorEmail]), [["690000001-1", "a1@uni.test"]]);
    assert.deepEqual(plan.errors.map((error) => error.sourceRow), [4, 5, 6, 7]);
    assert.match(plan.errors[0].message, /มากกว่า 1 บัญชี/);
    assert.match(plan.errors[1].message, /ไม่พบอาจารย์/);
    assert.match(plan.errors[3].message, /ไม่มีชื่อหรืออีเมลอาจารย์/);
  });

  it("schema ปฏิเสธฟิลด์ที่ไม่รู้จัก", () => {
    assert.equal(
      advisorAssignmentImportSchema.safeParse({ dryRun: true, rows: [{ studentId: "1", advisorEmail: "a", x: 1 }] })
        .success,
      false
    );
  });
});
