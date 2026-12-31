import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  acceptingWaveWhere,
  buildWaveOpenAlertCopy,
  pickIncompleteWaveAssignees,
  shouldEmailOnWaveOpen,
} from "./survey-wave-open-notify";

describe("survey wave open notify", () => {
  it("SWON-01 ส่งเฉพาะ assignment ที่ยังไม่ completedAt", () => {
    const students = pickIncompleteWaveAssignees([
      { completedAt: null, student: { id: "a", name: "A" } },
      { completedAt: new Date("2026-11-01T00:00:00.000Z"), student: { id: "b", name: "B" } },
      { completedAt: null, student: { id: "c", name: "C" } },
    ]);
    assert.deepEqual(
      students.map((student) => student.id),
      ["a", "c"]
    );
  });

  it("SWON-02 ไม่ซ้ำ studentId และข้าม student ว่าง", () => {
    const students = pickIncompleteWaveAssignees([
      { completedAt: null, student: { id: "a" } },
      { completedAt: null, student: { id: "a" } },
      { completedAt: null, student: null },
    ]);
    assert.deepEqual(
      students.map((student) => student.id),
      ["a"]
    );
  });

  it("SWON-04 ข้ามคนที่เคยได้รับแจ้งของรอบนี้แล้ว", () => {
    const rows = ["a", "b"].map((id) => ({ completedAt: null, student: { id } }));
    assert.deepEqual(pickIncompleteWaveAssignees(rows, new Set(["a"])).map(({ id }) => id), ["b"]);
  });

  it("SWON-05 รอบที่ตั้งเปิดในอนาคตหรือหมดเขตแล้วไม่ถือว่าเปิดรับ", () => {
    const now = new Date("2026-12-20T00:00:00.000Z");
    assert.deepEqual(acceptingWaveWhere(now), {
      status: "OPEN", opensAt: { lte: now }, OR: [{ closesAt: null }, { closesAt: { gt: now } }],
    });
  });

  it("SWON-06 ส่งอีเมลเป็นค่าเริ่มต้นเมื่อมีผู้ให้บริการอีเมล และปิดได้ด้วย env", () => {
    const smtp = { NODE_ENV: "production", EMAIL_PROVIDER: "smtp" } as NodeJS.ProcessEnv;
    assert.equal(shouldEmailOnWaveOpen(smtp), true);
    assert.equal(shouldEmailOnWaveOpen({ ...smtp, EMAIL_NOTIFY_ON_WAVE_OPEN: "false" }), false);
    assert.equal(shouldEmailOnWaveOpen({ ...smtp, EMAIL_PROVIDER: "disabled" }), false);
    assert.equal(shouldEmailOnWaveOpen({ ...smtp, EMAIL_PROVIDER: "console" }), false);
  });

  it("SWON-03 ข้อความแจ้งระบุชื่อแบบประเมินและรอบ", () => {
    const copy = buildWaveOpenAlertCopy({
      surveyTitle: "GHQ-28",
      waveLabel: "เทอม 1/2569",
    });
    assert.match(copy.title, /แบบประเมิน/);
    assert.match(copy.message, /GHQ-28/);
    assert.match(copy.message, /เทอม 1\/2569/);
  });

  it("SWON-04 รอบรายบุคคลบอกเพียงว่าถึงเวลาทำแบบใด ไม่แสดงชื่อรอบภายใน", () => {
    const copy = buildWaveOpenAlertCopy({ surveyTitle: "แบบประเมินความเครียด (ST-5)", waveLabel: "รายบุคคล สัปดาห์ 28 ธ.ค.", isFollowUp: true });
    assert.match(copy.message, /ST-5/);
    assert.doesNotMatch(copy.message, /รายบุคคล/);
  });
});
