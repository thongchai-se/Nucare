import assert from "node:assert/strict";
import { test } from "node:test";
import { CALL_CONTACT, mergeCareEntries, VISIT_CONTACT, type CareFollowUp, type CareSessionRecord } from "./care-entries";

const session = (id: string, sessionDate: string, createdAt = sessionDate): CareSessionRecord => ({
  id, sessionDate, createdAt, activityType: "COUNSELING", progress: null, summary: "เล่า", interventionPlan: "แผน", confidentialNotes: null, providerName: "ผู้เชี่ยวชาญ ก",
});
const followUp = (id: string, createdAt: string, contactType = CALL_CONTACT): CareFollowUp => ({
  id, createdAt, contactType, careLevel: "RED", symptoms: null, issue: null, outcome: "สรุป", recordedByName: "ผู้เชี่ยวชาญ ก", note: null,
});

test("การพบที่บันทึกพร้อมสีเป็นรายการเดียว และใช้วันที่พบจริง", () => {
  const entries = mergeCareEntries([session("a", "2026-12-20T00:00:00Z", "2026-12-22T03:00:00Z")], [followUp("a", "2026-12-22T03:00:00Z", VISIT_CONTACT)]);
  assert.equal(entries.length, 1);
  assert.deepEqual([entries[0].date, entries[0].followUp?.outcome, entries[0].session?.summary], ["2026-12-20T00:00:00Z", "สรุป", "เล่า"]);
});

test("บันทึกเดิมทั้งสองแบบอยู่ในประวัติเดียว ใหม่อยู่บน", () => {
  const entries = mergeCareEntries(
    [session("old", "2026-12-01T00:00:00Z"), session("same-day", "2026-12-20T00:00:00Z", "2026-12-20T08:00:00Z")],
    [followUp("call", "2026-12-20T05:00:00Z"), followUp("latest", "2026-12-25T05:00:00Z")],
  );
  assert.deepEqual(entries.map(({ id }) => id), ["latest", "same-day", "call", "old"]);
  assert.deepEqual([entries[3].contactType, entries[3].followUp], [VISIT_CONTACT, null]);
});
