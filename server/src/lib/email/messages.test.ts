import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  screeningFollowUp,
  buildStudentCounselingRequestEmail,
} from "./messages";

describe("email messages", () => {
  it("EM-01 แจ้งเพียงว่าต้องติดตามผล", () => {
    assert.deepEqual(screeningFollowUp, {
      title: "มีผลประเมินที่ต้องติดตาม",
      message: "กรุณาเข้าสู่ระบบ NUCare เพื่อติดตามผลประเมิน",
    });
  });

  it("EM-02 student counseling email หนี HTML ในหมายเหตุ", () => {
    const msg = buildStudentCounselingRequestEmail({
      studentName: "สมหญิง",
      studentIdLabel: null,
      note: '<script>alert("x")</script>',
    });
    assert.doesNotMatch(msg.html, /<script>/);
    assert.match(msg.html, /&lt;script&gt;/);
  });
});
