"use client";

import { AlertCircle, CalendarDays, ClipboardList, Flag, Send, ShieldCheck, Users } from "lucide-react";
import { DashboardAlert } from "@/components/ui/dashboard-alert";
import { DashboardPanel } from "@/components/ui/dashboard-panel";
import { EmptyState } from "@/components/ui/empty-state";
import { MetricCard } from "@/components/ui/metric-card";
import { WorkspaceHeading } from "@/components/ui/workspace-heading";
import { ReferralUpdates } from "@/components/referral-updates";
import { ScreeningReviewQueue } from "@/components/screening-review/screening-review-queue";
import { STATUS_BADGE_COMPACT } from "@/lib/status-badge";
import { UI_ACTION_PRIMARY_COMPACT, UI_ACTION_SECONDARY_COMPACT, UI_TEXT_LINK } from "@/lib/ui-classes";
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
  awaitingOutcomeCount: number;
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
  /** รับทราบ บันทึกการติดตาม หรือส่งต่อจากหน้านี้แล้ว */
  onReviewsChanged: () => void;
};

/** หน้าหลักที่ปรึกษา โครงเดียวกับหน้าหลักบทบาทอื่น: ชื่อหน้า → MetricCard → DashboardPanel แต่ละตัวเลขแสดงครั้งเดียว */
export function DashboardView(props: DashboardViewProps) {
  const {
    studentsCount,
    highRiskStudents,
    crisisStudents,
    pendingReferralsCount,
    pendingConsultationCount,
    actionableConsultationCount,
    awaitingAppointmentCount,
    awaitingOutcomeCount,
    upcomingAppointmentCount,
    upcomingAppointments,
    pendingSignalsCount,
    latestUpdatedStudents,
    riskMeta,
    formatAssessmentSummary,
    onNavigate,
    onOpenStudent,
    onOpenSoap,
    onReviewsChanged,
  } = props;

  const hasHighRisk = highRiskStudents.length > 0;
  const priorityStudents = (hasHighRisk ? highRiskStudents : latestUpdatedStudents).slice(0, 5);

  const consultationDetail = [
    pendingConsultationCount > 0 ? `รอรับ ${pendingConsultationCount}` : null,
    awaitingAppointmentCount > 0 ? `รอนัด ${awaitingAppointmentCount}` : null,
    awaitingOutcomeCount > 0 ? `รอบันทึกผล ${awaitingOutcomeCount}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="space-y-6">
      <WorkspaceHeading
        title="งานวันนี้"
        description={`นักศึกษาในที่ปรึกษา ${studentsCount.toLocaleString("th-TH")} คน`}
      />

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

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4 xl:gap-4">
        <MetricCard
          tone="blue"
          icon={ClipboardList}
          label="คำขอปรึกษา"
          value={actionableConsultationCount}
          subtitle={consultationDetail || "ไม่มีคำขอค้าง"}
          onClick={() => onNavigate("consultations")}
        />
        <MetricCard
          tone="amber"
          icon={Flag}
          label="เรื่องที่แจ้งเข้ามา"
          value={pendingSignalsCount}
          emphasized={pendingSignalsCount > 0}
          onClick={() => onNavigate("academic")}
        />
        <MetricCard
          tone="rose"
          icon={Send}
          label="ส่งต่อรอรับเคส"
          value={pendingReferralsCount}
          onClick={() => onNavigate("referrals")}
        />
        <MetricCard
          tone="emerald"
          icon={CalendarDays}
          label="นัดใน 7 วัน"
          value={upcomingAppointmentCount}
          onClick={() => onNavigate("consultations", { tab: "scheduled" })}
        />
      </div>

      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-5">
        <div className="space-y-6 xl:col-span-3">
          {/* งานที่ต้องติดต่อมาก่อนรายชื่อที่ไว้ดูประกอบ */}
          <ScreeningReviewQueue basePath="/api/advisor/screening-reviews" viewer="advisor" onChanged={onReviewsChanged} />
          <DashboardPanel
            title={hasHighRisk ? "นักศึกษาที่ควรดูก่อน" : "ผลประเมินล่าสุด"}
            description={
              hasHighRisk
                ? `เสี่ยงสูง ${highRiskStudents.length.toLocaleString("th-TH")} คน`
                : "นักศึกษาที่ประเมินล่าสุดในความดูแล"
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
                title="ยังไม่มีผลประเมิน"
                description="เมื่อนักศึกษาทำแบบประเมินแล้ว จะแสดงที่นี่"
                className="py-6"
              />
            )}
          </DashboardPanel>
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
