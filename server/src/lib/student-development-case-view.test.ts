import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ReferralStatus, RiskLevel } from "@prisma/client";
import {
  auditWelfareDetailRead,
  canViewWelfareCaseDetail,
  compareWelfareCases,
  serializeWelfareCaseForActor,
  type WelfareCaseRow,
} from "./student-development-case-view";

const makeRow = (overrides: Partial<WelfareCaseRow> = {}): WelfareCaseRow => ({
  id: "ref-1",
  status: ReferralStatus.ACCEPTED,
  isUrgent: true,
  reason: "ขาดแคลนทุน",
  sourceType: null,
  createdAt: new Date("2026-03-01T00:00:00.000Z"),
  updatedAt: new Date("2026-03-02T00:00:00.000Z"),
  acceptedByUserId: "sd-1",
  staffNote: "โน้ตลับเจ้าหน้าที่",
  closedReason: "เหตุผลปิดลับ",
  careLevel: null,
  followUpDays: null,
  followUpDueAt: null,
  acceptedBy: { name: "เจ้าหน้าที่ 1" },
  advisor: { name: "อ.ที่ปรึกษา" },
  student: {
    id: "stu-1",
    studentId: "681100001-1",
    studyYear: 2,
    section: "A",
    email: "stu@example.test",
    phone: "0811111111",
    guardianPhone: "0899999999",
    name: "นักศึกษา ตัวอย่าง",
    studentAssessments: [
      {
        riskLevel: RiskLevel.HIGH,
        totalScore: 31,
        instrument: "PHQ-9",
        assessedAt: new Date("2026-02-20T00:00:00.000Z"),
      },
    ],
  },
  ...overrides,
});

describe("student development case view", () => {
  it("เคสที่รอรับมาก่อน เรื่องด่วนนำ แล้วเรียงจากรอนานสุด เคสอื่นเรียงตามอัปเดตล่าสุด", () => {
    const day = (value: number) => new Date(Date.UTC(2026, 11, value));
    const row = (id: string, status: ReferralStatus, isUrgent: boolean, created: number, updated = created) =>
      makeRow({ id, status, isUrgent, createdAt: day(created), updatedAt: day(updated) });
    const rows = [
      row("closed-urgent", ReferralStatus.CLOSED, true, 1, 20),
      row("accepted-old", ReferralStatus.ACCEPTED, false, 1, 2),
      row("pending-new", ReferralStatus.PENDING, false, 9),
      row("accepted-new", ReferralStatus.ACCEPTED, false, 1, 8),
      row("pending-old", ReferralStatus.PENDING, false, 3),
      row("pending-urgent", ReferralStatus.PENDING, true, 10),
    ];
    assert.deepEqual(rows.sort(compareWelfareCases).map(({ id }) => id),
      ["pending-urgent", "pending-old", "pending-new", "accepted-new", "accepted-old", "closed-urgent"]);
  });

  it("เคสที่ยังไม่รับบอกที่มาแบบกว้าง แต่ไม่เผยเหตุผล", () => {
    const origins = [["SurveyResponse", "SCREENING"], ["StudentAssessment", "SCREENING"], ["StaffIntake", "INTAKE"],
      ["ConsultationRequest", "CONSULTATION"], [null, "DIRECT"]] as const;
    for (const [sourceType, origin] of origins) {
      const view = serializeWelfareCaseForActor(
        makeRow({ sourceType, status: ReferralStatus.PENDING, acceptedByUserId: null }), "sd-2");
      assert.equal(view.origin, origin);
      assert.ok(!JSON.stringify(view).includes("ขาดแคลนทุน"));
    }
  });

  it("SDV-01 ผู้รับประสาน (owner) เห็นรายละเอียดเต็ม", () => {
    const view = serializeWelfareCaseForActor(makeRow(), "sd-1");
    assert.equal(view.detailRedacted, false);
    assert.equal(view.reason, "ขาดแคลนทุน");
    if (view.detailRedacted) return;
    assert.equal(view.staffNote, "โน้ตลับเจ้าหน้าที่");
    assert.equal(view.closedReason, "เหตุผลปิดลับ");
    assert.equal(view.student.guardianPhone, "0899999999");
    assert.equal(view.student.riskLevel, "high");
    assert.equal(view.student.latestAssessment?.totalScore, 31);
  });

  it("SDV-02 เจ้าหน้าที่คนอื่นเห็นเฉพาะข้อมูลขั้นต่ำ ไม่รั่ว note/เบอร์/ผลคัดกรอง", () => {
    const view = serializeWelfareCaseForActor(makeRow(), "sd-2");
    assert.equal(view.detailRedacted, true);
    const json = JSON.stringify(view);
    for (const secret of ["ขาดแคลนทุน", "โน้ตลับเจ้าหน้าที่", "เหตุผลปิดลับ", "0899999999", "0811111111", "stu@example.test", "PHQ-9"]) {
      assert.equal(json.includes(secret), false, `ต้องไม่รั่ว ${secret}`);
    }
    assert.equal(view.student.name, "นักศึกษา ตัวอย่าง");
    assert.equal(view.student.studentCode, "681100001-1");
    assert.equal(view.reason, "ส่งต่อถึงงานพัฒนานักศึกษา");
    assert.equal(view.createdAt.toISOString(), "2026-03-01T00:00:00.000Z");
    // ยังบอกเจ้าของเคสเพื่อให้ UI แสดงปุ่มรับช่วงได้
    assert.equal(view.acceptedByName, "เจ้าหน้าที่ 1");
  });

  it("SDV-03 เคสคิวที่ยังไม่มีเจ้าของ (PENDING) เห็นเฉพาะข้อมูลขั้นต่ำแม้เป็นเจ้าหน้าที่คนใดก็ตาม", () => {
    const view = serializeWelfareCaseForActor(
      makeRow({ status: ReferralStatus.PENDING, acceptedByUserId: null, acceptedBy: null, staffNote: null }),
      "sd-1"
    );
    assert.equal(view.detailRedacted, true);
    assert.equal(view.reason, "ส่งต่อถึงงานพัฒนานักศึกษา");
    assert.doesNotMatch(JSON.stringify(view), /ขาดแคลนทุน|0899999999/);
  });

  it("SDV-04 เคสที่ปิดแล้วของคนอื่นยังถูกปิดบังเหตุผลปิดและเบอร์ผู้ปกครอง", () => {
    const view = serializeWelfareCaseForActor(makeRow({ status: ReferralStatus.CLOSED }), "sd-9");
    assert.equal(view.detailRedacted, true);
    assert.equal(JSON.stringify(view).includes("เหตุผลปิดลับ"), false);
  });

  it("SDV-05 canViewWelfareCaseDetail: owner เท่านั้น, null/undefined ปฏิเสธ", () => {
    assert.equal(canViewWelfareCaseDetail("sd-1", "sd-1"), true);
    assert.equal(canViewWelfareCaseDetail("sd-1", "sd-2"), false);
    assert.equal(canViewWelfareCaseDetail(null, "sd-1"), false);
    assert.equal(canViewWelfareCaseDetail(undefined, "sd-1"), false);
  });
});

describe("student development detail-read audit", () => {
  const fakeDb = () => {
    const rows: Array<Record<string, unknown>> = [];
    return {
      rows,
      db: {
        auditLog: {
          create: async ({ data }: { data: Record<string, unknown> }) => {
            rows.push(data);
            return data;
          },
        },
      } as never,
    };
  };

  it("SDV-06 เขียน AuditLog เมื่อส่งรายละเอียดเต็มของเคสที่เป็นเจ้าของ", async () => {
    const { rows, db } = fakeDb();
    const cases = [
      serializeWelfareCaseForActor(makeRow({ id: "ref-own" }), "sd-1"),
      serializeWelfareCaseForActor(makeRow({ id: "ref-other", acceptedByUserId: "sd-2" }), "sd-1"),
    ];
    const written = await auditWelfareDetailRead({ actorUserId: "sd-1", cases, ipAddress: "10.0.0.2" }, db);

    assert.equal(written, true);
    assert.equal(rows.length, 1);
    assert.equal(rows[0]?.actorUserId, "sd-1");
    assert.equal(rows[0]?.action, "student-development.referral.detail-read");
    assert.equal(rows[0]?.entityId, "ref-own");
    assert.match(String(rows[0]?.description), /referralIds=ref-own/);
    assert.equal(String(rows[0]?.description).includes("ref-other"), false);
  });

  it("SDV-07 ไม่เขียน AuditLog เมื่อมีแต่ข้อมูลขั้นต่ำ", async () => {
    const { rows, db } = fakeDb();
    const cases = [serializeWelfareCaseForActor(makeRow(), "sd-2")];
    assert.equal(await auditWelfareDetailRead({ actorUserId: "sd-2", cases }, db), false);
    assert.equal(rows.length, 0);
  });
});
