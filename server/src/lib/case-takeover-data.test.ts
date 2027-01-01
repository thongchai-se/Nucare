import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { useFakePrisma } from "../test-support/fake-prisma";
import { listHospitalFollowUps, notifyOrphanedCases } from "./case-takeover";
import { getEmailProvider } from "./email";
import { HOSPITAL_OUTCOME_LABEL, HOSPITAL_PENDING_LABEL } from "./hospital-outcome";

describe("case takeover data", () => {
  it("CT-10 แจ้งทีมตามจำนวนเคสที่ยังค้าง ไม่รวมเคสที่จบแล้ว", async (t) => {
    t.mock.method(getEmailProvider(), "send", async () => ({ ok: true as const }));
    const alerts: any[] = [];
    let teamWhere: any;
    useFakePrisma(t, {
      caseReferral: { findMany: async () => [
        { status: "ACCEPTED", closedReason: null }, { status: "CLOSED", closedReason: HOSPITAL_PENDING_LABEL },
        { status: "CLOSED", closedReason: HOSPITAL_OUTCOME_LABEL.STOPPED },
      ], groupBy: async () => [] },
      user: { findMany: async (args) => { teamWhere = args.where; return [{ id: "mh", email: "mh@example.invalid" }]; } },
      alert: { createMany: async ({ data }) => { alerts.push(...data); return { count: data.length }; } },
    });
    await notifyOrphanedCases("owner");
    assert.deepEqual(teamWhere.id, { not: "owner" });
    assert.deepEqual([alerts[0].recipientUserId, alerts[0].sourceType, alerts[0].sourceId], ["mh", "CounselingTeam", "owner"]);
    assert.match(alerts[0].message, /^2 เคส/);
  });

  it("CT-11 ไม่มีเคสค้างจะไม่แจ้งใคร", async (t) => {
    useFakePrisma(t, {
      caseReferral: { findMany: async () => [{ status: "CLOSED", closedReason: HOSPITAL_OUTCOME_LABEL.STOPPED }], groupBy: async () => [] },
      user: {}, alert: {},
    });
    await assert.doesNotReject(notifyOrphanedCases("owner"));
  });

  it("CT-12 รายการตามผลโรงพยาบาลเฉพาะของผู้เรียกที่ยังต้องตาม", async (t) => {
    let where: any;
    const row = (id: string, closedReason: string) => ({
      id, studentId: id, closedReason, staffNote: "บันทึกสมมติ", hospitalReferredAt: new Date(0), followUpDueAt: null, updatedAt: new Date("2027-01-01T05:00:00Z"),
      advisor: { id: "actor", name: "ผู้เรียก" },
      student: { name: "นักศึกษา ตัวอย่าง", studentId: "1234567890", studyYear: 3, phone: "0800000000", guardianPhone: null, studentAssignments: [{ advisor: { id: "adv", name: "ที่ปรึกษา" } }] },
    });
    useFakePrisma(t, { caseReferral: { findMany: async (args) => { where = args.where; return [
      row("waiting", HOSPITAL_PENDING_LABEL), row("unreached", HOSPITAL_OUTCOME_LABEL.UNREACHABLE), row("arrived", HOSPITAL_OUTCOME_LABEL.ARRIVED),
      row("stopped", HOSPITAL_OUTCOME_LABEL.STOPPED), row("resumed", HOSPITAL_OUTCOME_LABEL.ARRIVED),
    ]; }, groupBy: async () => [{ studentId: "resumed", _max: { createdAt: new Date(1) } }, { studentId: "arrived", _max: { createdAt: new Date(0) } }] } });
    const result = await listHospitalFollowUps("actor");
    assert.equal(where.acceptedByUserId, "actor");
    assert.deepEqual(result.map((r) => [r.referralId, r.latest]), [
      ["waiting", null], ["unreached", HOSPITAL_OUTCOME_LABEL.UNREACHABLE], ["arrived", HOSPITAL_OUTCOME_LABEL.ARRIVED],
    ], "คนที่มีผู้รับดูแลเป็นเคสใหม่แล้วไม่เตือนซ้ำ");
    assert.deepEqual(result.map((r) => [r.arrived, r.dueAt?.toISOString() ?? null]), [[false, null], [false, null], [true, "2027-01-07T17:00:00.000Z"]]);
    assert.deepEqual(result[0].handoverTo, ["ที่ปรึกษา"], "ไม่ฝากข้อความถึงตัวเอง");
    assert.deepEqual([result[0].studentCode, result[0].year], ["123456789-0", "3"]);
  });
});
