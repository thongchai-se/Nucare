import type { MentalHealthAppointment, MentalHealthCase } from "./types";

/** ผูกนัดที่ยังเปิดกับเคสที่ดูแล และรองรับนัดเก่าที่ไม่มีรหัสส่งต่อ */
export function getScheduledAppointmentsByReferral(
  cases: readonly Pick<MentalHealthCase, "referralId" | "studentId">[],
  appointments: readonly MentalHealthAppointment[],
) {
  const referralsByStudent = new Map(cases.map(({ studentId, referralId }) => [studentId, referralId]));
  const activeReferrals = new Set(cases.map(({ referralId }) => referralId));
  const scheduled = new Map<string, MentalHealthAppointment>();

  for (const appointment of appointments) {
    if (appointment.status !== "SCHEDULED") continue;
    const referralId = appointment.referralId ?? referralsByStudent.get(appointment.studentId);
    if (!referralId || !activeReferrals.has(referralId)) continue;
    const current = scheduled.get(referralId);
    if (!current || `${appointment.date}T${appointment.time}` < `${current.date}T${current.time}`) {
      scheduled.set(referralId, appointment);
    }
  }

  return scheduled;
}
