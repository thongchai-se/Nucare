import { DashboardPanel } from "@/components/ui/dashboard-panel";
import { groupAgendaByDay } from "@/lib/advisor-today";
import { UI_TEXT_LINK } from "@/lib/ui-classes";
import type { UpcomingCalendarAppointment } from "./upcoming-week-calendar";

/** นัดที่ยืนยันแล้วใน 7 วัน แยกตามวัน */
export function UpcomingAgenda({ appointments, onOpenAll, openOf }: {
  appointments: UpcomingCalendarAppointment[];
  onOpenAll?: () => void;
  /** คืนคำสั่งเปิดเคสของนัด ไม่มีเมื่อเปิดไม่ได้ */
  openOf?: (appointmentId: string) => (() => void) | undefined;
}) {
  const days = groupAgendaByDay(appointments, new Date());
  return (
    <DashboardPanel
      title="นัดใน 7 วัน"
      action={onOpenAll ? <button type="button" onClick={onOpenAll} className={UI_TEXT_LINK}>ดูทั้งหมด</button> : null}
    >
      {days.length ? (
        <div className="space-y-5">
          {days.map((day) => (
            <section key={day.key}>
              <h4 className={`text-sm font-semibold ${day.isToday ? "text-[#0057A8]" : "text-slate-900"}`}>{day.label}</h4>
              <ul className="mt-2 space-y-3">
                {day.items.map(({ time, appointment }) => {
                  const open = openOf?.(appointment.id);
                  return (
                  <li key={appointment.id} className="grid grid-cols-[3.5rem_minmax(0,1fr)] gap-3">
                    <span className="text-sm font-semibold tabular-nums text-slate-900">{time}</span>
                    <div className="min-w-0">
                      {open
                        ? <button type="button" onClick={open} className="text-left text-sm font-medium text-slate-900 underline-offset-4 hover:underline">{appointment.studentName}</button>
                        : <p className="truncate text-sm font-medium text-slate-900">{appointment.studentName}</p>}
                      <p className="text-sm text-slate-600 [overflow-wrap:anywhere]">{appointment.location}</p>
                    </div>
                  </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      ) : <p className="text-sm text-slate-600">ยังไม่มีนัดที่ยืนยันแล้ว</p>}
    </DashboardPanel>
  );
}
