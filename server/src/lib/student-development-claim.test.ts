import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ReferralStatus } from "@prisma/client";
import { decideWelfareClaim, heldByOtherWhere, holdersByStudent } from "./student-development-claim";

describe("student development welfare claim", () => {
  it("SDC-01 รับช่วงได้เมื่อ ACCEPTED ของคนอื่น", () => {
    assert.deepEqual(decideWelfareClaim(ReferralStatus.ACCEPTED, "sd-1", "sd-2"), {
      ok: true,
      alreadyOwner: false,
    });
  });

  it("SDC-02 ถ้าเป็นเจ้าของอยู่แล้วถือว่าสำเร็จแบบ alreadyOwner", () => {
    assert.deepEqual(decideWelfareClaim(ReferralStatus.ACCEPTED, "sd-1", "sd-1"), {
      ok: true,
      alreadyOwner: true,
    });
  });

  it("SDC-03 ปฏิเสธเมื่อยังไม่ใช่ ACCEPTED", () => {
    const pending = decideWelfareClaim(ReferralStatus.PENDING, null, "sd-1");
    assert.equal(pending.ok, false);
    const closed = decideWelfareClaim(ReferralStatus.CLOSED, "sd-1", "sd-2");
    assert.equal(closed.ok, false);
  });
});

describe("ผู้ดูแลหนึ่งคนต่อนักศึกษาหนึ่งคน", () => {
  const row = (status: ReferralStatus, acceptedByUserId: string | null, studentId = "s1") => ({
    status, acceptedByUserId, student: { id: studentId },
    acceptedBy: acceptedByUserId ? { name: `ชื่อ ${acceptedByUserId}` } : null,
  });

  it("SDC-04 นับเฉพาะเคสที่คนอื่นหรือไม่ระบุเจ้าของกำลังดูแล", () => {
    assert.deepEqual(heldByOtherWhere("s1", "sd-1").OR, [{ acceptedByUserId: null }, { acceptedByUserId: { not: "sd-1" } }]);
    assert.equal(heldByOtherWhere("s1", "sd-1").status, ReferralStatus.ACCEPTED);
  });

  it("SDC-05 บอกว่าใครดูแลอยู่ ข้ามเรื่องที่ยังรอรับและปิดแล้ว", () => {
    const holders = holdersByStudent([
      row(ReferralStatus.PENDING, null),
      row(ReferralStatus.CLOSED, "sd-2", "s2"),
      row(ReferralStatus.ACCEPTED, "sd-1", "s3"),
      row(ReferralStatus.ACCEPTED, "sd-2", "s1"),
    ], "sd-1");
    assert.deepEqual(holders.get("s1"), { name: "ชื่อ sd-2", mine: false });
    assert.equal(holders.get("s2"), undefined);
    assert.equal(holders.get("s3")?.mine, true);
  });

  it("SDC-06 ถ้าข้อมูลเดิมมีสองผู้ดูแล ให้ถือว่าคนอื่นดูแลอยู่ตรงกับที่เซิร์ฟเวอร์กัน", () => {
    const rows = [row(ReferralStatus.ACCEPTED, "sd-1"), row(ReferralStatus.ACCEPTED, "sd-2")];
    assert.equal(holdersByStudent(rows, "sd-1").get("s1")?.mine, false);
    assert.equal(holdersByStudent([...rows].reverse(), "sd-1").get("s1")?.mine, false);
  });
});
