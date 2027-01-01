import type { FollowUpRecord } from "@/components/follow-up-entry";
import type { CareActivityType, CareProgress } from "./care-record";

/** ค่าที่เซิร์ฟเวอร์เก็บไว้ในบันทึกแต่ละประเภท */
export const VISIT_CONTACT = "พบหรือให้คำปรึกษา";
export const CALL_CONTACT = "โทรหรือแชท";
export const UNREACHED_CONTACT = "ยังติดต่อไม่ได้";

/** บันทึกฉบับเต็มของการพบหนึ่งครั้ง เห็นเฉพาะผู้เชี่ยวชาญ */
export type CareSessionRecord = {
  id: string;
  sessionDate: string;
  activityType: CareActivityType | null;
  progress: CareProgress | null;
  summary: string;
  interventionPlan: string;
  confidentialNotes: string | null;
  providerName: string;
  createdAt: string;
};
export type CareFollowUp = FollowUpRecord & { note: string | null };

export type CareEntry = {
  id: string;
  date: string;
  contactType: string;
  byName: string | null;
  /** สี ผล และข้อความที่งานพัฒนานักศึกษาเห็นด้วย ไม่มีในบันทึกการพบแบบเดิม */
  followUp: CareFollowUp | null;
  session: CareSessionRecord | null;
};

const bangkokDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit" });

/** รวมการพบ โทร และติดต่อไม่ได้เป็นประวัติเดียว ใหม่อยู่บน การพบที่บันทึกพร้อมสีใช้รหัสเดียวกันจึงเป็นรายการเดียว */
export function mergeCareEntries(sessions: readonly CareSessionRecord[], followUps: readonly CareFollowUp[]): CareEntry[] {
  const byId = new Map(followUps.map((followUp) => [followUp.id, followUp]));
  const visits = new Set(sessions.map(({ id }) => id));
  const rows = [
    ...sessions.map((session) => ({
      order: session.createdAt,
      entry: { id: session.id, date: session.sessionDate, contactType: VISIT_CONTACT, byName: session.providerName, followUp: byId.get(session.id) ?? null, session },
    })),
    ...followUps.filter(({ id }) => !visits.has(id)).map((followUp) => ({
      order: followUp.createdAt,
      entry: { id: followUp.id, date: followUp.createdAt, contactType: followUp.contactType, byName: followUp.recordedByName, followUp, session: null },
    })),
  ].map((row) => ({ ...row, day: bangkokDay.format(new Date(row.entry.date)) }));
  // วันเดียวกันเรียงตามเวลาที่บันทึก เพราะวันที่พบไม่มีเวลา
  return rows.sort((left, right) => right.day.localeCompare(left.day) || Date.parse(right.order) - Date.parse(left.order)).map(({ entry }) => entry);
}
