import { z } from "zod";

export type ConsultationSide = "TEACHER" | "STUDENT_DEVELOPMENT";
export type ConsultationStatus = "WAITING_STUDENT_DEVELOPMENT" | "WAITING_TEACHER" | "CLOSED";

export type StaffConsultation = {
  id: string;
  openedBy: ConsultationSide;
  /** ความเกี่ยวข้องของอาจารย์กับนักศึกษาคนนี้ */
  teacherKind: "ADVISOR" | "INSTRUCTOR";
  isUrgent: boolean;
  status: ConsultationStatus;
  needsReply: boolean;
  createdAt: string;
  updatedAt: string;
  closedAt: string | null;
  student: { id: string; name: string; studentCode: string | null };
  teacher: { id: string; name: string };
  /** มีเฉพาะในรายการ */
  lastMessage?: { side: ConsultationSide; body: string } | null;
};
export type StaffConsultationThread = StaffConsultation & {
  messages: { id: string; side: ConsultationSide; body: string; createdAt: string; authorName: string | null }[];
};

export const MESSAGE_LIMIT = 4000;
export const consultationMessage = z.string().trim().min(1).max(MESSAGE_LIMIT);

export const SIDE_NAME: Record<ConsultationSide, string> = { TEACHER: "อาจารย์", STUDENT_DEVELOPMENT: "งานพัฒนานักศึกษา" };

/** เส้นทาง API และชื่ออีกฝ่ายของแต่ละฝั่ง */
export const CONSULTATION_SIDES: Record<ConsultationSide, { path: string; title: string; peer: string }> = {
  TEACHER: {
    path: "/api/advisor/staff-consultations", title: `คุยกับ${SIDE_NAME.STUDENT_DEVELOPMENT}`, peer: SIDE_NAME.STUDENT_DEVELOPMENT,
  },
  STUDENT_DEVELOPMENT: { path: "/api/student-development/staff-consultations", title: `คุยกับ${SIDE_NAME.TEACHER}`, peer: SIDE_NAME.TEACHER },
};

export const TEACHER_KIND_LABEL: Record<StaffConsultation["teacherKind"], string> = {
  ADVISOR: "อาจารย์ที่ปรึกษา", INSTRUCTOR: "อาจารย์ผู้สอน",
};

/** สถานะจากมุมของฝั่งที่เปิดดู */
export function consultationState({ status, needsReply }: Pick<StaffConsultation, "status" | "needsReply">, side: ConsultationSide) {
  if (status === "CLOSED") return { label: "จบแล้ว", tone: "done" } as const;
  return needsReply
    ? { label: "รอคุณตอบ", tone: "waiting" } as const
    : { label: `รอ${CONSULTATION_SIDES[side].peer}`, tone: "sent" } as const;
}
