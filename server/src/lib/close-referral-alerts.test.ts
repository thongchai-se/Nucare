import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AlertStatus, AlertType } from "@prisma/client";
import { buildCloseReferralAlertWhere } from "./close-referral-alerts";

describe("closeReferralReceivedAlerts where", () => {
  it("CRA-01 ปิดเฉพาะแจ้งเตือนรอรับของ referral นั้นที่ยังเปิด", () => {
    assert.deepEqual(buildCloseReferralAlertWhere("ref-1"), {
      sourceType: "CaseReferral",
      sourceId: "ref-1",
      OR: [{ type: AlertType.REFERRAL_RECEIVED }, { type: AlertType.ADVISOR_FOLLOW_UP, isEscalation: true }],
      status: { in: [AlertStatus.OPEN, AlertStatus.ACKNOWLEDGED] },
    });
  });
});
