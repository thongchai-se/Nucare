import type { CrisisContactSummary } from "./crisis-contact";

export type ReferralUpdateAlert = {
  id: string;
  type: string;
  status: string;
  sourceType: string | null;
  studentId?: string | null;
  title: string;
  message: string;
  createdAt: string;
  /** มีเมื่อแชท AI แจ้งเร่งด่วนและยังไม่มีใครบันทึกผล */
  crisisSignal?: { occurrenceCount: number; lastDetectedAt: string; contact: CrisisContactSummary | null } | null;
};

/** ข้อสังเกตที่ส่งถึงเจ้าหน้าที่เพราะไม่มีที่ปรึกษารับเรื่อง */
export const isObservation = (item: ReferralUpdateAlert) =>
  item.type === "BEHAVIOR_REPORTED" && item.sourceType === "BehaviorRecord";

/** แจ้งเพื่อทราบว่ามีคำขอปรึกษาใหม่ อาจารย์เป็นผู้ตอบ จึงยังไม่ต้องเปิดเคส */
export const isConsultationNotice = (item: ReferralUpdateAlert) => item.sourceType === "ConsultationNotice";

/** เรื่องที่เจ้าหน้าที่ยังไม่รับทราบ รวมคำขอปรึกษาและข้อสังเกตที่ไม่มีอาจารย์ดูแล ส่วนเรื่องค้างมีรายการแยกต่างหาก */
export function selectReferralUpdates(alerts: readonly ReferralUpdateAlert[]): ReferralUpdateAlert[] {
  return alerts.filter((item) => item.status === "OPEN" && (
    (item.type === "ADVISOR_FOLLOW_UP" && item.sourceType === "CaseReferral")
    || item.sourceType === "ConsultationFollowUp" || isConsultationNotice(item) || item.sourceType === "StudentWellnessTrend" || isObservation(item)
  ));
}

type NewsAlert = { id: string; type: string; status: string; sourceType: string | null; sourceId: string | null; title: string };

/** ข่าวจากทีมปลายทางที่อาจารย์ยังไม่ได้อ่าน แยกตามเรื่องที่ตนส่งต่อ */
export function referralNews<T extends NewsAlert>(alerts: readonly T[], referralIds: ReadonlySet<string>): Map<string, T[]> {
  const news = new Map<string, T[]>();
  for (const alert of alerts) {
    if (alert.status !== "OPEN" || alert.type !== "ADVISOR_FOLLOW_UP" || alert.sourceType !== "CaseReferral") continue;
    if (alert.sourceId && referralIds.has(alert.sourceId)) news.set(alert.sourceId, [...(news.get(alert.sourceId) ?? []), alert]);
  }
  return news;
}

/** เรื่องที่ทีมปลายทางค้างเกินเวลา เซิร์ฟเวอร์ใช้ sourceId แบบ ชนิด:รหัส และปิดแจ้งเตือนเองเมื่อมีความคืบหน้า */
export const stalledReferralIds = (alerts: readonly NewsAlert[]): Set<string> => new Set(alerts.flatMap(({ status, sourceType, sourceId }) =>
  status !== "CLOSED" && sourceType === "OverdueWork" && sourceId ? [sourceId.slice(sourceId.indexOf(":") + 1)] : []));
