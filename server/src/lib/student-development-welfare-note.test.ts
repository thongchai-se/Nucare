import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ReferralStatus } from "@prisma/client";
import { appendStaffNote, shouldRequireClosedReason, welfareStatusUpdateWhere } from "./student-development-welfare-note";

describe("SD welfare note rules", () => {
  it("SDN-01 ปิดเคสโดยไม่มีเหตุผลควรถามเพิ่ม", () => {
    assert.equal(shouldRequireClosedReason(ReferralStatus.CLOSED, undefined), true);
    assert.equal(shouldRequireClosedReason(ReferralStatus.CLOSED, "  "), true);
  });

  it("SDN-02 รับเคสไม่บังคับเหตุผลปิด", () => {
    assert.equal(shouldRequireClosedReason(ReferralStatus.ACCEPTED, undefined), false);
  });

  it("SDN-03 มีเหตุผลปิดแล้วไม่บังคับซ้ำ", () => {
    assert.equal(shouldRequireClosedReason(ReferralStatus.CLOSED, "ช่วยเหลือครบแล้ว"), false);
  });
});

it("SDN-04 บันทึกใหม่ต่อท้ายของเดิม ไม่ทับ", () => {
  assert.equal(appendStaffNote(null, "รับเคส"), "รับเคส");
  assert.equal(appendStaffNote(" ", "รับเคส"), "รับเคส");
  assert.equal(appendStaffNote("รับเคส", "สรุปตอนปิด"), "รับเคส\nสรุปตอนปิด");
});

it("ปิดเคสด้วยผู้รับปัจจุบันในเงื่อนไขเดียวกับการอัปเดต", () => {
  const current = { id: "case", target: "STUDENT_DEVELOPMENT", status: "ACCEPTED", acceptedByUserId: "new" };
  assert.notDeepEqual(welfareStatusUpdateWhere(current.id, ReferralStatus.ACCEPTED, "previous"), current);
  assert.deepEqual(welfareStatusUpdateWhere(current.id, ReferralStatus.ACCEPTED, "new"), current);
  assert.equal(welfareStatusUpdateWhere(current.id, ReferralStatus.PENDING, "new").acceptedByUserId, null);
});
