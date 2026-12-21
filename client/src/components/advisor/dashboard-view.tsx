"use client";

import { AlertCircle, ShieldCheck, Users } from "lucide-react";
import { DashboardAlert } from "@/components/ui/dashboard-alert";
import { DashboardPanel } from "@/components/ui/dashboard-panel";
import { EmptyState } from "@/components/ui/empty-state";
import { ReferralUpdates } from "@/components/referral-updates";
import { ScreeningReviewQueue } from "@/components/screening-review/screening-review-queue";
import { STATUS_BADGE_COMPACT } from "@/lib/status-badge";
import { UI_ACTION_PRIMARY_COMPACT, UI_ACTION_SECONDARY_COMPACT, UI_CARD, UI_TEXT_LINK } from "@/lib/ui-classes";
import type { UpcomingCalendarAppointment } from "./upcoming-week-calendar";
import { UpcomingWeekTimeline } from "./upcoming-week-timeline";
import type { AdvisorStudent, RiskMeta, StudentRiskLevel } from "./types";

type DashboardNavigateView = "advisees" | "consultations" | "referrals" | "academic" | "observations";

type UpcomingAppointmentPreview = UpcomingCalendarAppointment;

type DashboardViewProps = {
  studentsCount: number;
  highRiskStudents: AdvisorStudent[];
  /** แชท AI พบข้อความอันตรายและยังไม่ได้รับเรื่อง */
  crisisStudents: AdvisorStudent[];
  pendingReferralsCount: number;
  pendingConsultationCount: number;
  /** จำนวนเดียวกับป้ายเมนูคำขอปรึกษา: รอรับ + รอนัด + รอบันทึกผล */
  actionableConsultationCount: number;
  awaitingAppointmentCount: number;
  upcomingAppointmentCount: number;
  upcomingAppointments: UpcomingAppointmentPreview[];
  pendingSignalsCount: number;
  latestUpdatedStudents: AdvisorStudent[];
  riskMeta: Record<StudentRiskLevel, RiskMeta>;
  formatAssessmentSummary: (student: AdvisorStudent) => string;
  onNavigate: (
    view: DashboardNavigateView,
    options?: { tab?: "pending" | "accepted" | "scheduled" | "closed" }
  ) => void;
  onOpenStudent: (studentId: string) => void;
  onOpenSoap: (student: AdvisorStudent) => void;
};

type WorkItem = {
  key: string;
  label: string;
  detail: string;
  count: number;
  /** สีตัวเลขเมื่อมีงานค้าง: เรื่องที่ควรตอบเร็วใช้สีอำพัน */
  tone: "primary" | "attention";
  onClick: () => void;
};

const WORK_COUNT_CLASS: Record<WorkItem["tone"], string> = {
  primary: "text-[#0057A8]",
  attention: "text-amber-700",
};

/** หน้าหลักที่ปรึกษา: งานที่รอ → นักศึกษาที่ควรดูก่อน + ตารางนัด → แจ้งเตือนและผลคัดกรอง แต่ละตัวเลขแสดงครั้งเดียว */
export function DashboardView(props: DashboardViewProps) {
  const {
    studentsCount,
    highRiskStudents,
    crisisStudents,
    pendingReferralsCount,
    pendingConsultationCount,
    actionableConsultationCount,
    awaitingAppointmentCount,
    upcomingAppointmentCount,
    upcomingAppointments,
    pendingSignalsCount,
    latestUpdatedStudents,
    riskMeta,
    formatAssessmentSummary,
    onNavigate,
    onOpenStudent,
    onOpenSoap,
  } = props;

  const hasHighRisk = highRiskStudents.length > 0;
  const priorityStudents = (hasHighRisk ? highRiskStudents : latestUpdatedStudents).slice(0, 5);

  const consultationDetail = [
    pendingConsultationCount > 0 ? `รอรับ ${pendingConsultationCount}` : null,
    awaitingAppointmentCount > 0 ? `รอนัด ${awaitingAppointmentCount}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const workItems: WorkItem[] = [
    {
      key: "consultations",
      label: "คำขอปรึกษา",
      detail: consultationDetail || "ไม่มีคำขอค้าง",
      count: actionableConsultationCount,
      tone: "primary",
      onClick: () => onNavigate("consultations"),
    },
    {
      key: "signals",
      label: "สัญญาณเข้า",
      detail: pendingSignalsCount > 0 ? "ข้อสังเกตและคำขอให้ติดตาม" : "ไม่มีเรื่องใหม่",
      count: pendingSignalsCount,
      tone: "attention",
      onClick: () => onNavigate("academic"),
    },
    {
      key: "referrals",
      label: "ส่งต่อรอรับเคส",
      detail: pendingReferralsCount > 0 ? "ทีมปลายทางยังไม่รับ" : "ทุกเคสมีผู้รับแล้ว",
      count: pendingReferralsCount,
      tone: "attention",
      onClick: () => onNavigate("referrals"),
    },
    {
      key: "upcoming",
      label: "นัดใน 7 วัน",
      detail: upcomingAppointmentCount > 0 ? "ยืนยันแล้ว" : "ยังไม่มีนัด",
      count: upcomingAppointmentCount,
      tone: "primary",
      onClick: () => onNavigate("consultations", { tab: "scheduled" }),
    },
  ];

  return (
    <div className="space-y-6">
      {crisisStudents.length > 0 ? (
        <DashboardAlert
          tone="red"
          icon={AlertCircle}
          title={`ติดต่อโดยเร็ว: ${crisisStudents.map(({ name }) => name).join(", ")}`}
          description="แชทเพื่อน AI พบข้อความที่อาจหมายถึงการทำร้ายตนเอง"
          action={
            <button type="button" onClick={() => onNavigate("academic")} className={UI_ACTION_PRIMARY_COMPACT}>
              ดูและรับเรื่อง
            </button>
          }
        />
      ) : null}

      <section className={UI_CARD} aria-labelledby="advisor-work-heading">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-5 pt-5 sm:px-6">
          <h2 id="advisor-work-heading" className="text-lg font-semibold text-slate-900">
            งานที่รอคุณ
          </h2>
          <p className="text-sm text-slate-500">นักศึกษาในที่ปรึกษา {studentsCount.toLocaleString("th-TH")} คน</p>
        </div>
        <div className="mt-4 grid grid-cols-2 border-t border-slate-100 lg:grid-cols-4">
          {workItems.map((item, index) => (
            <button
              key={item.key}
              type="button"
              onClick={item.onClick}
              className={`flex min-h-[7.5rem] flex-col items-start px-5 py-4 text-left transition-colors hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-800 sm:px-6 ${
                index % 2 === 1 ? "border-l border-slate-100" : ""
              } ${index >= 2 ? "border-t border-slate-100 lg:border-t-0" : ""} ${
                index === 2 ? "lg:border-l" : ""
              }`}
            >
              <span className="text-sm font-medium text-slate-600">{item.label}</span>
              <span
                className={`mt-2 text-3xl font-semibold tabular-nums tracking-tight ${
                  item.count > 0 ? WORK_COUNT_CLASS[item.tone] : "text-slate-300"
                }`}
              >
                {item.count.toLocaleString("th-TH")}
              </span>
              <span className="mt-1 text-xs leading-5 text-slate-500">{item.detail}</span>
            </button>
          ))}
        </div>
      </section>

      <div className="grid items-start gap-6 xl:grid-cols-5">
        <div className="space-y-6 xl:col-span-3">
          <DashboardPanel
            title={hasHighRisk ? "นักศึกษาที่ควรดูก่อน" : "อัปเดตล่าสุด"}
            description={
              hasHighRisk
                ? `เสี่ยงสูง ${highRiskStudents.length.toLocaleString("th-TH")} คน`
                : "นักศึกษาที่มีข้อมูลใหม่ล่าสุด"
            }
            action={
              <button type="button" onClick={() => onNavigate("advisees")} className={UI_TEXT_LINK}>
                เปิดรายชื่อ
              </button>
            }
            bodyClassName="px-2 py-2 sm:px-3"
          >
            {priorityStudents.length > 0 ? (
              <ul className="divide-y divide-slate-100">
                {priorityStudents.map((student) => {
                  const meta = riskMeta[student.riskLevel];
                  return (
                    <li key={student.id} className="flex flex-col gap-3 px-3 py-3.5 sm:flex-row sm:items-center">
                      <button
                        type="button"
                        onClick={() => onOpenStudent(student.id)}
                        className="group flex min-w-0 flex-1 items-center gap-3 rounded-lg text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-800"
                      >
                        <span
                          aria-hidden
                          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#278ACA]/15 text-sm font-semibold text-[#0057A8]"
                        >
                          {student.image}
                        </span>
                        <span className="min-w-0">
                          <span className="flex flex-wrap items-center gap-2">
                            <span className="truncate text-sm font-semibold text-slate-900 group-hover:underline">
                              {student.name}
                            </span>
                            <span className={`${STATUS_BADGE_COMPACT} ${meta.badgeClassName}`}>{meta.label}</span>
                          </span>
                          <span className="mt-0.5 block text-xs text-slate-500">{formatAssessmentSummary(student)}</span>
                        </span>
                      </button>
                      <div className="flex shrink-0 gap-2">
                        <button
                          type="button"
                          onClick={() => onOpenSoap(student)}
                          className={`${UI_ACTION_SECONDARY_COMPACT} flex-1 sm:flex-none`}
                        >
                          บันทึกดูแล
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenStudent(student.id)}
                          className={`${UI_ACTION_PRIMARY_COMPACT} flex-1 sm:flex-none`}
                        >
                          เปิด
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <EmptyState
                icon={Users}
                title="ยังไม่มีนักศึกษาที่ต้องดูก่อน"
                description="เมื่อมีผลประเมินหรือข้อมูลใหม่ จะแสดงที่นี่"
                className="py-6"
              />
            )}
          </DashboardPanel>
          <ScreeningReviewQueue basePath="/api/advisor/screening-reviews" viewer="advisor" />
        </div>

        <div className="space-y-6 xl:col-span-2">
          <DashboardPanel>
            <UpcomingWeekTimeline
              appointments={upcomingAppointments}
              onOpenAll={() => onNavigate("consultations", { tab: "scheduled" })}
            />
          </DashboardPanel>
          <ReferralUpdates onOpenReferrals={() => onNavigate("referrals")} />
        </div>
      </div>

      <p className="flex items-center gap-2 text-xs text-slate-500">
        <ShieldCheck className="h-3.5 w-3.5 text-emerald-700" aria-hidden />
        เปิดการคุ้มครองข้อมูลส่วนบุคคล (PDPA)
      </p>
    </div>
  );
}
