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

/** เรื่องที่ยังไม่รับทราบ อาจารย์เห็นเรื่องของตัวเองที่ค้าง เจ้าหน้าที่มีรายการค้างแยกต่างหาก เจ้าหน้าที่เห็นคำขอปรึกษาและข้อสังเกตที่ไม่มีอาจารย์ดูแลด้วย */
export function selectReferralUpdates(
  alerts: readonly ReferralUpdateAlert[],
  viewer: "advisor" | "staff" = "advisor",
): ReferralUpdateAlert[] {
  return alerts.filter((item) => {
    if (item.status !== "OPEN") return false;
    if (item.type === "ADVISOR_FOLLOW_UP" && item.sourceType === "CaseReferral") return true;
    if (item.sourceType === "OverdueWork") return viewer === "advisor";
    return viewer === "staff"
      && (item.sourceType === "ConsultationFollowUp" || isConsultationNotice(item) || item.sourceType === "StudentWellnessTrend" || isObservation(item));
  });
}
