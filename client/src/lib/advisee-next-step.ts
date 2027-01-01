import { talkProgressText, type TalkProgress } from "./advisor-follow-up";
import { RISK_LABELS } from "./risk-labels";
import { formatThaiDate, formatThaiDateTime } from "./student-dashboard";
import type { TodayTask } from "./advisor-today";

type Task = TodayTask<
  { riskLevel: "high" | "medium" | "normal"; urgent: boolean; followUp: string },
  { type: string; sourceType: string | null; priority: string; message: string },
  { status: string; topic: string }
>;
type Student = { nextFollowUpDueAt?: string | null; lastTalkedAt?: string | null; lastProgress?: TalkProgress | null };

export type AdviseeNextStep = {
  title: string;
  hint: string;
  /** อาจารย์ต้องลงมือตอนนี้ */
  mine: boolean;
  action: "TALK" | "CRISIS" | "SCHEDULE" | "LEARNING" | null;
};

/** เลือกสิ่งที่อาจารย์ควรทำต่อกับนักศึกษาคนนี้เพียงอย่างเดียว task คือเรื่องแรกของเขาในงานวันนี้ */
export function adviseeNextStep(
  task: Task | undefined,
  student: Student,
  plans: { appointmentAt?: string | null; careTeam?: string | null; careAccepted?: boolean },
): AdviseeNextStep {
  const mine = (title: string, hint: string, action: AdviseeNextStep["action"]) => ({ title, hint, mine: true, action });
  if (task?.kind === "alert") {
    return task.source === "chat"
      ? mine("ติดต่อนักศึกษาโดยเร็ว", "แชท AI พบข้อความที่อาจหมายถึงการทำร้ายตนเอง โทรหาก่อน แล้วบันทึกผลการติดต่อ", "CRISIS")
      : mine("คุยเรื่องที่มีผู้แจ้งเข้ามา", "คุยกับนักศึกษา แล้วบันทึกการพูดคุยและเลือกปิดเรื่องที่จบแล้ว", "TALK");
  }
  if (task?.kind === "review") {
    return mine(`คุยเรื่องผลประเมิน${RISK_LABELS[task.review.riskLevel]}`, "โทรหรือนัดพบนักศึกษา แล้วบันทึกการพูดคุย", "TALK");
  }
  if (task?.kind === "handover") {
    return mine("ดูแลต่อจากผู้เชี่ยวชาญ", task.message ? `ผู้เชี่ยวชาญฝากไว้ว่า ${task.message}` : "ผู้เชี่ยวชาญจบการดูแลแล้ว คุยกับนักศึกษาแล้วบันทึกการพูดคุย", "TALK");
  }
  if (task?.kind === "followUp") return mine("ถึงวันติดตามที่ตั้งไว้", "คุยกับนักศึกษาอีกครั้ง แล้วบันทึกว่าอาการเป็นอย่างไร", "TALK");
  if (task?.kind === "consultation") {
    return task.consultation.status === "AWAITING_OUTCOME"
      ? mine("บันทึกผลนัดที่ผ่านมา", "บันทึกว่าได้คุยแล้ว หรือนักศึกษาไม่มา", "TALK")
      : mine("นักศึกษาขอคุยกับคุณ", "เลือกวันเวลาและสถานที่ให้นักศึกษา", "SCHEDULE");
  }
  if (task?.kind === "learning") return mine(task.next.text, "เปิดแผนช่วยเหลือการเรียนเพื่อทำต่อ", "LEARNING");

  const wait = (title: string, hint: string) => ({ title, hint, mine: false, action: null });
  if (plans.appointmentAt) return wait(`รอพบตามนัด ${formatThaiDateTime(plans.appointmentAt, "Asia/Bangkok")}`, "ระบบเตือนนักศึกษาก่อนวันนัด พบแล้วให้บันทึกการพูดคุย");
  if (student.nextFollowUpDueAt) return wait(`ติดตามครั้งถัดไป ${formatThaiDate(student.nextFollowUpDueAt)}`, "ระบบจะแสดงในงานวันนี้เมื่อถึงกำหนด");
  if (plans.careTeam) {
    return plans.careAccepted
      ? wait(`${plans.careTeam}กำลังดูแลต่อ`, "ดูความคืบหน้าได้ที่เรื่องที่ค้างอยู่")
      : wait(`รอ${plans.careTeam}รับเรื่อง`, "ระหว่างนี้คุณยังติดต่อนักศึกษาได้ตามปกติ");
  }
  return wait("ไม่มีเรื่องที่ต้องทำตอนนี้", "ระบบจะแจ้งเมื่อมีผลประเมิน เรื่องที่แจ้ง หรือคำขอใหม่");
}

/** การคุยครั้งล่าสุดในบรรทัดเดียว */
export const lastTalkText = ({ lastTalkedAt, lastProgress }: Student): string =>
  lastTalkedAt ? [`คุยล่าสุด ${formatThaiDate(lastTalkedAt)}`, talkProgressText(lastProgress)].filter(Boolean).join(" · ") : "ยังไม่เคยบันทึกการพูดคุย";
