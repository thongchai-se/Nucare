import assert from "node:assert/strict";
import { it } from "node:test";
import { RiskLevel } from "@prisma/client";
import { useFakePrisma } from "../test-support/fake-prisma";
import { loadStudentScreeningProfiles } from "./executive-analytics";

it("โหลดโปรไฟล์คัดกรองด้วยผลล่าสุด คนที่ไม่มีผลนับว่ายังไม่คัดกรอง", async (t) => {
  let studentWhere: unknown;
  useFakePrisma(t, {
    user: {
      findMany: async (args) => {
        studentWhere = args.where;
        return [{ id: "a", studyYear: 1, section: null }, { id: "b", studyYear: 2, section: "1" }];
      },
    },
    studentAssessment: {
      findMany: async () => [
        { studentId: "a", riskLevel: RiskLevel.HIGH, assessedAt: new Date("2026-12-01") },
        { studentId: "a", riskLevel: RiskLevel.NORMAL, assessedAt: new Date("2026-11-01") },
      ],
    },
    surveyResponse: { findMany: async () => [] },
  });

  const { profiles } = await loadStudentScreeningProfiles(new Date("2026-12-15"));
  assert.deepEqual(studentWhere, { role: "STUDENT", isActive: true });
  assert.deepEqual(profiles.map((p) => [p.id, p.isScreened, p.riskLevel]), [["a", true, "HIGH"], ["b", false, null]]);
});
