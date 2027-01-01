import assert from "node:assert/strict";
import { test } from "node:test";
import { missingCareField, type CareEntryForm } from "./care-entry-form";

const empty: CareEntryForm = {
  kind: null, sessionDate: "2027-01-01", activityType: "COUNSELING", progress: "", subjective: "", objective: "", assessment: "", plan: "",
  confidentialNotes: "", symptoms: "", issue: "", outcome: "", note: "",
};
const check = (changed: Partial<CareEntryForm>, level: "RED" | null = "RED") => missingCareField({ ...empty, ...changed }, level, "2027-01-01");

test("แต่ละแบบถามเฉพาะช่องของตัวเอง", () => {
  assert.match(check({}), /ครั้งนี้ทำอะไร/);
  const visit = { kind: "VISIT", subjective: "ก", objective: "ข", assessment: "ค", plan: "ง", outcome: "จ" } as const;
  assert.equal(check(visit), "");
  assert.match(check({ ...visit, outcome: " " }), /สรุปสั้น/);
  assert.match(check({ ...visit, sessionDate: "2027-01-02" }), /ไม่เกินวันนี้/);
  assert.match(check({ kind: "CALL", outcome: "จ" }), /อาการ/);
  assert.equal(check({ kind: "CALL", symptoms: "ก", issue: "ข", outcome: "ค" }), "");
  assert.equal(check({ kind: "UNREACHED", outcome: "ไม่รับสาย" }), "");
});

test("ทุกแบบต้องเลือกสี", () => {
  assert.match(check({ kind: "UNREACHED", outcome: "ไม่รับสาย" }, null), /สี/);
});
