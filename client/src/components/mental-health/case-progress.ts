import { CARE_STATUS, careStatusHint, describeFollowUpDue, type CareLevel } from "@/lib/care-level";
import { formatAppointmentWhen } from "./case-appointments";
import type { MentalHealthAppointment, MentalHealthCase } from "./types";

export const CASE_STAGES = ["รับเคส", "นัดพบครั้งแรก", "ดูแลและติดตาม", "ปิดเคส"] as const;

type Progress = Pick<MentalHealthCase, "careSessionCount" | "careLevel" | "followUpDueAt">;
type Appointments = { awaiting?: MentalHealthAppointment; scheduled?: MentalHealthAppointment };

/** ขั้นที่กำลังทำของเคสที่รับแล้ว สีเขียวหมายถึงดูแลครบและพร้อมปิด */
export const caseStage = ({ careSessionCount, careLevel }: Progress): number =>
  careLevel === "GREEN" ? 3 : careSessionCount > 0 || careLevel ? 2 : 1;

export type CaseNextStep = {
  kind: "OUTCOME" | "FOLLOW_UP" | "TODAY" | "BOOK" | "LEVEL" | "CLOSE" | "WAIT";
  title: string;
  hint: string;
  /** ผู้ดูแลต้องลงมือตอนนี้ */
  mine: boolean;
};

/** เลือกสิ่งที่ผู้ดูแลควรทำต่อเพียงอย่างเดียว ใช้ทั้งในรายชื่อและหน้าเคส */
export function caseNextStep(item: Progress, { awaiting, scheduled }: Appointments, today: string, now = new Date()): CaseNextStep {
  if (awaiting) return { kind: "OUTCOME", title: "บันทึกผลนัดที่ผ่านมา", hint: "เลือกว่านักศึกษามาตามนัดหรือไม่", mine: true };
  const due = describeFollowUpDue(item.followUpDueAt, now);
  if (due?.due) return { kind: "FOLLOW_UP", title: due.text, hint: "ติดต่อนักศึกษา แล้วบันทึกการดูแล หรือนัดพบ", mine: true };
  if (scheduled?.date === today) return { kind: "TODAY", title: `วันนี้มีนัดเวลา ${scheduled.time} น.`, hint: "พบแล้วกดพบแล้ว ระบบจะเปิดแบบบันทึกให้", mine: true };
  if (scheduled) return { kind: "WAIT", title: `รอพบตามนัด ${formatAppointmentWhen(scheduled)}`, hint: "ตอนนี้คุณยังไม่ต้องทำอะไร ระบบเตือนนักศึกษาก่อนวันนัด", mine: false };
  if (!item.careSessionCount && !item.careLevel) return { kind: "BOOK", title: "นัดพบครั้งแรก", hint: "โทรหานักศึกษาก่อน แล้วเลือกวันเวลาที่สะดวก", mine: true };
  if (!item.careLevel) return { kind: "LEVEL", title: "กำหนดรอบติดตาม", hint: "บันทึกการดูแลและเลือกสี ระบบจะเตือนคุณตามรอบ", mine: true };
  if (due) return { kind: "WAIT", title: due.text, hint: "ตอนนี้คุณยังไม่ต้องทำอะไร ระบบจะเตือนเมื่อถึงกำหนด", mine: false };
  return { kind: "CLOSE", title: "ดูแลครบแล้ว ปิดเคสได้", hint: "ถ้ายังต้องดูแลต่อ ให้นัดพบหรือบันทึกการดูแลใหม่", mine: true };
}

/** ชื่อสีพร้อมความหมาย เช่น ส้ม · ติดตามทุก 1-2 เดือน */
export function careLevelText(level: CareLevel): string {
  const hint = careStatusHint(level);
  return `${CARE_STATUS[level].label}${hint ? ` · ${hint.startsWith("ทุก") ? `ติดตาม${hint}` : hint}` : ""}`;
}

const INSTRUMENT_NAMES: Record<string, string> = { GHQ28: "GHQ-28", ST5: "ST-5", Q2: "2Q", Q9: "9Q", Q8: "8Q" };
/** แปลงรหัสแบบประเมินในผลรุ่นเก่าเป็นชื่อที่ผู้เชี่ยวชาญใช้ */
export const instrumentText = (text: string): string => text.replace(/\b(GHQ28|ST5|Q2|Q9|Q8)\b/g, (code) => INSTRUMENT_NAMES[code]);

/** นัดที่ยืนยันแล้วตั้งแต่วันนี้ไปอีก 7 วัน */
export function upcomingWeek(appointments: readonly MentalHealthAppointment[], today: string): MentalHealthAppointment[] {
  const end = new Date(Date.parse(`${today}T00:00:00Z`) + 7 * 86_400_000).toISOString().slice(0, 10);
  return appointments.filter(({ status, date }) => status === "SCHEDULED" && date >= today && date < end);
}
