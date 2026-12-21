import type {
  MentalHealthAlert,
  MentalHealthAppointment,
  MentalHealthAppointmentOutcome,
  MentalHealthAppointmentStatus,
  MentalHealthCase,
} from "./types";

/** ผูกนัดที่ใกล้ที่สุดของสถานะที่เลือกกับเคสที่ดูแล และรองรับนัดเก่าที่ไม่มีรหัสส่งต่อ */
export function getAppointmentsByReferral(
  cases: readonly Pick<MentalHealthCase, "referralId" | "studentId">[],
  appointments: readonly MentalHealthAppointment[],
  status: MentalHealthAppointmentStatus = "SCHEDULED",
) {
  const referralsByStudent = new Map(cases.map(({ studentId, referralId }) => [studentId, referralId]));
  const activeReferrals = new Set(cases.map(({ referralId }) => referralId));
  const matched = new Map<string, MentalHealthAppointment>();

  for (const appointment of appointments) {
    if (appointment.status !== status) continue;
    const referralId = appointment.referralId ?? referralsByStudent.get(appointment.studentId);
    if (!referralId || !activeReferrals.has(referralId)) continue;
    const current = matched.get(referralId);
    if (!current || `${appointment.date}T${appointment.time}` < `${current.date}T${current.time}`) {
      matched.set(referralId, appointment);
    }
  }

  return matched;
}

/** ผลที่บันทึกได้ตอนนี้ — นัดที่ยังไม่ถึงวันทำได้แค่ยกเลิก เพื่อกันกดปิดนัดล่วงหน้าโดยไม่ตั้งใจ */
export function getAvailableOutcomes(
  appointment: Pick<MentalHealthAppointment, "date">,
  today: string,
): MentalHealthAppointmentOutcome[] {
  return appointment.date > today ? ["CANCELLED"] : ["COMPLETED", "NO_SHOW", "CANCELLED"];
}

/**
 * ตัดการแจ้งเตือนที่หน้าหลักแสดงอยู่แล้ว เหลือเฉพาะเรื่องที่ไม่ซ้ำ
 * SOS ทุกเรื่องที่ยังเปิดอยู่แสดงในส่วน SOS แล้ว จึงไม่แสดงการแจ้งเตือน SOS ซ้ำอีก (รวมที่ไม่มี sourceId หรือปิดไปแล้ว)
 */
export function getUnlistedAlerts(
  alerts: readonly MentalHealthAlert[],
  pendingReferrals: readonly { id: string }[],
): MentalHealthAlert[] {
  const referralIds = new Set(pendingReferrals.map(({ id }) => id));
  return alerts.filter(({ type, sourceId }) => {
    if (type === "SOS_OPENED") return false;
    if (type === "REFERRAL_RECEIVED" && sourceId) return !referralIds.has(sourceId);
    return true;
  });
}

/** วันเวลานัดแบบไทยสั้น เช่น 20 ธ.ค. 2569 เวลา 10:00 น. */
export function formatAppointmentWhen({ date, time }: Pick<MentalHealthAppointment, "date" | "time">): string {
  const day = new Date(`${date}T00:00:00+07:00`);
  const label = Number.isNaN(day.getTime())
    ? "-"
    : new Intl.DateTimeFormat("th-TH", { dateStyle: "medium", timeZone: "Asia/Bangkok" }).format(day);
  return time ? `${label} เวลา ${time} น.` : label;
}
