import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  escapeHtmlForEmail,
  isStudentDevelopmentPendingAssessment,
  summarizeOpenRounds,
  summarizeScreeningProgress,
} from "./student-development-pending";
import { normalizeLatestRiskLevel } from "./user-format";

describe("student-development pending screening", () => {
  it("SDP-01 มี assignment คลื่นเปิดที่ยังไม่ทำ ถือว่าค้าง", () => {
    assert.equal(
      isStudentDevelopmentPendingAssessment({
        surveyAssignments: [{ id: "a1" }],
        surveyResponses: [{ id: "r1" }],
        studentAssessments: [{ id: "s1" }],
      }),
      true
    );
  });

  it("SDP-02 ไม่มี assignment เปิด ไม่ถือว่าค้าง แม้ยังไม่มีผลประเมิน", () => {
    assert.equal(
      isStudentDevelopmentPendingAssessment({
        surveyAssignments: [],
        surveyResponses: [],
        studentAssessments: [],
      }),
      false
    );
  });

  it("SDP-03 มีผลแล้วและไม่มี assignment เปิด ไม่ถือว่าค้าง", () => {
    assert.equal(
      isStudentDevelopmentPendingAssessment({
        surveyAssignments: [],
        surveyResponses: [{ id: "r1" }],
        studentAssessments: [],
      }),
      false
    );
  });

  it("SDP-05 ไม่มีรอบเปิดต้องไม่ขึ้นว่าทำครบ", () => {
    assert.deepEqual(summarizeScreeningProgress({ activeStudents: 10, assigned: 0, pending: 0, hasOpenWave: false }), {
      totalTarget: 0, completed: 0, pending: 0, percentage: 0, notAssigned: 0,
    });
  });

  it("SDP-06 นับเฉพาะคนที่ได้รับแบบประเมิน และไม่ปัดเป็น 100 ขณะยังมีคนค้าง", () => {
    assert.deepEqual(summarizeScreeningProgress({ activeStudents: 10, assigned: 4, pending: 1, hasOpenWave: true }), {
      totalTarget: 4, completed: 3, pending: 1, percentage: 75, notAssigned: 6,
    });
    assert.equal(summarizeScreeningProgress({ activeStudents: 1000, assigned: 1000, pending: 1, hasOpenWave: true }).percentage, 99);
    assert.equal(summarizeScreeningProgress({ activeStudents: 4, assigned: 4, pending: 0, hasOpenWave: true }).percentage, 100);
  });

  it("SDP-08 เปิดหลายแบบพร้อมกัน ยอดของแต่ละแบบไม่ปนกัน", () => {
    const round = (id: string) => ({ id, label: `รอบ ${id}`, survey: { title: `แบบ ${id}` } });
    const rounds = summarizeOpenRounds(10, [round("a"), round("b"), round("c")], [
      { waveId: "b", _count: { _all: 9, completedAt: 0 } },
      { waveId: "a", _count: { _all: 9, completedAt: 6 } },
    ]);
    assert.deepEqual(rounds, [
      { id: "a", label: "รอบ a", surveyTitle: "แบบ a", totalTarget: 9, completed: 6, pending: 3, percentage: 66, notAssigned: 1 },
      { id: "b", label: "รอบ b", surveyTitle: "แบบ b", totalTarget: 9, completed: 0, pending: 9, percentage: 0, notAssigned: 1 },
      { id: "c", label: "รอบ c", surveyTitle: "แบบ c", totalTarget: 0, completed: 0, pending: 0, percentage: 0, notAssigned: 10 },
    ]);
  });

  it("SDP-07 คนที่ยังไม่เคยประเมินไม่ถือว่าปกติ", () => {
    assert.equal(normalizeLatestRiskLevel(undefined), "none");
    assert.equal(normalizeLatestRiskLevel("NORMAL"), "normal");
  });

  it("SDP-04 หนี HTML ในข้อความอีเมล", () => {
    assert.equal(escapeHtmlForEmail(`<b>hi</b> & "x"`), "&lt;b&gt;hi&lt;/b&gt; &amp; &quot;x&quot;");
  });
});
