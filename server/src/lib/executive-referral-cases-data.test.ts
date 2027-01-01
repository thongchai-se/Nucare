import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ReferralStatus, ReferralTarget } from "@prisma/client";
import { fakeDb } from "../test-support/fake-prisma";
import { listExecutiveReferralCases } from "./executive-referral-cases";

const row = (id: string, name: string, status: ReferralStatus = ReferralStatus.PENDING) => ({
  id, target: ReferralTarget.COUNSELING_CENTER, status, isUrgent: false, reason: "เครียด", staffNote: "ลับ", closedReason: null,
  createdAt: new Date("2026-03-01T00:00:00Z"), updatedAt: new Date("2026-03-02T00:00:00Z"),
  student: { id: `u-${id}`, name, studentId: "6512345678", studyYear: 2 },
  advisor: null, acceptedBy: null, specializedCareRecords: [], _count: { specializedCareRecords: 0 },
});

const setup = (rows: ReturnType<typeof row>[], seen: any[] = [], hospital: any[] = []) => fakeDb<any>({
  caseReferral: {
    // คำค้นหาผู้รับเคสใช้ where.id ส่วนรายการเคสใช้ตัวกรอง
    findMany: async (args) => {
      if (args.where.id) return [];
      if (args.where.AND?.[1]?.hospitalReferredAt) return hospital;
      seen.push(args);
      return rows;
    },
    groupBy: async ({ by, where }) => {
      if (by[0] === "studentId") return [];
      if (where.AND[1].id.in) return hospital.map(() => ({ status: ReferralStatus.CLOSED, target: ReferralTarget.COUNSELING_CENTER, isUrgent: false, _count: { _all: 1 } }));
      return [{ status: ReferralStatus.PENDING, target: ReferralTarget.COUNSELING_CENTER, isUrgent: true, _count: { _all: 12 } }];
    },
  },
  auditLog: { findMany: async () => [{ entityId: "r2", createdAt: new Date("2026-03-03T00:00:00Z"), actor: { name: "ผู้รับ ตัวอย่าง" } }] },
});

describe("listExecutiveReferralCases", () => {
  it("แบ่งหน้าและใช้ยอดรวมจากฐาน โดยจัดชั้นปีสูงสุดรวมปีที่เกิน", async () => {
    const seen: any[] = [];
    const result = await listExecutiveReferralCases(setup([row("r1", "นักศึกษา ตัวอย่าง")], seen), { studyYear: 7, page: 2 });
    assert.deepEqual(seen[0].where.student, { studyYear: { gte: 7 } });
    assert.deepEqual([seen[0].skip, seen[0].take], [10, 10]);
    assert.deepEqual([result.stats.total, result.stats.urgentOpen], [12, 12]);
    assert.equal(result.items[0]?.advisorName, "นักศึกษาขอปรึกษาโดยตรง");
    assert.equal(result.items[0]?.staffNote, null);
  });

  it("เคสโรงพยาบาลที่ยังติดตามอยู่แสดงและนับเป็นกำลังดูแล", async () => {
    const hospital = { id: "r1", studentId: "u-r1", closedReason: "ส่งต่อโรงพยาบาล", hospitalReferredAt: new Date("2026-03-02T00:00:00Z") };
    const db = setup([row("r1", "นักศึกษา หนึ่ง", ReferralStatus.CLOSED)], [], [hospital]);
    const result = await listExecutiveReferralCases(db, { studyYear: "ALL", page: 1 });
    assert.equal(result.items[0]?.status, ReferralStatus.ACCEPTED);
    assert.deepEqual([result.stats.total, result.stats.accepted, result.stats.closed], [13, 1, 0]);
  });

  it("ค้นจากชื่อผู้รับเคสใน audit log และนับเฉพาะรายการที่ตรง", async () => {
    const db = setup([row("r1", "นักศึกษา หนึ่ง"), row("r2", "นักศึกษา สอง", ReferralStatus.ACCEPTED)]);
    const result = await listExecutiveReferralCases(db, { studyYear: "ALL", search: "ผู้รับ" });
    assert.deepEqual(result.items.map((item) => [item.id, item.currentOwnerName]), [["r2", "ผู้รับ ตัวอย่าง"]]);
    assert.deepEqual([result.stats.total, result.stats.accepted], [1, 1]);
    const none = await listExecutiveReferralCases(db, { studyYear: "ALL", search: "ไม่มีชื่อนี้" });
    assert.equal(none.stats.total, 0);
  });
});
