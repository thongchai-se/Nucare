export const INTAKE_CHANNELS = ["เดินมาพบ", "โทรศัพท์", "ออนไลน์", "มีผู้แจ้งมา"] as const;

export type IntakeDestination = "SELF" | "COUNSELING";
export type IntakeSource =
  | { kind: "specialist"; studentId?: string }
  | { kind: "staff"; studentId: string }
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
  if (source.kind !== "room" && !form.channel) return { error: "กรุณาเลือกช่องทางที่ติดต่อมา" };
  if (!reason) return { error: "กรุณาระบุเรื่องที่ต้องดูแล" };
  if (source.kind === "room") {
    return { url: "/api/mental-health/consultation-room/case", body: { roomId: source.roomId, reason } };
  }
  const channel = form.channel!;
  if (source.kind === "specialist") {
    return { url: "/api/mental-health/case-intakes", body: { studentId: studentId!, channel, reason } };
  }
  return {
    url: "/api/student-development/case-intakes",
    body: {
      studentId: source.studentId, channel, reason, destination: form.destination,
      isUrgent: form.destination === "COUNSELING" && form.isUrgent,
    },
  };
}
