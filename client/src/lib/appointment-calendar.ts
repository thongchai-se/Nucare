import type { StudentConsultationRequest } from "./student-dashboard";
import type { StudentMentalHealthAppointmentPreview, UpcomingAppointmentPreviewItem } from "./student-consultation-inbox";

/** นัดพบที่งานพัฒนานักศึกษานัดไว้ */
export type StudentStaffMeeting = { id: string; scheduledAt: string; location: string };
export type CalendarAppointment = UpcomingAppointmentPreviewItem | { kind: "staff"; meeting: StudentStaffMeeting };

const bangkokDateFormatter = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Bangkok",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** แปลงเวลานัดเป็นคีย์วันที่ในไทยสำหรับจับคู่กับช่องปฏิทิน */
export function getAppointmentDateKey(scheduledAt: string | null): string | null {
  if (!scheduledAt) return null;
  const date = new Date(scheduledAt);
  return Number.isNaN(date.getTime()) ? null : bangkokDateFormatter.format(date);
}

/** รวมเฉพาะนัดที่ยืนยันและเรียงตามเวลา ก่อนจัดกลุ่มด้วยวันที่ในไทย */
export function groupConfirmedStudentAppointments(
  consultations: readonly StudentConsultationRequest[],
  mentalHealth: readonly StudentMentalHealthAppointmentPreview[],
  staffMeetings: readonly StudentStaffMeeting[] = [],
): Map<string, CalendarAppointment[]> {
  const entries: CalendarAppointment[] = [
    ...staffMeetings.map((meeting) => ({ kind: "staff" as const, meeting })),
    ...mentalHealth.map((appointment) => ({ kind: "mh" as const, appointment })),
    ...consultations.filter((request) => request.status === "SCHEDULED")
      .map((request) => ({ kind: "consult" as const, request })),
  ];
  const timed = entries.flatMap((item) => {
    const scheduledAt = item.kind === "mh" ? item.appointment.scheduledAt
      : item.kind === "staff" ? item.meeting.scheduledAt : item.request.scheduledAt;
    const day = getAppointmentDateKey(scheduledAt);
    return day && scheduledAt ? [{ day, at: Date.parse(scheduledAt), item }] : [];
  });
  timed.sort((left, right) => left.at - right.at);

  const byDay = new Map<string, CalendarAppointment[]>();
  for (const { day, item } of timed) {
    const group = byDay.get(day);
    if (group) group.push(item);
    else byDay.set(day, [item]);
  }
  return byDay;
}

/** เลื่อนเดือนจากคีย์ YYYY-MM โดยใช้ UTC เพื่อให้ผลตรงกันทุกเขตเวลา */
export function shiftAppointmentMonth(month: string, offset: number): string {
  const date = new Date(`${month}-01T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + offset);
  return date.toISOString().slice(0, 7);
}

/** สร้างแถววันอาทิตย์ถึงวันเสาร์ โดยเติมช่องว่างก่อนและหลังวันที่ในเดือน */
export function buildAppointmentMonthWeeks(month: string): (number | null)[][] {
  const first = new Date(`${month}-01T00:00:00Z`);
  const leading = first.getUTCDay();
  const end = new Date(first);
  end.setUTCMonth(end.getUTCMonth() + 1, 0);
  const daysInMonth = end.getUTCDate();

  return Array.from({ length: Math.ceil((leading + daysInMonth) / 7) }, (_, week) =>
    Array.from({ length: 7 }, (_, weekday) => {
      const day = week * 7 + weekday - leading + 1;
      return day >= 1 && day <= daysInMonth ? day : null;
    })
  );
}
