"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { CalendarClock, ChevronLeft, ChevronRight } from "lucide-react";
import { SkeletonBlock, SkeletonRegion } from "@/components/ui/page-loader";
import { canStudentCancelConsultation, type StudentConsultationRequest } from "@/lib/student-dashboard";
import { getAppointmentMeetingUrl, resolveAppointmentLocation, type StudentMentalHealthAppointmentPreview } from "@/lib/student-consultation-inbox";
import {
  buildAppointmentMonthWeeks, groupConfirmedStudentAppointments, shiftAppointmentMonth, type StudentStaffMeeting,
} from "@/lib/appointment-calendar";
import { UI_ACTION_DANGER_COMPACT } from "@/lib/ui-classes";
import styles from "./student-appointments-calendar.module.css";

const weekdays = ["อา", "จ", "อ", "พ", "พฤ", "ศ", "ส"] as const;
const monthLabel = new Intl.DateTimeFormat("th-TH", { month: "long", year: "numeric", timeZone: "UTC" });
const dateLabel = new Intl.DateTimeFormat("th-TH", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const timeLabel = new Intl.DateTimeFormat("th-TH", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" });

export function StudentAppointmentsSkeleton({ className = "" }: { className?: string }) {
  return (
    <SkeletonRegion label="กำลังโหลดนัดหมาย" className={`${styles.panel} min-w-0 rounded-2xl p-3.5 sm:p-4 ${className}`}>
      <div className="flex items-center gap-2.5">
        <SkeletonBlock className="size-8" />
        <SkeletonBlock className="h-4 w-28" />
      </div>
      <div className="mt-2 flex h-10 items-center justify-between">
        <SkeletonBlock className="size-7" />
        <SkeletonBlock className="h-3 w-24" />
        <SkeletonBlock className="size-7" />
      </div>
      <div className="grid grid-cols-7 justify-items-center gap-y-2 py-2">
        {Array.from({ length: 42 }, (_, index) => (
          <SkeletonBlock key={index} className={index < weekdays.length ? "h-3 w-4" : "size-6 max-w-full"} />
        ))}
      </div>
      <SkeletonBlock className="mt-3 h-3 w-2/3" />
    </SkeletonRegion>
  );
}

export function StudentAppointmentsCalendar({
  id = "upcoming-appointments",
  today,
  consultations,
  mentalHealthAppointments,
  staffMeetings,
  detailsHref,
  onCancelSpecialist,
  onCancelConsultation,
  className = "",
}: {
  id?: string;
  today: string;
  consultations: readonly StudentConsultationRequest[];
  mentalHealthAppointments: readonly StudentMentalHealthAppointmentPreview[];
  staffMeetings?: readonly StudentStaffMeeting[];
  detailsHref?: string;
  /** แสดงปุ่มยกเลิกเฉพาะนัดที่ยังไม่ถึงเวลา */
  onCancelSpecialist?: (appointment: StudentMentalHealthAppointmentPreview) => void;
  onCancelConsultation?: (request: StudentConsultationRequest) => void;
  className?: string;
}) {
  const [displayMonth, setDisplayMonth] = useState<string | null>(null);
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const byDay = useMemo(
    () => groupConfirmedStudentAppointments(consultations, mentalHealthAppointments, staffMeetings),
    [consultations, mentalHealthAppointments, staffMeetings],
  );

  const appointmentDays = Array.from(byDay.keys());
  const nextDay = appointmentDays.find((day) => day >= today);
  const month = displayMonth ?? (nextDay ?? today).slice(0, 7);
  const selectedDate = selectedDay?.startsWith(month) && byDay.has(selectedDay)
    ? selectedDay
    : nextDay?.startsWith(month) ? nextDay : appointmentDays.find((day) => day.startsWith(month));
  const visibleAppointments = selectedDate ? byDay.get(selectedDate) ?? [] : [];
  const title = monthLabel.format(new Date(`${month}-01T00:00:00Z`));
  const navigate = (offset: number) => {
    setDisplayMonth(shiftAppointmentMonth(month, offset));
    setSelectedDay(null);
  };

  return (
    <section id={id} aria-labelledby={`${id}-heading`} tabIndex={-1} className={`${styles.panel} min-w-0 scroll-mt-28 rounded-2xl p-3.5 sm:p-4 ${className}`}>
      <h2 id={`${id}-heading`} className="flex items-center gap-2.5 font-display text-base font-medium">
        <span className={`${styles.appointmentIcon} grid size-8 shrink-0 place-items-center rounded-lg`}>
          <CalendarClock className="size-4" aria-hidden="true" />
        </span>
        นัดหมายของฉัน
      </h2>

      <div className="mt-2 flex items-center justify-between gap-1">
        <button type="button" onClick={() => navigate(-1)} aria-label="เดือนก่อนหน้า" className={`${styles.calendarArrow} grid size-10 shrink-0 place-items-center rounded-lg`}>
          <ChevronLeft className="size-4" aria-hidden="true" />
        </button>
        <p className="text-center text-sm font-bold" aria-live="polite">{title}</p>
        <button type="button" onClick={() => navigate(1)} aria-label="เดือนถัดไป" className={`${styles.calendarArrow} grid size-10 shrink-0 place-items-center rounded-lg`}>
          <ChevronRight className="size-4" aria-hidden="true" />
        </button>
      </div>

      <table className="w-full table-fixed text-center text-xs" aria-label={`ปฏิทินนัดหมาย ${title}`}>
        <thead className={styles.muted}>
          <tr>{weekdays.map((day) => <th key={day} scope="col" className="py-1.5 font-medium">{day}</th>)}</tr>
        </thead>
        <tbody>
          {buildAppointmentMonthWeeks(month).map((week, index) => (
            <tr key={index}>
              {week.map((day, weekday) => {
                if (day === null) return <td key={weekday} className="h-8" />;
                const date = `${month}-${String(day).padStart(2, "0")}`;
                const count = byDay.get(date)?.length ?? 0;
                const current = date === today ? "date" : undefined;
                return (
                  <td key={weekday} className="h-8 p-px">
                    {count ? (
                      <button
                        type="button"
                        aria-label={`${dateLabel.format(new Date(`${date}T00:00:00Z`))} มีนัด ${count} รายการ`}
                        aria-current={current}
                        aria-pressed={selectedDate === date}
                        onClick={() => setSelectedDay(date)}
                        className={`${styles.calendarDate} ${styles.calendarEvent} relative inline-flex h-7 w-full max-w-8 items-center justify-center rounded-lg pb-1.5 font-bold tabular-nums`}
                      >
                        {day}
                        <span className="absolute bottom-[3px] size-1 rounded-full bg-current" aria-hidden="true" />
                      </button>
                    ) : (
                      <time dateTime={date} aria-current={current} className={`${styles.calendarDate} inline-flex h-7 w-full max-w-8 items-center justify-center rounded-lg tabular-nums`}>{day}</time>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>

      <div className="mt-2 border-t border-[var(--calendar-line)] pt-2.5" aria-live="polite">
        {selectedDate ? (
          <>
            <p className={`${styles.muted} text-xs font-semibold`}>{dateLabel.format(new Date(`${selectedDate}T00:00:00Z`))}</p>
            <ul aria-label="นัดหมายวันที่เลือก" tabIndex={0} className={`${styles.appointmentList} mt-1 max-h-56 divide-y divide-[var(--calendar-line)] overflow-y-auto overscroll-contain [scrollbar-width:thin]`}>
              {visibleAppointments.map((item) => {
                const appointment = item.kind === "mh" ? item.appointment : item.kind === "staff" ? item.meeting : item.request;
                if (!appointment.scheduledAt) return null;
                const provider = item.kind === "mh" ? item.appointment.providerName
                  : item.kind === "staff" ? "งานพัฒนานักศึกษา" : item.request.teacher.name;
                const location = item.kind === "mh" ? item.appointment.location?.trim()
                  : item.kind === "staff" ? item.meeting.location : resolveAppointmentLocation(item.request);
                const meetingUrl = getAppointmentMeetingUrl(location);
                const cancel = item.kind === "mh"
                  ? onCancelSpecialist && Date.parse(appointment.scheduledAt) > Date.now() ? () => onCancelSpecialist(item.appointment) : null
                  : item.kind === "consult" && onCancelConsultation && canStudentCancelConsultation(item.request)
                    ? () => onCancelConsultation(item.request) : null;
                return (
                  <li key={`${item.kind}-${appointment.id}`} className="grid grid-cols-[2.75rem_minmax(0,1fr)] items-start gap-2.5 py-2.5">
                    <time dateTime={appointment.scheduledAt} className={`${styles.muted} text-sm font-medium leading-5 tabular-nums`}>
                      {timeLabel.format(new Date(appointment.scheduledAt))}
                    </time>
                    <div className="min-w-0 self-center [overflow-wrap:anywhere]">
                      <p className="text-sm font-semibold leading-5">{provider}</p>
                      {meetingUrl ? (
                        <a href={meetingUrl} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center rounded-sm text-sm font-semibold text-blue-800 underline underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-800">
                          เข้าร่วมนัดออนไลน์<span className="sr-only">กับ {provider} (เปิดแท็บใหม่)</span>
                        </a>
                      ) : location ? <p className={`${styles.muted} mt-0.5 text-xs leading-5`}>{location}</p> : null}
                      {cancel ? (
                        <button
                          type="button"
                          onClick={cancel}
                          aria-label={`ยกเลิกนัดกับ ${provider}`}
                          className={`${UI_ACTION_DANGER_COMPACT} mt-2 min-h-11`}
                        >
                          ยกเลิกนัด
                        </button>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          </>
        ) : <p className={`${styles.muted} text-xs leading-5`}>เดือนนี้ไม่มีนัดหมายที่ยืนยันแล้ว</p>}
      </div>
      {selectedDate && detailsHref ? (
        <Link href={detailsHref} className={`${styles.detailsLink} inline-flex min-h-10 items-center rounded-md text-xs font-semibold hover:underline`}>
          ดูนัดหมายในหน้าที่ปรึกษา
        </Link>
      ) : null}
    </section>
  );
}
