"use client";

import { useState } from "react";
import { Activity, AlertTriangle, ArrowRightLeft, CalendarClock, CalendarDays, ClipboardList, MapPin, Mail, Phone, Users } from "lucide-react";
import { DashboardAlert } from "@/components/ui/dashboard-alert";
import { DashboardPanel } from "@/components/ui/dashboard-panel";
import { EmptyState } from "@/components/ui/empty-state";
import { MetricCard } from "@/components/ui/metric-card";
import { crisisContactText, crisisCountText } from "@/lib/crisis-contact";
import { describeFollowUpDue } from "@/lib/care-level";
import { formatQueueWait } from "@/lib/format-queue-wait";
import { stripSeedMarkers } from "@/lib/history-display";
import { formatThaiPhoneDisplay, phoneTelHref } from "@/lib/phone-display";
import { STATUS_BADGE_COMPACT, URGENT_BADGE_CLASS } from "@/lib/status-badge";
import { UI_ACTION_PRIMARY_COMPACT, UI_ACTION_SECONDARY_COMPACT, UI_PAGE_TITLE, UI_STATUS_ACTIVE, UI_STATUS_NEUTRAL, UI_STATUS_PENDING, UI_TEXT_LINK } from "@/lib/ui-classes";
import { getUnlistedAlerts } from "./case-appointments";
import { AppointmentRow } from "./cases-view";
import type {
  MentalHealthAlert,
  MentalHealthAppointment,
  MentalHealthAppointmentOutcome,
  MentalHealthCase,
  CrisisSignal,
  MentalHealthEmergencyCase,
  MentalHealthReferral,
  RiskClasses,
} from "./types";

type DashboardViewProps = {
  /** เคสที่ผู้ดูแลเดิมใช้งานระบบไม่ได้แล้ว */
  unattendedCaseCount: number;
  /** เคสที่ถึงหรือเลยกำหนดติดตาม */
  dueFollowUpCount: number;
  hospitalFollowUpCount: number;
  pendingReferrals: MentalHealthReferral[];
  activeCases: MentalHealthCase[];
  todayAppointments: MentalHealthAppointment[];
  awaitingAppointments: MentalHealthAppointment[];
  emergencyCases: MentalHealthEmergencyCase[];
  alerts: MentalHealthAlert[];
  crisisSignals: CrisisSignal[];
  onRecordCrisisContact: (signal: CrisisSignal) => void;
  today: string;
  busyEmergencyCaseId?: string | null;
  updatingAppointment: boolean;
  navigateTo: (view: "queue" | "cases", referralId?: string) => void;
  getAppointmentReferralId: (appointment: MentalHealthAppointment) => string | undefined;
  handleAcknowledgeAlert: (alertId: string) => void | Promise<void>;
  onUpdateEmergencyCase: (caseId: string, status: MentalHealthEmergencyCase["status"]) => void | Promise<void>;
  onUpdateAppointmentStatus: (appointment: MentalHealthAppointment, status: MentalHealthAppointmentOutcome) => void;
  getCaseStatusLabel: (item: MentalHealthCase) => string;
  formatThaiDateTime: (value: string) => string;
  getRiskClasses: (riskLevel: MentalHealthCase["riskLevel"] | MentalHealthReferral["student"]["riskLevel"]) => RiskClasses;
};

const ALERT_PREVIEW_COUNT = 4;
const rowButtonClass =
  "flex w-full items-start justify-between gap-3 rounded-xl bg-slate-50 px-4 py-3.5 text-left transition-colors hover:bg-slate-100";

const alertPriority: Record<MentalHealthAlert["priority"], { label: string; className: string }> = {
  CRITICAL: { label: "วิกฤต", className: URGENT_BADGE_CLASS },
  HIGH: { label: "สูง", className: URGENT_BADGE_CLASS },
  MEDIUM: { label: "ปานกลาง", className: UI_STATUS_PENDING },
  LOW: { label: "ทั่วไป", className: UI_STATUS_NEUTRAL },
};

function ContactLinks({ phone, guardianPhone, email }: { phone?: string | null; guardianPhone?: string | null; email?: string }) {
  const phones = [
    { label: "โทรหานักศึกษา", value: phone },
    { label: "โทรหาผู้ปกครอง", value: guardianPhone },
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
    <div className="mt-3 flex flex-wrap gap-2">
      {phones.map((entry) => (
        <a key={entry.label} href={phoneTelHref(entry.value) ?? undefined} className={UI_ACTION_SECONDARY_COMPACT}>
          <Phone className="size-3.5" aria-hidden="true" />
          {entry.label} {formatThaiPhoneDisplay(entry.value)}
        </a>
      ))}
    </div>
  );
}

/** หน้าหลักของผู้เชี่ยวชาญ เรียงงานตามความเร่งด่วน: คำขอด่วน ผลนัดที่ค้าง คิวและนัดวันนี้ แล้วจึงเคสที่ดูแล */
export function DashboardView({
  unattendedCaseCount,
  dueFollowUpCount,
  hospitalFollowUpCount,
  pendingReferrals,
  activeCases,
  todayAppointments,
  awaitingAppointments,
  emergencyCases,
  alerts,
  crisisSignals,
  onRecordCrisisContact,
  today,
  busyEmergencyCaseId = null,
  updatingAppointment,
  navigateTo,
  getAppointmentReferralId,
  handleAcknowledgeAlert,
  onUpdateEmergencyCase,
  onUpdateAppointmentStatus,
  getCaseStatusLabel,
  formatThaiDateTime,
  getRiskClasses,
}: DashboardViewProps) {
  const [showAllAlerts, setShowAllAlerts] = useState(false);
  const otherAlerts = getUnlistedAlerts(alerts, pendingReferrals);
  const visibleAlerts = showAllAlerts ? otherAlerts : otherAlerts.slice(0, ALERT_PREVIEW_COUNT);
  const scrollTo = (id: string) => document.getElementById(id)?.scrollIntoView({ block: "start" });

  return (
    <div className="space-y-6">
      <h1 className={UI_PAGE_TITLE}>งานของคุณ</h1>

      {crisisSignals.length > 0 ? (
        <DashboardPanel
          title={`ติดต่อโดยเร็ว (${crisisSignals.length})`}
          description="แชทเพื่อน AI พบข้อความที่อาจหมายถึงการทำร้ายตนเอง ระบบไม่เก็บข้อความแชท"
          icon={AlertTriangle}
        >
          <ul className="divide-y divide-slate-100">
            {crisisSignals.map((item) => (
              <li key={item.id} className="flex flex-wrap items-start gap-3 py-4 first:pt-0 last:pb-0">
                <div className="min-w-0 flex-[1_1_14rem]">
                  <p className="break-words text-sm font-semibold text-slate-900">{item.student.name}</p>
                  <p className="mt-1 text-xs text-slate-600">
                    {item.student.studentId || "ไม่ระบุรหัส"} · ปี {item.student.year ?? "-"}
                  </p>
                  <p className="mt-2 text-sm text-slate-800">{crisisCountText(item, formatThaiDateTime)}</p>
                  {item.contact?.outcome === "UNREACHABLE" ? (
                    <p className="mt-1 text-sm text-slate-800">{crisisContactText(item.contact, formatThaiDateTime)}</p>
                  ) : null}
                  {item.hasOpenCase ? (
                    <p className="mt-2 text-sm text-slate-700">
                      {item.caseOwnerName ? `มีเคสอยู่แล้ว ผู้ดูแลคือ ${item.caseOwnerName}` : "มีเคสอยู่ในคิวรอรับ"}
                    </p>
                  ) : null}
                  {item.acknowledgedBy.length > 0 ? (
                    <p className="mt-2 text-sm text-slate-700">{item.acknowledgedBy.join(", ")} รับทราบแล้ว</p>
                  ) : null}
                  <ContactLinks phone={item.student.phone} guardianPhone={item.student.guardianPhone} email={item.student.email} />
                </div>
                <button type="button" onClick={() => onRecordCrisisContact(item)} className={UI_ACTION_PRIMARY_COMPACT}>
                  บันทึกผลการติดต่อ
                </button>
              </li>
            ))}
          </ul>
        </DashboardPanel>
      ) : null}

      <div className={`grid gap-3 xl:gap-4 ${emergencyCases.length > 0 ? "grid-cols-2 xl:grid-cols-4" : "grid-cols-3"}`}>
        {/* ระบบไม่รับเรื่องใหม่ทางนี้แล้ว จึงแสดงเฉพาะเมื่อยังมีเรื่องเดิมค้างอยู่ */}
        {emergencyCases.length > 0 ? (
          <MetricCard
            tone="rose"
            icon={AlertTriangle}
            label="ขอความช่วยเหลือด่วน"
            value={emergencyCases.length}
            emphasized
            onClick={() => scrollTo("mh-sos")}
          />
        ) : null}
        <MetricCard
          tone="amber"
          icon={ClipboardList}
          label="นัดที่รอบันทึกผล"
          value={awaitingAppointments.length}
          onClick={awaitingAppointments.length > 0 ? () => scrollTo("mh-awaiting") : undefined}
        />
        <MetricCard
          tone="blue"
          icon={ArrowRightLeft}
          label="คิวรอรับเคส"
          value={pendingReferrals.length}
          onClick={() => navigateTo("queue")}
        />
        <MetricCard
          tone="emerald"
          icon={Users}
          label="เคสที่ดูแล"
          value={activeCases.length}
          onClick={() => navigateTo("cases")}
        />
      </div>

      {emergencyCases.length > 0 ? (
        <div id="mh-sos" className="scroll-mt-20">
          <DashboardPanel
            title="ขอความช่วยเหลือด่วน"
            description="รับเรื่องเพื่อดูรายละเอียดและเบอร์ติดต่อ หากฉุกเฉินนอกระบบให้แนะนำโทร 1323"
            icon={AlertTriangle}
          >
            <div className="divide-y divide-slate-100">
              {emergencyCases.map((item) => {
                const owned = !item.detailRestricted;
                return (
                  <div key={item.id} className="flex flex-wrap items-start gap-3 py-4 first:pt-0 last:pb-0">
                    <div className="min-w-0 flex-[1_1_14rem]">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="min-w-0 break-words text-sm font-semibold text-slate-900">{item.student.name}</p>
                        <span className={`${STATUS_BADGE_COMPACT} ${owned ? UI_STATUS_ACTIVE : URGENT_BADGE_CLASS}`}>
                          {owned ? "คุณกำลังดูแล" : "รอผู้รับเรื่อง"}
                        </span>
                        {owned ? null : (
                          <span className="text-xs font-semibold text-red-700">{formatQueueWait(item.openedAt)}</span>
                        )}
                      </div>
                      <p className="mt-1 text-xs text-slate-600">
                        {item.student.studentId || "ไม่ระบุรหัส"} · ปี {item.student.year} · {formatThaiDateTime(item.openedAt)}
                      </p>
                      {item.summary ? (
                        <p className="mt-2 text-sm text-slate-700">{stripSeedMarkers(item.summary) || item.summary}</p>
                      ) : null}
                      {owned ? <ContactLinks phone={item.contact?.phone} guardianPhone={item.contact?.guardianPhone} /> : null}
                    </div>
                    <button
                      type="button"
                      disabled={busyEmergencyCaseId === item.id}
                      onClick={() => void onUpdateEmergencyCase(item.id, owned ? "RESOLVED" : "IN_PROGRESS")}
                      className={UI_ACTION_PRIMARY_COMPACT}
                    >
                      {owned ? "ช่วยเหลือแล้ว ปิดเรื่อง" : "รับเรื่อง"}
                    </button>
                  </div>
                );
              })}
            </div>
          </DashboardPanel>
        </div>
      ) : null}

      {unattendedCaseCount > 0 ? (
        <DashboardAlert
          tone="red"
          icon={Users}
          title={`${unattendedCaseCount} เคสไม่มีผู้ดูแล`}
          description="ผู้ดูแลเดิมไม่อยู่ในทีมแล้ว"
          action={<button type="button" onClick={() => navigateTo("cases")} className={UI_ACTION_PRIMARY_COMPACT}>ไปรับช่วงเคส</button>}
        />
      ) : null}
      {dueFollowUpCount > 0 ? (
        <DashboardAlert
          tone="amber"
          icon={CalendarClock}
          title={`ถึงกำหนดติดตาม ${dueFollowUpCount} คน`}
          description="ติดต่อหรือนัดนักศึกษา แล้วบันทึกการติดตาม"
          action={<button type="button" onClick={() => navigateTo("cases")} className={UI_ACTION_PRIMARY_COMPACT}>ไปติดตามเคส</button>}
        />
      ) : null}
      {hospitalFollowUpCount > 0 ? (
        <DashboardAlert
          tone="amber"
          icon={ClipboardList}
          title={`รอผลจากโรงพยาบาล ${hospitalFollowUpCount} คน`}
          description="ติดต่อนักศึกษาหรือผู้ปกครอง แล้วบันทึกผล"
          action={<button type="button" onClick={() => navigateTo("cases")} className={UI_ACTION_SECONDARY_COMPACT}>ไปบันทึกผล</button>}
        />
      ) : null}

      {awaitingAppointments.length > 0 ? (
        <div id="mh-awaiting" className="scroll-mt-20">
          <DashboardPanel title="นัดที่รอบันทึกผล" icon={ClipboardList}>
            <ul className="max-h-96 divide-y divide-slate-100 overflow-y-auto">
              {awaitingAppointments.map((appointment) => {
                const referralId = getAppointmentReferralId(appointment);
                return (
                  <li key={appointment.id} className="py-4 first:pt-0 last:pb-0">
                    <AppointmentRow
                      title={appointment.studentName}
                      appointment={appointment}
                      today={today}
                      disabled={updatingAppointment}
                      onSelect={onUpdateAppointmentStatus}
                      onOpen={referralId ? () => navigateTo("cases", referralId) : undefined}
                    />
                  </li>
                );
              })}
            </ul>
          </DashboardPanel>
        </div>
      ) : null}

      <div className="grid gap-6 xl:grid-cols-2">
        <DashboardPanel
          title="คิวรอรับเคส"
          icon={ArrowRightLeft}
          action={pendingReferrals.length > 0 ? (
            <button type="button" onClick={() => navigateTo("queue")} className={UI_TEXT_LINK}>ดูทั้งหมด</button>
          ) : null}
        >
          {pendingReferrals.length > 0 ? (
            <div className="space-y-3">
              {pendingReferrals.slice(0, 3).map((item) => {
                const risk = getRiskClasses(item.student.riskLevel);
                return (
                  <button key={item.id} type="button" onClick={() => navigateTo("queue", item.id)} className={rowButtonClass}>
                    <span className="min-w-0">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-slate-900">{item.student.name}</span>
                        {item.isUrgent ? (
                          <span className={`${STATUS_BADGE_COMPACT} ${URGENT_BADGE_CLASS}`}>ด่วน</span>
                        ) : null}
                      </span>
                      <span className="mt-1 block text-xs text-slate-600">
                        {item.student.studentId || "ไม่ระบุรหัส"} · ปี {item.student.year} · ส่งต่อโดย {item.advisorName}
                      </span>
                      <span className="mt-2 line-clamp-2 text-sm text-slate-600">{stripSeedMarkers(item.reason) || item.reason}</span>
                    </span>
                    <span className={`${STATUS_BADGE_COMPACT} ${risk.badge}`}>{risk.label}</span>
                  </button>
                );
              })}
            </div>
          ) : (
            <EmptyState icon={ArrowRightLeft} title="ยังไม่มีคิวรอรับเคส" description="เคสที่ส่งต่อเข้ามาใหม่จะแสดงที่นี่" className="py-6" />
          )}
        </DashboardPanel>

        <DashboardPanel title={todayAppointments.length > 0 ? `นัดวันนี้ (${todayAppointments.length})` : "นัดวันนี้"} icon={CalendarDays}>
          {todayAppointments.length > 0 ? (
            <ul className="max-h-96 space-y-3 overflow-y-auto">
              {todayAppointments.map((item) => {
                const referralId = getAppointmentReferralId(item);
                const content = (
                  <span className="flex min-w-0 gap-4">
                    <span className="shrink-0 text-sm font-semibold tabular-nums text-[#0057A8]">
                      {item.time ? `${item.time} น.` : "ไม่ระบุเวลา"}
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold text-slate-900">{item.studentName}</span>
                      <span className="mt-1 flex items-center gap-1 text-xs text-slate-600 [overflow-wrap:anywhere]">
                        <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden />
                        {item.location || "ยังไม่ระบุสถานที่"}
                      </span>
                    </span>
                  </span>
                );
                return (
                  <li key={item.id}>
                    {referralId ? (
                      <button type="button" onClick={() => navigateTo("cases", referralId)} className={rowButtonClass}>{content}</button>
                    ) : (
                      <div className="rounded-xl bg-slate-50 px-4 py-3.5">{content}</div>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <EmptyState icon={CalendarDays} title="วันนี้ไม่มีนัด" description="นัดหมายใหม่ได้จากหน้าเคสที่ดูแล" className="py-6" />
          )}
        </DashboardPanel>
      </div>

      <div className={`grid items-start gap-6 ${otherAlerts.length > 0 ? "xl:grid-cols-2" : ""}`}>
        <DashboardPanel
          title="เคสที่ดูแล"
          icon={Users}
          action={activeCases.length > 0 ? (
            <button type="button" onClick={() => navigateTo("cases")} className={UI_TEXT_LINK}>ดูทั้งหมด</button>
          ) : null}
        >
          {activeCases.length > 0 ? (
            <div className="space-y-3">
              {activeCases.slice(0, 4).map((item) => {
                const risk = getRiskClasses(item.riskLevel);
                const followUp = describeFollowUpDue(item.followUpDueAt);
                return (
                  <button key={item.referralId} type="button" onClick={() => navigateTo("cases", item.referralId)} className={rowButtonClass}>
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold text-slate-900">{item.name}</span>
                      <span className="mt-1 block text-xs text-slate-600">
                        {item.maskedStudentId} · ปี {item.year} · {getCaseStatusLabel(item)}
                      </span>
                      {followUp?.due ? <span className="mt-1 block text-xs font-semibold text-amber-800">{followUp.text}</span> : null}
                    </span>
                    <span className={`${STATUS_BADGE_COMPACT} ${risk.badge}`}>{risk.label}</span>
                  </button>
                );
              })}
            </div>
          ) : (
            <EmptyState icon={Users} title="ยังไม่มีเคสที่ดูแล" description="เคสที่คุณรับจากคิวจะแสดงที่นี่" className="py-6" />
          )}
        </DashboardPanel>

        {otherAlerts.length > 0 ? (
          <DashboardPanel title={`การแจ้งเตือนอื่น (${otherAlerts.length})`} icon={Activity}>
            <div className="space-y-3">
              {visibleAlerts.map((item) => {
                const priority = alertPriority[item.priority];
                return (
                  <div key={item.id} className="flex flex-wrap items-start justify-between gap-3 rounded-xl bg-slate-50 px-4 py-3.5">
                    <div className="min-w-0 flex-[1_1_12rem]">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-semibold text-slate-900">{stripSeedMarkers(item.title) || item.title}</p>
                        <span className={`${STATUS_BADGE_COMPACT} ${priority.className}`}>{priority.label}</span>
                      </div>
                      <p className="mt-1 text-sm text-slate-600">{stripSeedMarkers(item.message) || item.message}</p>
                      <p className="mt-1 text-xs text-slate-600">{formatThaiDateTime(item.createdAt)}</p>
                    </div>
                    <button type="button" onClick={() => void handleAcknowledgeAlert(item.id)} className={UI_ACTION_SECONDARY_COMPACT}>
                      รับทราบ
                    </button>
                  </div>
                );
              })}
            </div>
            {otherAlerts.length > ALERT_PREVIEW_COUNT ? (
              <div className="mt-4 flex justify-center">
                <button
                  type="button"
                  aria-expanded={showAllAlerts}
                  onClick={() => setShowAllAlerts((value) => !value)}
                  className={UI_ACTION_SECONDARY_COMPACT}
                >
                  {showAllAlerts ? "แสดงน้อยลง" : `แสดงอีก ${otherAlerts.length - ALERT_PREVIEW_COUNT} รายการ`}
                </button>
              </div>
            ) : null}
          </DashboardPanel>
        ) : null}
      </div>
    </div>
  );
}
