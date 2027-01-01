import type { CrisisContactSummary } from "./crisis-contact";

export type ReferralUpdateAlert = {
  id: string;
  type: string;
  status: string;
  priority?: string;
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
export const isConsultationNotice = (item: Pick<ReferralUpdateAlert, "sourceType">) => item.sourceType === "ConsultationNotice";

/** แจ้งเพื่อทราบ ไม่มีสิ่งที่ต้องทำ: ความคืบหน้าของเรื่องที่ส่งต่อ และคำขอที่ทีมอื่นเป็นผู้ตอบ */
export const isNotice = (item: Pick<ReferralUpdateAlert, "sourceType" | "priority">) =>
  isConsultationNotice(item) || (item.sourceType === "CaseReferral" && item.priority !== "HIGH" && item.priority !== "CRITICAL");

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

export type StudentNews = { key: string; studentId: string | null; name: string; text: string; more: number; alertIds: string[] };

/**
 * รวมข่าวที่อาจารย์ยังไม่ได้อ่านเป็นหนึ่งแถวต่อนักศึกษา ข่าวล่าสุดขึ้นก่อน
 * รวมเรื่องที่นักศึกษาขอนัดทีมอื่นเอง ซึ่งบอกเพียงว่าขอนัด ไม่มีเหตุผล
 */
export function newsByStudent(
  alerts: readonly (NewsAlert & { studentId: string | null; createdAt: string })[],
  nameOf: (studentId: string) => string | undefined,
): StudentNews[] {
  const rows = new Map<string, StudentNews>();
  for (const alert of [...alerts].sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt))) {
    const key = alert.studentId ?? alert.id;
    const row = rows.get(key);
    if (row) {
      row.more += 1;
      row.alertIds.push(alert.id);
      continue;
    }
    const name = (alert.studentId && nameOf(alert.studentId)) || "";
    rows.set(key, {
      key, studentId: alert.studentId, name, more: 0, alertIds: [alert.id],
      text: name && alert.title.startsWith(`${name} `) ? alert.title.slice(name.length + 1) : alert.title,
    });
  }
  return [...rows.values()];
}

/** เรื่องที่ทีมปลายทางค้างเกินเวลา เซิร์ฟเวอร์ใช้ sourceId แบบ ชนิด:รหัส และปิดแจ้งเตือนเองเมื่อมีความคืบหน้า */
export const stalledReferralIds = (alerts: readonly NewsAlert[]): Set<string> => new Set(alerts.flatMap(({ status, sourceType, sourceId }) =>
  status !== "CLOSED" && sourceType === "OverdueWork" && sourceId ? [sourceId.slice(sourceId.indexOf(":") + 1)] : []));
