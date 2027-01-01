import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AlertType, ReferralTarget } from "@prisma/client";
import { keepAlertForReferralPortal, redactWelfareReferralAlerts } from "./referral-alert-portal-filter";

describe("referral-alert-portal-filter", () => {
  const targets = new Map<string, ReferralTarget>([
    ["ref-sd", ReferralTarget.STUDENT_DEVELOPMENT],
    ["ref-mh", ReferralTarget.COUNSELING_CENTER],
  ]);

  it("RAPF-01 เคสสวัสดิการไม่โชว์บนพอร์ทัลทีมปรึกษา", () => {
    const keep = keepAlertForReferralPortal(
      {
        type: AlertType.REFERRAL_RECEIVED,
        sourceType: "CaseReferral",
        sourceId: "ref-sd",
      },
      targets,
      ReferralTarget.COUNSELING_CENTER
    );
    assert.equal(keep, false);
  });

  it("RAPF-02 เคสทีมสุขภาพจิตโชว์บนพอร์ทัลทีมปรึกษา", () => {
    const keep = keepAlertForReferralPortal(
      {
        type: AlertType.REFERRAL_RECEIVED,
        sourceType: "CaseReferral",
        sourceId: "ref-mh",
      },
      targets,
      ReferralTarget.COUNSELING_CENTER
    );
    assert.equal(keep, true);
  });

  it("RAPF-03 เคสสวัสดิการโชว์บนพอร์ทัลพัฒนานักศึกษาเท่านั้น", () => {
    assert.equal(
      keepAlertForReferralPortal(
        {
          type: AlertType.REFERRAL_RECEIVED,
          sourceType: "CaseReferral",
          sourceId: "ref-sd",
        },
        targets,
        ReferralTarget.STUDENT_DEVELOPMENT
      ),
      true
    );
    assert.equal(
      keepAlertForReferralPortal(
        {
          type: AlertType.REFERRAL_RECEIVED,
          sourceType: "CaseReferral",
          sourceId: "ref-mh",
        },
        targets,
        ReferralTarget.STUDENT_DEVELOPMENT
      ),
      false
    );
  });

  it("RAPF-04 แจ้งเตือนประเภทอื่นยังผ่าน และ REFERRAL ที่ไม่มีแหล่งถูกตัด", () => {
    assert.equal(
      keepAlertForReferralPortal(
        { type: AlertType.SOS_OPENED, sourceType: "EmergencyCase", sourceId: "sos1" },
        targets,
        ReferralTarget.COUNSELING_CENTER
      ),
      true
    );
    assert.equal(
      keepAlertForReferralPortal(
        { type: AlertType.REFERRAL_RECEIVED, sourceType: "CaseReferral", sourceId: null },
        targets,
        ReferralTarget.COUNSELING_CENTER
      ),
      false
    );
  });
});

it("replaces welfare notification text with the student name, and only the label once the referral was deleted", async () => {
  const base = { type: AlertType.REFERRAL_RECEIVED, sourceType: "CaseReferral", message: "Old private reason" };
  const db = { caseReferral: { findMany: async () => [
    { id: "counseling", target: ReferralTarget.COUNSELING_CENTER, student: { name: "ก", studentId: null } },
    { id: "welfare", target: ReferralTarget.STUDENT_DEVELOPMENT, student: { name: "นักศึกษา ตัวอย่าง", studentId: "1234567890" } },
  ] } } as unknown as
    NonNullable<Parameters<typeof redactWelfareReferralAlerts>[1]>;
  const alerts = await redactWelfareReferralAlerts([
    { ...base, sourceId: "welfare" }, { ...base, sourceId: "deleted" },
    { ...base, sourceId: null }, { ...base, sourceId: "counseling", message: "Counseling alert" },
  ], db);
  assert.deepEqual(alerts.map(({ message }) => message), [
    "นักศึกษา ตัวอย่าง (123456789-0) · ส่งต่อถึงงานพัฒนานักศึกษา", "ส่งต่อถึงงานพัฒนานักศึกษา", "ส่งต่อถึงงานพัฒนานักศึกษา", "Counseling alert",
  ]);
});

it("leaves other alerts untouched without reading referrals", async () => {
  const db = { caseReferral: { findMany: async () => assert.fail("must not query") } } as unknown as
    NonNullable<Parameters<typeof redactWelfareReferralAlerts>[1]>;
  const alerts = [{ type: AlertType.SOS_OPENED, sourceType: "EmergencyCase", sourceId: "sos", message: "คงเดิม" }];
  assert.deepEqual(await redactWelfareReferralAlerts(alerts, db), alerts);
});
