"use client";

import { useAdvisorReviews } from "@/hooks/use-advisor-reviews";
import { useNameOrYou } from "@/hooks/use-name-or-you";
import { STATUS_BADGE_COMPACT } from "@/lib/status-badge";
import { useMemo, useState } from "react";
import { FILTER_CHIP_GROUP, FilterSummaryChip } from "@/components/ui/filter-summary-chip";
import { InlineLoader, LoadingStatus } from "@/components/ui/page-loader";
import { ArrowLeft, CalendarPlus, Send } from "lucide-react";
import { AssessmentTimelinePanel } from "@/components/assessment/assessment-timeline-panel";
import { StudentContactPanel } from "@/components/student-contact-panel";
import { adviseeNextStep, lastTalkText } from "@/lib/advisee-next-step";
import { buildAdvisorToday } from "@/lib/advisor-today";
import { presentClinicalNote } from "@/lib/clinical-note-display";
import type { ConversationOrigin } from "@/lib/conversation-matters";
import { crisisContactText, crisisCountText, openCrisisSignal } from "@/lib/crisis-contact";
import { presentHistoryText, stripSeedMarkers } from "@/lib/history-display";
import type { LearningIssue } from "@/lib/learning-issues";
import { REFERRAL_TARGET_LABEL } from "@/lib/referral-labels";
import { formatStudentIdDisplay } from "@/lib/student-id";
import {
  UI_ACTION_PRIMARY_COMPACT,
  UI_ACTION_SECONDARY_COMPACT,
  UI_STATUS_ACTIVE,
  UI_STATUS_DANGER,
  UI_STATUS_PENDING,
} from "@/lib/ui-classes";
import { referralInProgress, referralStage, referralStatusLabel } from "./referral-active";
import { StudentOpenMatters } from "./student-open-matters";
import type {
  AdvisorAlertItem,
  AdvisorConsultationRequestItem,
  AdvisorHistoryItem,
  AdvisorReferralItem,
  AdvisorStudent,
  ReferralStatus,
  RiskMeta,
  StudentRiskLevel,
  WellnessSignalItem,
} from "./types";

const HISTORY_VISIBLE_LIMIT = 8;
type Panel = "history" | "assessments" | "chat";

type AdviseeDetailViewProps = {
  backLabel: string;
  student: AdvisorStudent;
  historyItems: AdvisorHistoryItem[];
  loadingHistory: boolean;
  latestReferral: AdvisorReferralItem | undefined;
  referralDisabled: boolean;
  openAlerts: AdvisorAlertItem[];
  openConsultations: AdvisorConsultationRequestItem[];
  openLearningIssues: LearningIssue[];
  updatingAlertId: string | null;
  riskMeta: Record<StudentRiskLevel, RiskMeta>;
  referralStatusMap: Record<ReferralStatus, { label: string; className: string }>;
  /** เปลี่ยนหลังบันทึกหรือส่งต่อ เพื่อคำนวณสิ่งที่ต้องทำใหม่ */
  reviewsVersion: number;
  formatAssessmentSummary: (student: AdvisorStudent) => string;
  formatThaiDate: (value: string | null) => string;
  formatThaiDateTime: (value: string | null) => string;
  onBack: () => void;
  onRecordContact: () => void;
  /** origin มีเมื่อบันทึกผลของนัดที่ผ่านมา */
  onRecordConversation: (origin?: ConversationOrigin) => void;
  onOpenReferral: () => void;
  /** นัดใหม่ หรือเปิดนัดและคำขอที่มีอยู่แล้ว */
  onSchedule: () => void;
  onAcknowledgeAlert: (alertId: string) => void;
  onOpenConsultation: (request: AdvisorConsultationRequestItem) => void;
  onOpenReferrals: () => void;
  onOpenLearningIssue: (issueId: string) => void;
};

function historyKindLabel(kind: AdvisorHistoryItem["kind"], type?: string): string {
  if (kind === "CARE") {
    if (type === "ผลติดตามเรื่องที่แจ้ง") return type;
    return type?.includes("เฉพาะทาง") ? "บันทึกเฉพาะทาง" : "บันทึกดูแล";
  }
  if (kind === "REFERRAL") return "ส่งต่อ";
  if (kind === "CONSULTATION") return "คำขอปรึกษา";
  if (kind === "LEARNING") return "การเรียน/ฝึก";
  return "แจ้งจากผู้สอน";
}

function historyKindClass(kind: AdvisorHistoryItem["kind"]): string {
  if (kind === "REFERRAL") return "bg-[#0057A8]";
  if (kind === "BEHAVIOR") return "bg-amber-700";
  if (kind === "CONSULTATION") return "bg-orange-700";
  if (kind === "LEARNING") return "bg-violet-700";
  return "bg-emerald-700";
}

/** หน้ารายละเอียดนิสิต — ฮับสรุปคิวของคนนี้ + ประวัติติดตาม */
export function AdviseeDetailView({
  backLabel,
  student,
  historyItems,
  loadingHistory,
  latestReferral,
  referralDisabled,
  openAlerts,
  openConsultations,
  openLearningIssues,
  updatingAlertId,
  riskMeta,
  referralStatusMap,
  reviewsVersion,
  formatAssessmentSummary,
  formatThaiDate,
  formatThaiDateTime,
  onBack,
  onRecordContact,
  onRecordConversation,
  onOpenReferral,
  onSchedule,
  onAcknowledgeAlert,
  onOpenConsultation,
  onOpenReferrals,
  onOpenLearningIssue,
}: AdviseeDetailViewProps) {
  const nameOrYou = useNameOrYou();
  const studentRiskMeta = riskMeta[student.riskLevel];
  const wellnessSignals: WellnessSignalItem[] = student.wellnessSignals ?? [];
  const crisisSignal = openCrisisSignal(wellnessSignals);
  const [showAllFor, setShowAllFor] = useState<string | null>(null);
  const visibleHistory = showAllFor === student.id ? historyItems : historyItems.slice(0, HISTORY_VISIBLE_LIMIT);
  const hiddenCount = Math.max(0, historyItems.length - visibleHistory.length);
  const activeReferral = latestReferral && referralInProgress(latestReferral) ? latestReferral : null;
  const [panel, setPanel] = useState<Panel>("history");
  const { reviews, error: reviewsError } = useAdvisorReviews(reviewsVersion);
  const appointment = openConsultations.find(({ status, scheduledAt }) => status === "SCHEDULED" && scheduledAt);
  const mainTask = useMemo(() => buildAdvisorToday({
    students: [student], reviews: (reviews ?? []).filter(({ studentUserId }) => studentUserId === student.id),
    alerts: openAlerts, consultations: openConsultations, learningIssues: openLearningIssues, now: new Date(),
  }).people[0]?.tasks[0], [student, reviews, openAlerts, openConsultations, openLearningIssues]);
  const otherReferral = student.otherActiveReferrals?.[0];
  const careTarget = activeReferral?.target ?? otherReferral?.target;
  const careStage = activeReferral ? referralStage(activeReferral) : otherReferral?.status;
  const step = adviseeNextStep(mainTask, student, {
    appointmentAt: appointment?.scheduledAt, careTeam: careTarget ? REFERRAL_TARGET_LABEL[careTarget] : null,
    careAccepted: careStage === "ACCEPTED",
  });
  const hasChatSignals = wellnessSignals.length > 0 || Boolean(student.crisisContact);
  const panels: { id: Panel; label: string; value?: number }[] = [
    { id: "history", label: "ประวัติการติดตาม", value: loadingHistory ? undefined : historyItems.length },
    { id: "assessments", label: "แบบประเมิน" },
    ...(hasChatSignals ? [{ id: "chat" as const, label: "สัญญาณจากแชท AI" }] : []),
  ];
  const activePanel = panels.some(({ id }) => id === panel) ? panel : "history";
  const hasOpenMatters = openAlerts.length + openConsultations.length + openLearningIssues.length > 0 || Boolean(careTarget);
  const talkInStep = step.action === "TALK";
  const outcomeOrigin: ConversationOrigin | undefined = talkInStep && mainTask?.kind === "consultation" ? { kind: "consultation", id: mainTask.id } : undefined;

  return (
    <div className="w-full space-y-4">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex min-h-10 items-center gap-2 rounded-xl px-1 text-sm font-bold text-slate-600 transition-colors hover:text-[#0057A8]"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden />
        {backLabel}
      </button>

      <div className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-start gap-4 border-b border-slate-100 p-4 sm:p-6">
          <div className="flex min-w-0 flex-[1_1_18rem] items-start gap-3 sm:gap-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#278ACA]/15 text-base font-bold text-[#0057A8] sm:h-14 sm:w-14 sm:text-lg">
              {student.image}
            </div>
            <div className="min-w-0">
              <h2 className="break-words text-lg font-bold text-slate-800 sm:text-xl">{student.name}</h2>
              <p className="mt-0.5 flex flex-wrap gap-x-1 text-sm text-slate-600">
                <span className="whitespace-nowrap">รหัส {formatStudentIdDisplay(student.studentId)}</span>
                <span className="whitespace-nowrap">• ชั้นปีที่ {student.year || "-"}</span>
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <span className={`${STATUS_BADGE_COMPACT} ${studentRiskMeta.badgeClassName}`}>
                  {studentRiskMeta.label}
                </span>
                <span className="text-xs text-slate-600">{formatAssessmentSummary(student)}</span>
                {activeReferral ? (
                  <span
                    className={`${STATUS_BADGE_COMPACT} ${activeReferral.hospitalOpen ? UI_STATUS_PENDING : referralStatusMap[activeReferral.status].className}`}
                  >
                    ส่งต่อ: {referralStatusLabel(activeReferral, referralStatusMap)}
                  </span>
                ) : null}
              </div>
            </div>
          </div>

          <div className="flex w-full flex-wrap gap-2 sm:w-auto [&>button]:flex-1 sm:[&>button]:flex-none">
            <button
              type="button"
              onClick={onOpenReferral}
              disabled={referralDisabled}
              title={referralDisabled ? "ทั้งสองหน่วยงานมีเรื่องของนักศึกษาคนนี้อยู่แล้ว" : "ส่งต่อ"}
              className={UI_ACTION_SECONDARY_COMPACT}
            >
              <Send className="h-3.5 w-3.5 shrink-0" />
              ส่งต่อ
            </button>
            <button type="button" onClick={onSchedule} className={UI_ACTION_SECONDARY_COMPACT}>
              <CalendarPlus className="h-3.5 w-3.5 shrink-0" aria-hidden />
              {appointment ? "เลื่อนนัด" : "นัดพบ"}
            </button>
            {talkInStep ? null : (
              <button type="button" onClick={() => onRecordConversation()} className={step.mine ? UI_ACTION_SECONDARY_COMPACT : UI_ACTION_PRIMARY_COMPACT}>บันทึกการพูดคุย</button>
            )}
          </div>
        </div>

        <section aria-label="สิ่งที่ต้องทำตอนนี้" className="border-b border-slate-100 p-4 sm:p-6">
          {reviews === null && !reviewsError ? <InlineLoader rows={2} label="กำลังดูว่าต้องทำอะไรต่อ" /> : (
            <div className={`flex flex-wrap items-center justify-between gap-3 rounded-xl p-4 ${step.mine ? "bg-blue-50" : "bg-slate-50"}`}>
              <div className="min-w-0 flex-[1_1_16rem]">
                <p className="text-xs font-semibold text-slate-600">{step.mine ? "สิ่งที่ต้องทำตอนนี้" : "สถานะตอนนี้"}</p>
                <p className="mt-0.5 text-base font-bold text-slate-900 [overflow-wrap:anywhere]">{step.title}</p>
                <p className="mt-1 text-sm text-slate-700">{step.hint}</p>
                <p className="mt-2 text-sm text-slate-600">{lastTalkText(student)}</p>
                {reviewsError ? <p className="mt-2 text-sm text-red-700">{reviewsError} ข้อมูลนี้ยังไม่รวมผลประเมิน</p> : null}
              </div>
              {talkInStep ? (
                <button type="button" onClick={() => onRecordConversation(outcomeOrigin)} className={UI_ACTION_PRIMARY_COMPACT}>{outcomeOrigin ? "บันทึกผล" : "บันทึกการพูดคุย"}</button>
              )
                : step.action === "CRISIS" ? <button type="button" onClick={onRecordContact} className={UI_ACTION_PRIMARY_COMPACT}>บันทึกผลการติดต่อ</button>
                : step.action === "SCHEDULE" ? <button type="button" onClick={onSchedule} className={UI_ACTION_PRIMARY_COMPACT}>นัดเวลา</button>
                : step.action === "LEARNING" && mainTask ? <button type="button" onClick={() => onOpenLearningIssue(mainTask.id)} className={UI_ACTION_PRIMARY_COMPACT}>เปิดแผน</button>
                : null}
            </div>
          )}
        </section>

        <div className="border-b border-slate-100 p-4 sm:p-6">
          <StudentContactPanel
            email={student.email}
            phone={student.phone}
            guardianPhone={student.guardianPhone}
          />
        </div>

        {hasOpenMatters ? <div className="border-b border-slate-100 p-4 sm:p-6">
          <h3 className="text-sm font-bold text-slate-800">เรื่องที่ค้างอยู่</h3>
          <p className="mt-1 text-xs text-slate-600">บันทึกการพูดคุยแล้วเลือกปิดได้หลายเรื่องในครั้งเดียว</p>
          <StudentOpenMatters
            alerts={openAlerts}
            consultations={openConsultations}
            learningIssues={openLearningIssues}
            referral={activeReferral}
            otherReferrals={student.otherActiveReferrals ?? []}
            referralStatusMap={referralStatusMap}
            updatingAlertId={updatingAlertId}
            formatThaiDateTime={formatThaiDateTime}
            onAcknowledgeAlert={onAcknowledgeAlert}
            onOpenConsultation={onOpenConsultation}
            onOpenReferrals={onOpenReferrals}
            onOpenLearningIssue={onOpenLearningIssue}
          />
        </div> : null}

        <div className="space-y-4 p-4 sm:p-6">
          <div className={FILTER_CHIP_GROUP} role="tablist" aria-label="ข้อมูลของนักศึกษา">
            {panels.map(({ id, label, value }) => <FilterSummaryChip key={id} label={label} value={value} selected={activePanel === id} onClick={() => setPanel(id)} />)}
          </div>
          {activePanel === "assessments" ? (
            <AssessmentTimelinePanel
              key={student.id}
              endpoint={`/api/advisor/students/${student.id}/assessment-history`}
              formatThaiDate={formatThaiDate}
            />
          ) : null}

          {activePanel === "chat" ? <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-4 sm:px-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-800">เรื่องที่แชท AI พบ</h3>
              {crisisSignal ? (
                <span className={`${STATUS_BADGE_COMPACT} ${UI_STATUS_DANGER}`}>
                  ติดต่อโดยเร็ว
                </span>
              ) : null}
            </div>
            {crisisSignal || student.crisisContact ? (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 space-y-1 text-sm text-slate-800">
                  {crisisSignal ? <p>ข้อความที่อาจหมายถึงการทำร้ายตนเอง {crisisCountText(crisisSignal, formatThaiDateTime)}</p> : null}
                  {student.crisisContact ? <p>ผลการติดต่อล่าสุด {crisisContactText(student.crisisContact, formatThaiDateTime, nameOrYou)}</p> : null}
                </div>
                {crisisSignal ? (
                  <button type="button" onClick={onRecordContact} className={`${UI_ACTION_PRIMARY_COMPACT}`}>
                    บันทึกผลการติดต่อ
                  </button>
                ) : null}
              </div>
            ) : null}
            {wellnessSignals.length > 0 ? (
              <div className="mt-3 flex flex-wrap gap-2">
                {wellnessSignals.map((signal) => (
                  <span
                    key={signal.code}
                    className={`rounded-full px-3 py-1.5 text-xs font-semibold ${
                      signal === crisisSignal ? UI_STATUS_DANGER : UI_STATUS_ACTIVE
                    }`}
                    title={`พบ ${signal.occurrenceCount} ครั้ง · ล่าสุด ${formatThaiDateTime(signal.lastDetectedAt)}`}
                  >
                    {signal.shortLabelTh}×{signal.occurrenceCount}
                  </span>
                ))}
              </div>
            ) : (
              <p className="mt-2 text-sm text-slate-600">ยังไม่พบสัญญาณจากแชท</p>
            )}
          </div> : null}

          {activePanel === "history" ? <div>
            {loadingHistory && historyItems.length > 0 ? <LoadingStatus /> : null}
            {loadingHistory && historyItems.length === 0 ? (
              <InlineLoader label="กำลังโหลดประวัติการติดตาม" />
            ) : visibleHistory.length > 0 ? (
              <div className="space-y-2">
                {visibleHistory.map((item) => {
                  const topicRaw = stripSeedMarkers(item.topic) || item.topic;
                  const topic =
                    item.kind === "CARE" ? presentClinicalNote(topicRaw) : topicRaw;
                  const actionRaw = presentHistoryText(item.action, (value) =>
                    formatThaiDateTime(value)
                  );
                  const action =
                    item.kind === "CARE" && actionRaw
                      ? presentClinicalNote(actionRaw)
                      : actionRaw;
                  const outcomeRaw = presentHistoryText(item.outcome, (value) =>
                    formatThaiDateTime(value)
                  );
                  const outcome =
                    item.kind === "CARE" && outcomeRaw
                      ? presentClinicalNote(outcomeRaw)
                      : outcomeRaw;
                  return (
                    <div key={item.id} className="rounded-xl border border-slate-100 px-3.5 py-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`${STATUS_BADGE_COMPACT} ${historyKindClass(item.kind)}`}
                        >
                          {historyKindLabel(item.kind, item.type)}
                        </span>
                        {item.isUrgent ? (
                          <span className="rounded-full bg-red-600 px-2.5 py-1 text-[11px] font-semibold text-white">
                            เร่งด่วน
                          </span>
                        ) : null}
                        <span className="ml-auto text-[11px] text-slate-600">{formatThaiDateTime(item.date)}</span>
                      </div>
                      <p className="mt-1.5 text-sm font-semibold [overflow-wrap:anywhere] text-slate-800">{topic}</p>
                      {action ? (
                        <p className="mt-0.5 whitespace-pre-line [overflow-wrap:anywhere] text-sm text-slate-600">{action}</p>
                      ) : null}
                      {outcome ? (
                        <p className="mt-1 whitespace-pre-line [overflow-wrap:anywhere] text-xs font-medium text-slate-600">
                          {outcome}
                        </p>
                      ) : null}
                      <p className="mt-1 text-[11px] text-slate-600">โดย {nameOrYou(item.actorName)}</p>
                    </div>
                  );
                })}
                {hiddenCount > 0 ? (
                  <button
                    type="button"
                    onClick={() => setShowAllFor(student.id)}
                    className={`${UI_ACTION_SECONDARY_COMPACT} w-full`}
                  >
                    แสดงอีก {hiddenCount} รายการ
                  </button>
                ) : null}
              </div>
            ) : (
              <div className="p-6 text-center text-sm text-slate-600">
                ยังไม่มีประวัติการติดตามสำหรับนักศึกษาคนนี้
              </div>
            )}
          </div> : null}
        </div>
      </div>
    </div>
  );
}

