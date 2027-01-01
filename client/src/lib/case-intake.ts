export const INTAKE_CHANNELS = ["นักศึกษาเดินมาพบ", "นักศึกษาโทรมา", "นักศึกษาทักออนไลน์", "คนอื่นแจ้งมา"] as const;
/** ที่มาที่ระบบรู้อยู่แล้ว จึงไม่ถามผู้เปิดเคส ต้องตรงกับรายการฝั่งเซิร์ฟเวอร์ */
export const INTAKE_ORIGINS = { EMERGENCY: "ขอความช่วยเหลือด่วนในระบบ", AI_CHAT: "แชท AI แจ้งเตือน", OBSERVATION: "อาจารย์แจ้งข้อสังเกต", CONSULTATION: "คำขอปรึกษาที่อาจารย์ยังไม่ตอบ", SCREENING: "แบบประเมินที่ต้องติดต่อโดยเร็ว" } as const;
export type IntakeOrigin = keyof typeof INTAKE_ORIGINS;

export type IntakeDestination = "SELF" | "COUNSELING";
export type IntakeSource =
  | { kind: "specialist"; studentId?: string; origin?: IntakeOrigin }
  | { kind: "staff"; studentId: string; origin?: IntakeOrigin }
  | { kind: "room"; roomId: string };

type IntakeForm = {
  studentId?: string;
  channel: string | null;
  destination: IntakeDestination;
  isUrgent: boolean;
  reason: string;
};

/** ตรวจฟอร์มและสร้างคำขอตามที่มาของเคส คืนข้อความเดียวที่บอกสิ่งที่ยังขาด */
export function buildIntakeRequest(
  source: IntakeSource,
  form: IntakeForm,
): { url: string; body: Record<string, string | boolean> } | { error: string } {
  const reason = form.reason.trim();
  const studentId = source.kind === "specialist" ? source.studentId ?? form.studentId : undefined;
  if (source.kind === "specialist" && !studentId) return { error: "กรุณาเลือกนักศึกษา" };
  const channel = source.kind !== "room" && source.origin ? INTAKE_ORIGINS[source.origin] : form.channel;
  if (source.kind !== "room" && !channel) return { error: "กรุณาเลือกว่ารู้เรื่องนี้จากทางไหน" };
  if (!reason) return { error: "กรุณาระบุเรื่องที่ต้องดูแล" };
  if (source.kind === "room") {
    return { url: "/api/mental-health/consultation-room/case", body: { roomId: source.roomId, reason } };
  }
  if (source.kind === "specialist") {
    return { url: "/api/mental-health/case-intakes", body: { studentId: studentId!, channel: channel!, reason } };
  }
  return {
    url: "/api/student-development/case-intakes",
    body: {
      studentId: source.studentId, channel: channel!, reason, destination: form.destination,
      isUrgent: form.destination === "COUNSELING" && form.isUrgent,
    },
  };
}
