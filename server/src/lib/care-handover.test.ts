import assert from "node:assert/strict";
import { test } from "node:test";
import { useFakePrisma } from "../test-support/fake-prisma";
import { handoverNames, listCareHandovers } from "./care-handover";
import { HOSPITAL_OUTCOME_LABEL } from "./hospital-outcome";

const now = new Date("2027-01-02T05:00:00Z");
const ago = (days: number) => new Date(now.getTime() - days * 86_400_000);

test("CHO-01 ขึ้นเป็นงานจนกว่าจะมีคนคุยหลังจบการดูแล และไม่นับเคสโรงพยาบาลที่ยังติดตามอยู่", async (t) => {
  let where: any;
  const closed = (studentId: string) => ({ id: `r-${studentId}`, studentId, updatedAt: ago(5), advisorMessage: studentId === "waiting" ? "ดูการเข้าเรียน" : null });
  useFakePrisma(t, {
    caseReferral: {
      findMany: async (args) => {
        if (args.distinct) { where = args.where; return ["waiting", "talked", "before", "hospital"].map(closed); }
        if (args.where.AND) return [{ id: "r-hospital", studentId: "hospital", hospitalReferredAt: ago(5), closedReason: HOSPITAL_OUTCOME_LABEL.ARRIVED }];
        return [{ studentId: "hospital" }];
      },
      groupBy: async () => [],
    },
    careRecord: { groupBy: async () => [{ studentId: "talked", _max: { createdAt: ago(1) } }, { studentId: "before", _max: { createdAt: ago(9) } }] },
  });
  const rows = await listCareHandovers({ id: { in: ["waiting"] } }, now);
  assert.deepEqual(rows.map(({ studentId, message }) => [studentId, message]), [["waiting", "ดูการเข้าเรียน"], ["before", null]]);
  assert.deepEqual(where.acceptedByUserId, { not: null }, "คำขอที่ยกเลิกก่อนมีผู้รับไม่นับ");
  assert.deepEqual(where.student.studentReferrals.none.status.in, ["PENDING", "ACCEPTED"], "ทีมอื่นดูแลอยู่แล้วไม่ต้องรับช่วง");
});

test("CHO-02 ไม่มีเคสที่จบแล้วไม่ค้นต่อ", async (t) => {
  useFakePrisma(t, { caseReferral: { findMany: async () => [] } });
  assert.deepEqual(await listCareHandovers({}, now), []);
});

test("CHO-03 ฝากข้อความถึงผู้ส่งและที่ปรึกษา ไม่ซ้ำและไม่รวมตัวเอง", () => {
  const sender = { id: "a", name: "อาจารย์ ก" };
  assert.deepEqual(handoverNames("me", [sender, sender, { id: "b", name: "อาจารย์ ข" }]), ["อาจารย์ ก", "อาจารย์ ข"]);
  assert.deepEqual(handoverNames("a", [sender, null, undefined]), []);
});
