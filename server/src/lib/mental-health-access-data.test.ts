import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ReferralStatus } from "@prisma/client";
import { fakeDb } from "../test-support/fake-prisma";
import { listMentalHealthAccessibleStudentIds, resolveMentalHealthStudentAccess } from "./mental-health-access";

describe("mental health access จากฐานข้อมูล", () => {
  it("ค้นเคสของนิสิตคนนั้นแล้วคืน clinical ให้เจ้าของเคส และ none เมื่อไม่มีเคส", async () => {
    let where: any;
    const db = (rows: object[]) => fakeDb<any>({ caseReferral: { findMany: async (args) => { where = args.where; return rows; } } });
    const owned = [{ id: "r", status: ReferralStatus.ACCEPTED, acceptedByUserId: "mh", declines: [] }];
    assert.equal(await resolveMentalHealthStudentAccess(db(owned), "mh", "u1"), "clinical");
    assert.equal(where.studentId, "u1");
    assert.equal(where.target, "COUNSELING_CENTER");
    assert.equal(await resolveMentalHealthStudentAccess(db([]), "mh", "u1"), "none");
  });

  it("รายชื่อนิสิตไม่ซ้ำ และคิวรอรับตัดเคสที่ตนปฏิเสธ", async () => {
    let where: any;
    const db = fakeDb<any>({
      caseReferral: {
        findMany: async (args) => { where = args.where; return [{ studentId: "a" }, { studentId: "a" }, { studentId: "b" }]; },
      },
    });
    assert.deepEqual(await listMentalHealthAccessibleStudentIds(db, "mh"), ["a", "b"]);
    assert.deepEqual(where.OR[1].declines, { none: { userId: "mh" } });
  });
});
