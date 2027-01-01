"use client";

import { useState } from "react";
import { Activity, AlertTriangle, ArrowRightLeft, CalendarClock, ClipboardList, Mail, Phone, Users, type LucideIcon } from "lucide-react";
import { NoticeDigest } from "@/components/notice-digest";
import { UpcomingAgenda } from "@/components/advisor/upcoming-agenda";
import { DashboardAlert } from "@/components/ui/dashboard-alert";
import { DashboardPanel } from "@/components/ui/dashboard-panel";
import { EmptyState } from "@/components/ui/empty-state";
import { WorkRow } from "@/components/ui/work-row";
import { WorkTabs } from "@/components/ui/work-tabs";
import { useNameOrYou } from "@/hooks/use-name-or-you";
import { studentLine } from "@/lib/student-id";
import { WorkspaceHeading } from "@/components/ui/workspace-heading";
import { crisisContactText, crisisCountText, urgentProgress } from "@/lib/crisis-contact";
import { describeFollowUpDue } from "@/lib/care-level";
import { formatQueueWait } from "@/lib/format-queue-wait";
import { stripSeedMarkers } from "@/lib/history-display";
import { formatThaiPhoneDisplay, phoneTelHref } from "@/lib/phone-display";
import { STATUS_BADGE_COMPACT, URGENT_BADGE_CLASS } from "@/lib/status-badge";
import { UI_ACTION_PRIMARY_COMPACT, UI_ACTION_SECONDARY_COMPACT, UI_STATUS_ACTIVE, UI_TEXT_LINK } from "@/lib/ui-classes";
import { formatAppointmentWhen, getUnlistedAlerts } from "./case-appointments";
import { OutcomeButtons } from "./cases-view";
import { hospitalActionLabel } from "./team-cases";
import type {
  MentalHealthAlert,
  MentalHealthAppointment,
  MentalHealthAppointmentOutcome,
  MentalHealthCase,
  CrisisSignal,
  HospitalFollowUp,
  MentalHealthEmergencyCase,
  MentalHealthReferral,
  RiskClasses,
  UrgentScreening,
} from "./types";

type DashboardViewProps = {
  /** เคสที่ผู้ดูแลเดิมใช้งานระบบไม่ได้แล้ว */
  unattendedCaseCount: number;
  /** เคสที่ถึงหรือเลยกำหนดติดตาม ไม่รวมเคสที่รอบันทึกผลนัดอยู่แล้ว */
  dueFollowUps: MentalHealthCase[];
  /** รอผล หรือไปถึงแล้วและถึงกำหนดติดตาม */
  hospitalFollowUps: HospitalFollowUp[];
  pendingReferrals: MentalHealthReferral[];
  /** นัดที่ยืนยันแล้วใน 7 วัน */
  weekAppointments: MentalHealthAppointment[];
  awaitingAppointments: MentalHealthAppointment[];
  emergencyCases: MentalHealthEmergencyCase[];
  alerts: MentalHealthAlert[];
  crisisSignals: CrisisSignal[];
  urgentScreenings: UrgentScreening[];
  onRecordCrisisContact: (signal: CrisisSignal) => void;
  onRecordScreeningContact: (item: UrgentScreening) => void;
  onOpenScreeningCase: (item: UrgentScreening) => void;
  onRecordHospital: (item: HospitalFollowUp) => void;
  today: string;
  busyEmergencyCaseId?: string | null;
  updatingAppointment: boolean;
  navigateTo: (view: "queue" | "cases", referralId?: string, tab?: "team") => void;
  getAppointmentReferralId: (appointment: MentalHealthAppointment) => string | undefined;
  handleAcknowledgeAlert: (alertId: string) => void | Promise<void>;
  onNoticesRead: () => void;
  onAcceptEmergency: (caseId: string) => void;
  /** เปิดเรื่องที่คุณรับแล้ว closing = เปิดมาเพื่อปิดเรื่อง */
  onOpenEmergency: (caseId: string, closing?: boolean) => void;
  onUpdateAppointmentStatus: (appointment: MentalHealthAppointment, status: MentalHealthAppointmentOutcome) => void;
  formatThaiDate: (value: string) => string;
  formatThaiDateTime: (value: string) => string;
  getRiskClasses: (riskLevel: MentalHealthCase["riskLevel"]) => RiskClasses;
};

const THAI_DATE = new Intl.DateTimeFormat("th-TH", { timeZone: "Asia/Bangkok", weekday: "long", day: "numeric", month: "long", year: "numeric" });

function ContactLinks({ phone, guardianPhone, email }: { phone?: string | null; guardianPhone?: string | null; email?: string | null }) {
  const phones = [
    { label: "นักศึกษา", value: phone },
    { label: "ผู้ปกครอง", value: guardianPhone },
  ].filter((entry) => phoneTelHref(entry.value));
  if (!phones.length) {
    return (
      <div className="mt-2 text-sm text-slate-600">
        <p>ไม่มีเบอร์ติดต่อในระบบ</p>
        {email ? (
          <a href={`mailto:${email}`} className={`${UI_ACTION_SECONDARY_COMPACT} mt-2 max-w-full`}>
            <Mail className="size-3.5 shrink-0" aria-hidden="true" />
            <span className="min-w-0 break-all">{email}</span>
          </a>
        ) : null}
      </div>
    );
  }
  return (
    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
      {phones.map((entry) => (
        <a key={entry.label} href={phoneTelHref(entry.value) ?? undefined} className="inline-flex min-h-6 items-center gap-1.5 text-xs font-semibold text-[#0057A8] hover:underline">
          <Phone className="size-3.5" aria-hidden="true" />
          {entry.label} {formatThaiPhoneDisplay(entry.value)}
        </a>
      ))}
    </div>
  );
}

type TabId = "urgent" | "outcome" | "due" | "queue";

/** เรียงตามลำดับที่ควรทำ */
const TABS: { id: TabId; label: string; hint: string; icon: LucideIcon; tone: string }[] = [
  { id: "urgent", label: "ต้องช่วยด่วน", hint: "ติดต่อนักศึกษาก่อนทำงานอื่น ถ้าอันตรายต่อชีวิตให้โทร 1669", icon: AlertTriangle, tone: "bg-rose-600" },
  { id: "outcome", label: "รอบันทึกผล", hint: "นัดที่ผ่านไปแล้ว และนักศึกษาที่ส่งไปโรงพยาบาล", icon: ClipboardList, tone: "bg-amber-700" },
  { id: "due", label: "ถึงกำหนดติดตาม", hint: "ติดต่อหรือนัดนักศึกษา แล้วบันทึกการดูแล", icon: CalendarClock, tone: "bg-amber-700" },
  { id: "queue", label: "รอรับเคส", hint: "อ่านเหตุผลก่อน แล้วกดรับเคสที่คุณจะดูแล", icon: ArrowRightLeft, tone: "bg-[#0057A8]" },
];
const QUEUE_ROWS = 5;

/** หน้าแรกของผู้เชี่ยวชาญ งานที่ต้องทำอยู่ในรายการเดียวแบ่งตามสิ่งที่ต้องทำ นัดและการแจ้งเตือนเป็นข้อมูลประกอบ */
export function DashboardView({
  unattendedCaseCount, dueFollowUps, hospitalFollowUps, pendingReferrals, weekAppointments, awaitingAppointments, emergencyCases, alerts, crisisSignals, urgentScreenings,
  onRecordCrisisContact, onRecordScreeningContact, onOpenScreeningCase, onRecordHospital, today, busyEmergencyCaseId = null, updatingAppointment, navigateTo, getAppointmentReferralId,
  handleAcknowledgeAlert, onNoticesRead, onAcceptEmergency, onOpenEmergency, onUpdateAppointmentStatus, formatThaiDate, formatThaiDateTime, getRiskClasses,
}: DashboardViewProps) {
  const nameOrYou = useNameOrYou();
  const [picked, setPicked] = useState<TabId | null>(null);
  const otherAlerts = getUnlistedAlerts(alerts, pendingReferrals);
  const isRiskAlert = ({ type }: MentalHealthAlert) => type === "HIGH_RISK_SCREENING";
  const riskAlerts = otherAlerts.filter(isRiskAlert);
  const notices = otherAlerts.filter((item) => !isRiskAlert(item));
  const waitingHospital = hospitalFollowUps.filter(({ arrived }) => !arrived);
  const dueHospital = hospitalFollowUps.filter(({ arrived }) => arrived);
  const counts: Record<TabId, number> = {
    urgent: crisisSignals.length + urgentScreenings.length + emergencyCases.length,
    outcome: awaitingAppointments.length + waitingHospital.length,
    due: dueFollowUps.length + dueHospital.length,
    queue: pendingReferrals.length,
  };
  // ทำกลุ่มที่เลือกหมดแล้ว เลื่อนไปกลุ่มถัดไปที่ยังมีงาน
  const active = picked && counts[picked] ? picked : TABS.find(({ id }) => counts[id])?.id ?? null;
  const activeTab = TABS.find(({ id }) => id === active);

  return (
    <div className="space-y-6">
      <WorkspaceHeading title="งานวันนี้" description={THAI_DATE.format(new Date(`${today}T05:00:00Z`))} />
      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_20.5rem]">
        <div className="min-w-0 space-y-4">
          <WorkTabs tabs={TABS.map((tab) => ({ ...tab, count: counts[tab.id] }))} active={active} unit="เรื่อง" label="งานของคุณ" idPrefix="mh" onSelect={setPicked} />

          {unattendedCaseCount > 0 ? (
            <DashboardAlert
              tone="red"
              icon={Users}
              title={`${unattendedCaseCount} เคสไม่มีผู้ดูแล`}
              description="ผู้ดูแลเดิมไม่อยู่ในทีมแล้ว"
              action={<button type="button" onClick={() => navigateTo("cases", undefined, "team")} className={UI_ACTION_PRIMARY_COMPACT}>ไปรับช่วงเคส</button>}
            />
          ) : null}

          {activeTab ? (
            <div role="tabpanel" id="mh-panel" aria-labelledby={`mh-tab-${activeTab.id}`}>
              <DashboardPanel title={activeTab.label} description={activeTab.hint} flush>
                <ul className="divide-y divide-slate-100">
                  {active === "urgent" ? <>
                    {/* เรื่องที่รับไว้แล้วขึ้นก่อน ให้ทำต่อจนจบก่อนรับเรื่องใหม่ */}
                    {emergencyCases.filter(({ detailRestricted }) => !detailRestricted).map((item) => (
                      <WorkRow
                        key={item.id} name={item.student.name} onOpen={() => onOpenEmergency(item.id)} code={studentLine(item.student.studentId, item.student.year)}
                        badges={<span className={`${STATUS_BADGE_COMPACT} ${UI_STATUS_ACTIVE}`}>คุณกำลังดูแล</span>}
                        text={item.summary ? stripSeedMarkers(item.summary) || item.summary : "ขอความช่วยเหลือด่วน"} meta={formatThaiDateTime(item.openedAt)}
                        actions={<>
                          <button type="button" disabled={Boolean(busyEmergencyCaseId)} onClick={() => onOpenEmergency(item.id, true)} className={UI_ACTION_SECONDARY_COMPACT}>ช่วยเหลือแล้ว ปิดเรื่อง</button>
                          <button type="button" onClick={() => onOpenEmergency(item.id)} className={UI_ACTION_PRIMARY_COMPACT}>ดูวิธีช่วย</button>
                        </>}
                      >
                        <ContactLinks phone={item.contact?.phone} guardianPhone={item.contact?.guardianPhone} email={item.contact?.email} />
                      </WorkRow>
                    ))}
                    {crisisSignals.map((item) => (
                      <WorkRow
                        key={item.id} name={item.student.name} code={studentLine(item.student.studentId, item.student.year)}
                        badges={<span className={`${STATUS_BADGE_COMPACT} ${URGENT_BADGE_CLASS}`}>ติดต่อโดยเร็ว</span>}
                        text={`แชท AI ${crisisCountText(item, formatThaiDateTime)}`}
                        meta={[
                          item.contact?.outcome === "UNREACHABLE" ? crisisContactText(item.contact, formatThaiDateTime, nameOrYou) : "",
                          ...urgentProgress(item, nameOrYou),
                        ].filter(Boolean).join(" · ")}
                        actions={<button type="button" onClick={() => onRecordCrisisContact(item)} className={UI_ACTION_PRIMARY_COMPACT}>บันทึกผลการติดต่อ</button>}
                      >
                        <ContactLinks phone={item.student.phone} guardianPhone={item.student.guardianPhone} email={item.student.email} />
                      </WorkRow>
                    ))}
                    {urgentScreenings.map((item) => (
                      <WorkRow
                        key={item.responseId} name={item.student.name} code={studentLine(item.student.studentId, item.student.year)}
                        badges={<span className={`${STATUS_BADGE_COMPACT} ${URGENT_BADGE_CLASS}`}>ติดต่อโดยเร็ว</span>}
                        text="คำตอบในแบบประเมินบอกว่าอาจทำร้ายตนเอง"
                        meta={[formatThaiDateTime(item.createdAt), ...urgentProgress(item, nameOrYou)].join(" · ")}
                        actions={<>
                          {item.hasOpenCase ? null : <button type="button" onClick={() => onOpenScreeningCase(item)} className={UI_ACTION_SECONDARY_COMPACT}>เปิดเคส</button>}
                          <button type="button" onClick={() => onRecordScreeningContact(item)} className={UI_ACTION_PRIMARY_COMPACT}>บันทึกการติดต่อ</button>
                        </>}
                      >
                        <ContactLinks phone={item.student.phone} guardianPhone={item.student.guardianPhone} email={item.student.email} />
                      </WorkRow>
                    ))}
                    {emergencyCases.filter(({ detailRestricted }) => detailRestricted).map((item) => (
                      <WorkRow
                        key={item.id} name={item.student.name} code={studentLine(item.student.studentId, item.student.year)}
                        badges={<span className={`${STATUS_BADGE_COMPACT} ${URGENT_BADGE_CLASS}`}>รอผู้รับเรื่อง</span>}
                        text="ขอความช่วยเหลือด่วน"
                        meta={<>{formatThaiDateTime(item.openedAt)} · <span className="font-semibold text-red-700">{formatQueueWait(item.openedAt)}</span></>}
                        actions={(
                          <button type="button" disabled={Boolean(busyEmergencyCaseId)} onClick={() => onAcceptEmergency(item.id)} className={UI_ACTION_PRIMARY_COMPACT}>
                            {busyEmergencyCaseId === item.id ? "กำลังรับเรื่อง" : "รับเรื่อง"}
                          </button>
                        )}
                      />
                    ))}
                  </> : null}
                  {active === "outcome" ? <>
                    {awaitingAppointments.map((appointment) => {
                      const referralId = getAppointmentReferralId(appointment);
                      return (
                        <WorkRow
                          key={appointment.id} name={appointment.studentName} onOpen={referralId ? () => navigateTo("cases", referralId) : undefined}
                          text="นักศึกษามาตามนัดหรือไม่" meta={`${formatAppointmentWhen(appointment)} · ${appointment.location || "ยังไม่ระบุสถานที่"}`}
                          actions={<OutcomeButtons appointment={appointment} today={today} disabled={updatingAppointment} onSelect={onUpdateAppointmentStatus} />}
                        />
                      );
                    })}
                    {waitingHospital.map((item) => (
                      <WorkRow
                        key={item.referralId} name={item.studentName} code={studentLine(item.studentCode, item.year)}
                        text="ไปโรงพยาบาลแล้วหรือยัง" meta={`ส่งต่อ ${formatThaiDate(item.hospitalReferredAt)}${item.latest ? ` · ${item.latest}` : ""}`}
                        actions={<button type="button" onClick={() => onRecordHospital(item)} className={UI_ACTION_PRIMARY_COMPACT}>บันทึกผล</button>}
                      >
                        <ContactLinks phone={item.phone} guardianPhone={item.guardianPhone} />
                      </WorkRow>
                    ))}
                  </> : null}
                  {active === "due" ? dueHospital.map((item) => (
                    <WorkRow
                      key={item.referralId} name={item.studentName} code={studentLine(item.studentCode, item.year)}
                      text="ติดตามหลังไปโรงพยาบาล" meta={<span className="font-semibold text-red-700">{describeFollowUpDue(item.dueAt)?.text}</span>}
                      actions={<button type="button" onClick={() => onRecordHospital(item)} className={UI_ACTION_PRIMARY_COMPACT}>{hospitalActionLabel(item)}</button>}
                    >
                      <ContactLinks phone={item.phone} guardianPhone={item.guardianPhone} />
                    </WorkRow>
                  )) : null}
                  {active === "due" ? dueFollowUps.map((item) => (
                    <WorkRow
                      key={item.referralId} name={item.name} onOpen={() => navigateTo("cases", item.referralId)} code={studentLine(item.maskedStudentId, item.year)}
                      text={stripSeedMarkers(item.reason) || item.reason}
                      meta={<span className="font-semibold text-red-700">{describeFollowUpDue(item.followUpDueAt)?.text}</span>}
                      actions={<button type="button" onClick={() => navigateTo("cases", item.referralId)} className={UI_ACTION_PRIMARY_COMPACT}>เปิดเคส</button>}
                    />
                  )) : null}
                  {active === "queue" ? pendingReferrals.slice(0, QUEUE_ROWS).map((item) => {
                    const risk = getRiskClasses(item.student.riskLevel);
                    return (
                      <WorkRow
                        key={item.id} name={item.student.name} onOpen={() => navigateTo("queue", item.id)} code={studentLine(item.student.studentId, item.student.year)}
                        badges={<>
                          {item.isUrgent ? <span className={`${STATUS_BADGE_COMPACT} ${URGENT_BADGE_CLASS}`}>ด่วน</span> : null}
                          <span className={`${STATUS_BADGE_COMPACT} ${risk.badge}`}>{risk.label}</span>
                        </>}
                        text={stripSeedMarkers(item.reason) || item.reason} meta={formatQueueWait(item.createdAt)}
                        actions={<button type="button" onClick={() => navigateTo("queue", item.id)} className={UI_ACTION_PRIMARY_COMPACT}>อ่านและรับเคส</button>}
                      />
                    );
                  }) : null}
                </ul>
                {active === "queue" && pendingReferrals.length > QUEUE_ROWS ? (
                  <button type="button" onClick={() => navigateTo("queue")} className={`${UI_TEXT_LINK} min-h-12 w-full border-t border-slate-100`}>
                    ดูคิวทั้งหมด {pendingReferrals.length.toLocaleString("th-TH")} เรื่อง
                  </button>
                ) : null}
              </DashboardPanel>
            </div>
          ) : (
            <DashboardPanel>
              <EmptyState icon={ClipboardList} title="ไม่มีงานค้าง" description="เคสใหม่ นัดที่ผ่านไป และกำหนดติดตามจะแสดงที่นี่" />
            </DashboardPanel>
          )}
        </div>

        <div className="grid min-w-0 items-start gap-6 md:grid-cols-2 xl:grid-cols-1">
          <UpcomingAgenda
            appointments={weekAppointments.map(({ id, studentName, location, date, time }) => ({
              id, studentName, topic: "", location: location || "ยังไม่ระบุสถานที่", scheduledAt: `${date}T${time || "00:00"}:00+07:00`, scheduledAtLabel: "",
            }))}
            openOf={(id) => {
              const appointment = weekAppointments.find((item) => item.id === id);
              const referralId = appointment && getAppointmentReferralId(appointment);
              return referralId ? () => navigateTo("cases", referralId) : undefined;
            }}
          />
          {riskAlerts.length ? (
            <DashboardPanel title="ผลประเมินใหม่ของเคสที่คุณดูแล" icon={Activity}>
              <ul className="space-y-3">
                {riskAlerts.map((item) => (
                  <li key={item.id} className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0 flex-[1_1_10rem] text-sm [overflow-wrap:anywhere]">
                      <p className="font-semibold text-slate-900">{item.studentName ?? item.title}</p>
                      <p className="mt-0.5 text-slate-700">ผลเสี่ยงสูง · {formatThaiDateTime(item.createdAt)}</p>
                    </div>
                    <button type="button" aria-label={`รับทราบผลของ ${item.studentName ?? "นักศึกษา"}`} onClick={() => void handleAcknowledgeAlert(item.id)} className={UI_ACTION_SECONDARY_COMPACT}>รับทราบ</button>
                  </li>
                ))}
              </ul>
            </DashboardPanel>
          ) : null}
          <NoticeDigest items={notices} onRead={onNoticesRead} />
        </div>
      </div>
    </div>
  );
}
