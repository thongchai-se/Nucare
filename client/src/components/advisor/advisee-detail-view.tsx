"use client";

import { useState } from "react";
import { InlineLoader, LoadingStatus } from "@/components/ui/page-loader";
import { ArrowLeft, ClipboardList, Send } from "lucide-react";
import { AssessmentTimelinePanel } from "@/components/assessment/assessment-timeline-panel";
import { StudentContactPanel } from "@/components/student-contact-panel";
import { presentClinicalNote } from "@/lib/clinical-note-display";
import { crisisContactText, crisisCountText, openCrisisSignal } from "@/lib/crisis-contact";
import { presentHistoryText, stripSeedMarkers } from "@/lib/history-display";
import type { LearningIssue } from "@/lib/learning-issues";
import { formatStudentIdDisplay } from "@/lib/student-id";
import {
  UI_ACTION_PRIMARY_COMPACT,
  UI_ACTION_SECONDARY_COMPACT,
  UI_STATUS_ACTIVE,
  UI_STATUS_DANGER,
} from "@/lib/ui-classes";
import { hasActiveReferral } from "./referral-active";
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

type AdviseeDetailViewProps = {
  backLabel: string;
  student: AdvisorStudent;
  historyItems: AdvisorHistoryItem[];
  loadingHistory: boolean;
  latestReferral: AdvisorReferralItem | undefined;
  openAlerts: AdvisorAlertItem[];
  openConsultations: AdvisorConsultationRequestItem[];
  openLearningIssues: LearningIssue[];
  updatingAlertId: string | null;
  riskMeta: Record<StudentRiskLevel, RiskMeta>;
  referralStatusMap: Record<ReferralStatus, { label: string; className: string }>;
  formatAssessmentSummary: (student: AdvisorStudent) => string;
  formatThaiDate: (value: string | null) => string;
  formatThaiDateTime: (value: string | null) => string;
  onBack: () => void;
  onRecordContact: () => void;
  onRecordConversation: () => void;
  onOpenReferral: () => void;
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
  if (kind === "BEHAVIOR") return "bg-amber-600";
  if (kind === "CONSULTATION") return "bg-[#F15A22]";
  if (kind === "LEARNING") return "bg-violet-700";
  return "bg-emerald-600";
}

/** หน้ารายละเอียดนิสิต — ฮับสรุปคิวของคนนี้ + ประวัติติดตาม */
export function AdviseeDetailView({
  backLabel,
  student,
  historyItems,
  loadingHistory,
  latestReferral,
  openAlerts,
  openConsultations,
  openLearningIssues,
  updatingAlertId,
  riskMeta,
  referralStatusMap,
  formatAssessmentSummary,
  formatThaiDate,
  formatThaiDateTime,
  onBack,
  onRecordContact,
  onRecordConversation,
  onOpenReferral,
  onAcknowledgeAlert,
  onOpenConsultation,
  onOpenReferrals,
  onOpenLearningIssue,
}: AdviseeDetailViewProps) {
  const studentRiskMeta = riskMeta[student.riskLevel];
  const referralDisabled = hasActiveReferral(latestReferral?.status);
  const wellnessSignals: WellnessSignalItem[] = student.wellnessSignals ?? [];
  const crisisSignal = openCrisisSignal(wellnessSignals);
  const [showAllFor, setShowAllFor] = useState<string | null>(null);
  const visibleHistory = showAllFor === student.id ? historyItems : historyItems.slice(0, HISTORY_VISIBLE_LIMIT);
  const hiddenCount = Math.max(0, historyItems.length - visibleHistory.length);
  const activeReferral = latestReferral && latestReferral.status !== "CLOSED" ? latestReferral : null;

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
                <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${studentRiskMeta.badgeClassName}`}>
                  {studentRiskMeta.label}
                </span>
                {activeReferral ? (
                  <span
                    className={`rounded-full px-2.5 py-1 text-xs font-semibold ${referralStatusMap[activeReferral.status].className}`}
                  >
                    ส่งต่อ: {referralStatusMap[activeReferral.status].label}
                  </span>
                ) : null}
              </div>
            </div>
          </div>

          <div className="flex max-w-full flex-wrap gap-2">
            <button type="button" onClick={onRecordConversation} className={`${UI_ACTION_SECONDARY_COMPACT} min-h-11 sm:text-sm`}>
              บันทึกการพูดคุย
            </button>
            <button
              type="button"
              onClick={onOpenReferral}
              disabled={referralDisabled}
              title={
                referralDisabled
                  ? latestReferral?.status === "ACCEPTED"
                    ? "ส่งต่อไว้แล้ว ทีมปลายทางกำลังดูแล"
                    : "ส่งต่อไว้แล้ว รอทีมปลายทางรับเรื่อง"
                  : "ส่งต่อ"
              }
              className={`${UI_ACTION_PRIMARY_COMPACT} min-h-11 sm:text-sm`}
            >
              <Send className="h-3.5 w-3.5 shrink-0" />
              ส่งต่อ
            </button>
          </div>
        </div>

        <div className="border-b border-slate-100 p-4 sm:p-6">
          <StudentContactPanel
            email={student.email}
            phone={student.phone}
            guardianPhone={student.guardianPhone}
          />
        </div>

        <div className="border-b border-slate-100 p-4 sm:p-6">
          <h3 className="text-sm font-bold text-slate-800">เรื่องที่ค้างอยู่</h3>
          <p className="mt-1 text-xs text-slate-600">คุยแล้วกดบันทึกการพูดคุยด้านบน เลือกปิดได้หลายเรื่องในครั้งเดียว</p>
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
        </div>

        <div className="grid gap-3 border-b border-slate-100 p-4 sm:p-6 md:grid-cols-3">
          <div className="rounded-xl border border-slate-100 bg-slate-50 p-4">
            <p className="text-[11px] font-bold uppercase tracking-wide text-slate-600">ผลประเมินล่าสุด</p>
            <p className="mt-2 text-sm font-bold text-slate-800">{formatAssessmentSummary(student)}</p>
            <p className="mt-1 text-xs text-slate-600">{formatThaiDate(student.lastAssessment)}</p>
          </div>
          <div className="rounded-xl border border-slate-100 bg-slate-50 p-4">
            <p className="text-[11px] font-bold uppercase tracking-wide text-slate-600">บันทึกการดูแล</p>
            <p className="mt-2 text-sm font-bold text-slate-800">{student.careRecordCount} รายการ</p>
            <p className="mt-1 text-xs text-slate-600">ติดตามต่อเนื่องโดยอาจารย์ที่ปรึกษา</p>
          </div>
          <div className="rounded-xl border border-slate-100 bg-slate-50 p-4">
            <p className="text-[11px] font-bold uppercase tracking-wide text-slate-600">สัญญาณจากผู้สอน</p>
            <p className="mt-2 text-sm font-bold text-slate-800">{student.behaviorRecordCount} รายการ</p>
            <p className="mt-1 text-xs text-slate-600">ใช้ประกอบการติดตามและประเมินความเสี่ยง</p>
          </div>
        </div>

        <div className="space-y-4 p-4 sm:p-6">
          <AssessmentTimelinePanel
            key={student.id}
            endpoint={`/api/advisor/students/${student.id}/assessment-history`}
            formatThaiDate={formatThaiDate}
          />

          <div className="rounded-2xl border border-slate-200 bg-slate-50/80 px-4 py-4 sm:px-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-800">สัญญาณจากแชท AI</h3>
              {crisisSignal ? (
                <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${UI_STATUS_DANGER}`}>
                  ติดต่อโดยเร็ว
                </span>
              ) : null}
            </div>
            {crisisSignal || student.crisisContact ? (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 space-y-1 text-sm text-slate-800">
                  {crisisSignal ? <p>ข้อความที่อาจหมายถึงการทำร้ายตนเอง {crisisCountText(crisisSignal, formatThaiDateTime)}</p> : null}
                  {student.crisisContact ? <p>ผลการติดต่อล่าสุด {crisisContactText(student.crisisContact, formatThaiDateTime)}</p> : null}
                </div>
                {crisisSignal ? (
                  <button type="button" onClick={onRecordContact} className={`${UI_ACTION_PRIMARY_COMPACT} min-h-11 sm:min-h-10`}>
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
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white">
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3 sm:px-5">
              <h3 className="flex items-center gap-2 text-sm font-bold text-slate-800">
                <ClipboardList className="h-4 w-4 text-[#0057A8]" />
                ประวัติการติดตามล่าสุด
              </h3>
              {loadingHistory && historyItems.length > 0 && <LoadingStatus />}
            </div>

            {loadingHistory && historyItems.length === 0 ? (
              <InlineLoader label="กำลังโหลดประวัติการติดตาม" />
            ) : visibleHistory.length > 0 ? (
              <div className="max-h-[min(28rem,60vh)] space-y-2 overflow-y-auto overscroll-contain p-3 sm:p-4">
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
                          className={`rounded-full px-2.5 py-1 text-[11px] font-semibold text-white ${historyKindClass(item.kind)}`}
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
                      <p className="mt-1 text-[11px] text-slate-600">โดย {item.actorName}</p>
                    </div>
                  );
                })}
                {hiddenCount > 0 ? (
                  <button
                    type="button"
                    onClick={() => setShowAllFor(student.id)}
                    className={`${UI_ACTION_SECONDARY_COMPACT} min-h-11 w-full`}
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
          </div>
        </div>
      </div>
    </div>
  );
}

