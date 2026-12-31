import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { RiskLevel } from "@prisma/client";
import { fakeDb, useFakePrisma } from "../test-support/fake-prisma";
import { listExecutiveStudentRoster, loadSensitiveStudentCardById } from "./sensitive-student-detail";

const assessment = (riskLevel: RiskLevel) => [{ riskLevel, assessedAt: new Date("2026-12-01"), totalScore: 7, instrument: "เดิม" }];
const rosterRow = (id: string, riskLevel?: RiskLevel, crisis = false) => ({
  id, studentId: "6512345678", name: "นักศึกษา ตัวอย่าง", studyYear: 2,
  studentAssessments: riskLevel ? assessment(riskLevel) : [],
  wellnessTrendSummaries: crisis ? [{ id: "w" }] : [],
});

describe("listExecutiveStudentRoster", () => {
  const rows = [
    ...Array.from({ length: 11 }, (_, index) => rosterRow(`h${index}`, RiskLevel.HIGH)),
    rosterRow("n", RiskLevel.NORMAL, true),
    rosterRow("x"),
  ];
  const db = (seen: any[] = []) => fakeDb<any>({
    user: { findMany: async (args) => { seen.push(args.where); return rows; } },
    surveyResponse: { findMany: async () => [] },
  });

  it("นับทุกระดับจากชุดเดียวกัน และเลขหน้าเกินได้หน้าสุดท้าย", async () => {
    const seen: any[] = [];
    const result = await listExecutiveStudentRoster(db(seen), "exec", { risk: "high", page: 9, search: "a_%" });
    assert.deepEqual(result.counts, { all: 13, high: 11, medium: 0, normal: 1, none: 1, crisis: 1 });
    assert.deepEqual([result.total, result.page, result.students.length, result.students[0]?.id], [11, 2, 1, "h10"]);
    assert.equal(seen[0].role, "STUDENT");
    assert.equal(seen[0].OR[0].studentId.contains, "a\\_\\%");
  });

  it("กรองกลุ่มต้องติดต่อโดยเร็ว", async () => {
    const result = await listExecutiveStudentRoster(db(), "exec", { risk: "crisis", page: 1 });
    assert.deepEqual(result.students.map((s) => [s.id, s.needsContact]), [["n", true]]);
  });
});

describe("loadSensitiveStudentCardById", () => {
  it("ไม่พบนิสิตที่ใช้งานอยู่คืน not_found", async () => {
    const db = fakeDb<any>({ user: { findFirst: async () => null } });
    assert.equal(await loadSensitiveStudentCardById(db, "missing"), "not_found");
  });

  it("สร้างการ์ดจากผลเดิมและสัญญาณวิกฤต", async (t) => {
    useFakePrisma(t, { surveyResponse: { findMany: async () => [] } });
    const db = fakeDb<any>({
      user: {
        findFirst: async () => ({
          id: "u1", studentId: "6512345678", studyYear: 2, section: "  ", email: "u1@example.invalid", phone: null,
          guardianPhone: null, name: "นักศึกษา ตัวอย่าง", studentAssessments: assessment(RiskLevel.MEDIUM),
          _count: { studentCareRecords: 3, studentBehaviorRecords: 1 },
        }),
      },
      studentWellnessTrendSummary: {
        findMany: async () => [{
          studentId: "u1", signalCode: "SELF_HARM_CRISIS", occurrenceCount: 1,
          firstDetectedAt: new Date("2026-12-01"), lastDetectedAt: new Date("2026-12-02"), resolvedAt: null,
        }],
      },
    });
    const card = await loadSensitiveStudentCardById(db, "u1");
    assert.ok(typeof card === "object");
    assert.deepEqual(
      [card.studentId, card.section, card.riskLevel, card.latestScore, card.careRecordCount],
      ["651234567-8", null, "medium", 7, 3],
    );
    assert.equal(card.hasCrisisWellnessSignal, true);
    assert.equal(card.needsContact, true);
  });
});
