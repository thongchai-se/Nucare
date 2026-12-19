import { MentalHealthAppointmentStatus } from "@prisma/client";

const OUTCOMES = new Set<MentalHealthAppointmentStatus>([
  MentalHealthAppointmentStatus.CANCELLED,
  MentalHealthAppointmentStatus.COMPLETED,
  MentalHealthAppointmentStatus.NO_SHOW,
]);

/** นัดที่ยังไม่ได้บันทึกผล เปลี่ยนเป็นยกเลิก/พบแล้ว/ไม่มาได้เท่านั้น */
export function canUpdateMentalHealthAppointmentStatus(
  from: MentalHealthAppointmentStatus,
  to: MentalHealthAppointmentStatus
): boolean {
  if (from !== MentalHealthAppointmentStatus.SCHEDULED && from !== MentalHealthAppointmentStatus.AWAITING_OUTCOME) {
    return false;
  }
  return OUTCOMES.has(to);
}
