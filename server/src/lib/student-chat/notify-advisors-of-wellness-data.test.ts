import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { useFakePrisma } from "../../test-support/fake-prisma";
import { listCrisisSignals } from "./notify-advisors-of-wellness";

const createdAt = new Date("2026-12-20T09:00:00Z");

describe("list crisis signals", () => {
  it("WTN-10 รายชื่อของผู้รับพร้อมเบอร์ สถานะเคส และผู้รับทราบรอบเดียวกัน", async (t) => {
    let mine: any;
    useFakePrisma(t, {
      alert: { findMany: async ({ where }) => {
        if (typeof where.recipientUserId === "string") {
          mine = where;
          return [{ id: "a1", createdAt, studentId: "s1" }, { id: "a2", createdAt, studentId: "s2" }, { id: "a3", createdAt, studentId: "gone" }, { id: "a4", createdAt, studentId: "done" }];
        }
        return [
          { studentId: "s1", createdAt, recipient: { name: "อาจารย์ ตัวอย่าง" } },
          { studentId: "s1", createdAt, recipient: { name: "อาจารย์ ตัวอย่าง" } },
          { studentId: "s1", createdAt: new Date("2026-12-01T00:00:00Z"), recipient: { name: "รอบเก่า" } },
        ];
      } },
      user: { findMany: async () => ["s1", "s2", "done"].map((id) => ({
        id, name: "นักศึกษา ตัวอย่าง", wellnessTrendSummaries: id === "done" ? [] : [{ occurrenceCount: 3, lastDetectedAt: createdAt }], studentId: "1234567890", studyYear: 2, phone: "0800000000", guardianPhone: "0800000001", email: `${id}@example.invalid`,
      })) },
      crisisContact: { findMany: async () => [{ studentId: "s2", outcome: "UNREACHABLE", createdAt, actor: { name: "อาจารย์ ตัวอย่าง" } }] },
      caseReferral: { findMany: async () => [{ studentId: "s1", acceptedBy: { name: "ผู้เชี่ยวชาญ ตัวอย่าง" } }] },
    });
    const list = await listCrisisSignals("mh");
    assert.deepEqual([mine.recipientUserId, mine.status], ["mh", { not: "CLOSED" }]);
    assert.deepEqual(list.map((row) => [row.occurrenceCount, row.contact?.unreachableCount ?? 0]), [[3, 0], [3, 1]]);
    assert.deepEqual(list.map((row) => [row.id, row.hasOpenCase, row.caseOwnerName, row.acknowledgedBy]), [
      ["a1", true, "ผู้เชี่ยวชาญ ตัวอย่าง", ["อาจารย์ ตัวอย่าง"]], ["a2", false, null, []],
    ]);
    assert.deepEqual([list[0].student.studentId, list[0].student.phone, list[0].student.guardianPhone], ["123456789-0", "0800000000", "0800000001"]);
  });

  it("WTN-11 ไม่มีเรื่องของผู้เรียกจะไม่อ่านข้อมูลนักศึกษา", async (t) => {
    useFakePrisma(t, { alert: { findMany: async () => [] }, user: {}, caseReferral: {} });
    assert.deepEqual(await listCrisisSignals("mh"), []);
  });
});
