"use client";

import { Plus } from "lucide-react";
import { WaitingConsultationNotice } from "@/components/staff-consultation/waiting-consultation-notice";
import { WorkspaceHeading } from "@/components/ui/workspace-heading";
import { DashboardPanel } from "@/components/ui/dashboard-panel";
import { groupAgendaByDay } from "@/lib/advisor-today";
import type { ConversationOrigin } from "@/lib/conversation-matters";
import type { LearningIssue } from "@/lib/learning-issues";
import { UI_BUTTON_PRIMARY, UI_TEXT_LINK } from "@/lib/ui-classes";
import { TodayWorkList } from "./today-work-list";
import type { AdvisorAlertItem, AdvisorConsultationRequestItem, AdvisorStudent } from "./types";
import { UpcomingAgenda } from "./upcoming-agenda";
import type { UpcomingCalendarAppointment } from "./upcoming-week-calendar";

const REFERRAL_NEWS_ROWS = 5;
const THAI_DATE = new Intl.DateTimeFormat("th-TH", { timeZone: "Asia/Bangkok", weekday: "long", day: "numeric", month: "long" });

type DashboardViewProps = {
  students: AdvisorStudent[];
  /** เรื่องจากงานพัฒนานักศึกษาที่รอตอบ */
  waitingConsultations: number;
  incomingAlerts: AdvisorAlertItem[];
  consultationRequests: AdvisorConsultationRequestItem[];
  learningIssues: LearningIssue[];
  onOpenLearningIssue: (issueId: string) => void;
  upcomingAppointments: UpcomingCalendarAppointment[];
  updatingAlertId: string | null;
  /** ข่าวการส่งต่อที่ยังไม่ได้อ่าน */
  referralNews: { id: string; title: string }[];
  onNavigate: (view: "consultations" | "referrals" | "development", options?: { tab?: "scheduled" }) => void;
  onScheduleConsultation: (requestId: string) => void;
  onOpenStudent: (studentId: string) => void;
  onAcknowledgeAlert: (alertId: string) => void;
  onRecordContact: (studentId: string) => void;
  onRecordConversation: (student: { id: string; name: string }, origin?: ConversationOrigin) => void;
  reviewsVersion: number;
  onReviewsChanged: () => void;
  onReport: () => void;
};

/** หน้าหลักที่ปรึกษา งานที่ต้องทำอยู่ในรายการเดียว นัดและความคืบหน้าส่งต่อเป็นข้อมูลประกอบ */
export function DashboardView({
  students, waitingConsultations, incomingAlerts, consultationRequests, learningIssues, upcomingAppointments, updatingAlertId, referralNews,
  onNavigate, onScheduleConsultation, onOpenLearningIssue, onOpenStudent, onAcknowledgeAlert, onRecordContact, onRecordConversation, reviewsVersion, onReviewsChanged, onReport,
}: DashboardViewProps) {
  const now = new Date();
  const today = groupAgendaByDay(upcomingAppointments, now).find(({ isToday }) => isToday);
  const description = `${THAI_DATE.format(now)} · ${today
    ? `มีนัด ${today.items.map(({ time, appointment }) => `${time} ${appointment.studentName}`).join(", ")}`
    : "วันนี้ไม่มีนัด"}`;
  return (
    <div className="space-y-6">
      <WorkspaceHeading
        title="งานวันนี้" description={description}
        // จอกว้างมีปุ่มนี้ในแถบเมนูแล้ว
        actions={<button type="button" onClick={onReport} className={`${UI_BUTTON_PRIMARY} min-h-11 lg:hidden`}><Plus className="size-4 shrink-0" aria-hidden /> แจ้งเรื่องนักศึกษา</button>}
      />
      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_20.5rem]">
        <div className="min-w-0 space-y-4">
          <WaitingConsultationNotice side="TEACHER" waiting={waitingConsultations} onOpen={() => onNavigate("development")} />
          <TodayWorkList
            students={students}
            alerts={incomingAlerts}
            consultations={consultationRequests}
            learningIssues={learningIssues}
            onOpenLearningIssue={onOpenLearningIssue}
            updatingAlertId={updatingAlertId}
            onOpenStudent={onOpenStudent}
            onAcknowledgeAlert={onAcknowledgeAlert}
            onRecordContact={onRecordContact}
            onRecordConversation={onRecordConversation}
            reviewsVersion={reviewsVersion}
            onScheduleConsultation={onScheduleConsultation}
            onReviewsChanged={onReviewsChanged}
          />
        </div>
        <div className="grid min-w-0 items-start gap-6 md:grid-cols-2 xl:grid-cols-1">
          <UpcomingAgenda appointments={upcomingAppointments} onOpenAll={() => onNavigate("consultations", { tab: "scheduled" })} />
          {referralNews.length ? (
            <DashboardPanel title={`ข่าวการส่งต่อ ${referralNews.length.toLocaleString("th-TH")} เรื่อง`} action={<button type="button" onClick={() => onNavigate("referrals")} className={UI_TEXT_LINK}>เปิดดู</button>}>
              <ul className="space-y-3">
                {referralNews.slice(0, REFERRAL_NEWS_ROWS).map(({ id, title }) => (
                  <li key={id} className="text-sm text-slate-900 [overflow-wrap:anywhere]">{title}</li>
                ))}
              </ul>
            </DashboardPanel>
          ) : null}
        </div>
      </div>
    </div>
  );
}
