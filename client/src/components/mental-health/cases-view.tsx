"use client";

import { RecordTable } from "@/components/ui/record-table";
import { RosterPersonCell, RosterSearchInput, RosterTableCard } from "@/components/ui/roster-table";
import { WorkspaceHeading } from "@/components/ui/workspace-heading";
import { useNameOrYou } from "@/hooks/use-name-or-you";
import { studentLine } from "@/lib/student-id";
import { InlineLoader } from "@/components/ui/page-loader";
import { mergeCareEntries, type CareFollowUp, type CareSessionRecord } from "@/lib/care-entries";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowLeft,
  ArrowRightLeft,
  CalendarDays,
  ClipboardList,
  FileText,
  Users,
} from "lucide-react";
import { CareStatusBadge, FollowUpDueText } from "@/components/care-status-badge";
import { CarePlanPanel } from "@/components/care-plan-panel";
import { StudentContactPanel } from "@/components/student-contact-panel";
import { AssessmentTimelineList, type AssessmentTimelineEntry } from "@/components/assessment/assessment-timeline-panel";
import { ListPaginationFooter } from "@/components/ui/list-pagination-footer";
import { StageTrack } from "@/components/ui/stage-track";
import { useListPagination } from "@/hooks/use-list-pagination";
import api from "@/lib/axios";
import { getApiErrorMessage } from "@/lib/api-error";
import {
  activityStatusBadgeClass,
  presentActivityStatus,
} from "@/lib/activity-status-display";
import { stripSeedMarkers } from "@/lib/history-display";
import { getNameInitials } from "@/lib/name-prefix";
import { resolvePreferredChannelLabel } from "@/lib/student-dashboard";
import { STATUS_BADGE_COMPACT, URGENT_BADGE_CLASS } from "@/lib/status-badge";
import { UI_ACTION_PRIMARY_COMPACT, UI_ACTION_SECONDARY_COMPACT, UI_STATUS_NEUTRAL, UI_STATUS_PENDING } from "@/lib/ui-classes";
import { formatAppointmentWhen, getAvailableOutcomes } from "./case-appointments";
import { CASE_STAGES, careLevelText, caseNextStep, caseStage, instrumentText, type CaseNextStep } from "./case-progress";
import { CareHistory } from "./care-history";
import { CareSummaryButton } from "./care-summary-button";
import type { MentalHealthAppointment, MentalHealthAppointmentOutcome, MentalHealthCase, RiskClasses } from "./types";

const outcomeButtons: Record<MentalHealthAppointmentOutcome, { label: string; className: string }> = {
  COMPLETED: { label: "พบแล้ว", className: UI_ACTION_PRIMARY_COMPACT },
  NO_SHOW: { label: "ไม่มาตามนัด", className: UI_ACTION_SECONDARY_COMPACT },
  CANCELLED: { label: "ยกเลิกนัด", className: UI_ACTION_SECONDARY_COMPACT },
};

/** ปุ่มบันทึกผลที่ทำได้ในวันนั้น ปุ่มหลักอยู่ขวาสุด */
export function OutcomeButtons({ appointment, today, disabled, onSelect, onReschedule }: {
  appointment: MentalHealthAppointment;
  today: string;
  disabled: boolean;
  onSelect: (appointment: MentalHealthAppointment, status: MentalHealthAppointmentOutcome) => void;
  onReschedule?: () => void;
}) {
  return (
    <>
      {[...getAvailableOutcomes(appointment, today)].reverse().map((status) => (
        <button key={status} type="button" disabled={disabled} aria-label={`${outcomeButtons[status].label} ${appointment.studentName}`} onClick={() => onSelect(appointment, status)} className={outcomeButtons[status].className}>
          {outcomeButtons[status].label}
        </button>
      ))}
      {onReschedule && appointment.status === "SCHEDULED" ? (
        <button type="button" disabled={disabled} onClick={onReschedule} className={UI_ACTION_SECONDARY_COMPACT}>เลื่อนนัด</button>
      ) : null}
    </>
  );
}

/** แถวนัดหนึ่งรายการพร้อมปุ่มบันทึกผลที่ทำได้ในวันนั้น */
export function AppointmentRow({ appointment, today, disabled, title, onSelect, onOpen, onReschedule }: {
  appointment: MentalHealthAppointment;
  today: string;
  disabled: boolean;
  title: string;
  onSelect: (appointment: MentalHealthAppointment, status: MentalHealthAppointmentOutcome) => void;
  onOpen?: () => void;
  onReschedule?: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0 flex-[1_1_14rem]">
        <div className="flex flex-wrap items-center gap-2">
          {onOpen ? (
            <button type="button" onClick={onOpen} className="text-left text-sm font-semibold text-slate-900 underline-offset-4 hover:underline">{title}</button>
          ) : (
            <p className="text-sm font-semibold text-slate-900">{title}</p>
          )}
          {appointment.status === "AWAITING_OUTCOME" ? (
            <span className={`${STATUS_BADGE_COMPACT} ${UI_STATUS_PENDING}`}>รอบันทึกผล</span>
          ) : null}
        </div>
        <p className="mt-1 text-sm text-slate-600 [overflow-wrap:anywhere]">
          {formatAppointmentWhen(appointment)} · {appointment.location || "ยังไม่ระบุสถานที่"}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <OutcomeButtons appointment={appointment} today={today} disabled={disabled} onSelect={onSelect} onReschedule={onReschedule} />
      </div>
    </div>
  );
}

type HistoryPanel = "care" | "appointments" | "overview";

type StudentHistoryResponse = {
  student: {
    id: string;
    name: string;
    studentId: string | null;
    year: string;
    email?: string | null;
    phone?: string | null;
    guardianPhone?: string | null;
    riskLevel: MentalHealthCase["riskLevel"];
    latestScore: number | null;
    latestInstrument: string | null;
    careRecordCount: number;
    behaviorRecordCount: number;
  };
  careSessions: CareSessionRecord[];
  appointments: Array<{
    id: string;
    date: string;
    time: string;
    location: string;
    note: string;
    status: string;
    providerName: string;
    scheduledAt: string;
  }>;
  consultationByTeacher: Array<{
    teacherId: string;
    teacherName: string;
    totalCount: number;
    openCount: number;
    closedCount: number;
    lastRequestedAt: string;
  }>;
  consultationTotal: number;
  referrals: { total: number; open: number; closed: number; urgentOpen: number };
  emergencies: { total: number; open: number; resolved: number };
  assessments: Array<{
    assessedAt: string;
    score: number | null;
    instrument: string;
    riskLevel: MentalHealthCase["riskLevel"];
  }>;
  assessmentTimeline: AssessmentTimelineEntry[];
  activity: Array<{
    id: string;
    kind: string;
    date: string;
    type: string;
    topic: string;
    status: string | null;
    actorName: string;
    isUrgent: boolean;
    detail?: string | null;
  }>;
};

export type CasesWorkspaceMode = "queue" | "cases";

type CasesViewProps = {
  mode: CasesWorkspaceMode;
  searchQuery: string;
  setSearchQuery: (value: string) => void;
  filteredActiveCases: MentalHealthCase[];
  getRiskClasses: (riskLevel: MentalHealthCase["riskLevel"]) => RiskClasses;
  getCaseStatusLabel: (item: MentalHealthCase) => string;
  formatThaiDate: (value: string) => string;
  formatThaiDateTime?: (value: string) => string;
  formatQueueWait: (createdAt: string) => string;
  /** เปิดแบบบันทึกการดูแล พร้อมการติดตามครั้งก่อนไว้อ้างอิง */
  onRecordCare: (item: MentalHealthCase, options?: { previous?: CareFollowUp }) => void;
  openAppointmentModal: (item: MentalHealthCase) => void;
  onUpdateAppointmentStatus: (appointment: MentalHealthAppointment, status: MentalHealthAppointmentOutcome) => void;
  scheduledAppointmentsByReferral: ReadonlyMap<string, MentalHealthAppointment>;
  awaitingAppointmentsByReferral: ReadonlyMap<string, MentalHealthAppointment>;
  today: string;
  /** แท็บเลือกกลุ่มเคส ซ่อนบนจอแคบเมื่อเปิดรายละเอียดเคส */
  tabs?: ReactNode;
  /** เนื้อหาของแท็บอื่น แสดงแทนรายชื่อและรายละเอียดเคส */
  content?: ReactNode;
  onReschedule?: (item: MentalHealthCase, appointment: MentalHealthAppointment) => void;
  /** ปุ่มหลักของหน้า วางข้างช่องค้นหา */
  action?: ReactNode;
  updatingAppointment: boolean;
  onAcceptCase: (referralId: string) => void | Promise<void>;
  onCloseCase: (referralId: string) => void | Promise<void>;
  /** เปลี่ยนค่าหลังบันทึกการดูแล เพื่อโหลดประวัติใหม่ */
  careRevision?: number;
  onReferHospital?: (referralId: string) => void;
  busyReferralId?: string | null;
  initialReferralId?: string | null;
};

const workspaceCopy: Record<CasesWorkspaceMode, { title: string; subtitle: string; emptyList: string; emptyHint: string }> = {
  queue: {
    title: "คิวรอรับเคส",
    subtitle: "อ่านเหตุผลและผลประเมินก่อน แล้วกดรับเคสที่คุณจะดูแล",
    emptyList: "ยังไม่มีคิวรอรับเคส",
    emptyHint: "เคสที่ส่งต่อเข้ามาใหม่จะแสดงที่นี่",
  },
  cases: {
    title: "เคสที่ดูแล",
    subtitle: "เลือกรายชื่อ แล้วทำตามกล่องสิ่งที่ต้องทำตอนนี้",
    emptyList: "ยังไม่มีเคสที่ดูแล",
    emptyHint: "เคสที่คุณรับจากคิวจะแสดงที่นี่",
  },
};

const fieldLabelClass = "text-xs font-bold text-slate-700";

const appointmentStatusLabel: Record<string, string> = {
  SCHEDULED: "นัดหมายแล้ว",
  AWAITING_OUTCOME: "รอบันทึกผล",
  COMPLETED: "พบแล้ว",
  CANCELLED: "ยกเลิก",
  NO_SHOW: "ไม่มาตามนัด",
};

/** คิวหรือเคสที่ดูแล เริ่มจากตารางมาตรฐาน กดเปิดแล้วรายละเอียดเต็มหน้าแทนตาราง */
export function CasesView({
  mode,
  searchQuery,
  setSearchQuery,
  filteredActiveCases,
  getRiskClasses,
  getCaseStatusLabel,
  formatThaiDate,
  formatThaiDateTime,
  formatQueueWait,
  onRecordCare,
  openAppointmentModal,
  onUpdateAppointmentStatus,
  scheduledAppointmentsByReferral,
  awaitingAppointmentsByReferral,
  today,
  tabs = null,
  content = null,
  onReschedule,
  action = null,
  updatingAppointment,
  onAcceptCase,
  onCloseCase,
  careRevision = 0,
  onReferHospital,
  busyReferralId = null,
  initialReferralId = null,
}: CasesViewProps) {
  const nameOrYou = useNameOrYou();
  const copy = workspaceCopy[mode];
  const isQueue = mode === "queue";
  const actionBusy = Boolean(busyReferralId) || updatingAppointment;
  const pagination = useListPagination(filteredActiveCases, searchQuery, { fixedRowsPerPage: 10 });
  const pageItems = pagination.pageItems;
  const { rowsPerPage, setCurrentPage } = pagination;
  const linkedReferralIndex = initialReferralId && !searchQuery
    ? filteredActiveCases.findIndex((item) => item.referralId === initialReferralId)
    : -1;

  const [selectedReferralId, setSelectedReferralId] = useState<string | null>(initialReferralId);
  // จอแคบแสดงทีละส่วน: รายชื่อ หรือรายละเอียดของเคสที่เลือก
  const [detailOpen, setDetailOpen] = useState(Boolean(initialReferralId));
  const workspaceRef = useRef<HTMLDivElement | null>(null);
  const [historyResult, setHistoryResult] = useState<{ referralId: string; data: StudentHistoryResponse; followUps: CareFollowUp[] } | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [historyReloadKey, setHistoryReloadKey] = useState(0);
  const [panel, setPanel] = useState<HistoryPanel>(isQueue ? "overview" : "care");

  useEffect(() => {
    setPanel(isQueue ? "overview" : "care");
  }, [isQueue]);

  useEffect(() => {
    setSelectedReferralId(initialReferralId);
    setDetailOpen(Boolean(initialReferralId));
  }, [initialReferralId]);

  useEffect(() => {
    if (linkedReferralIndex >= 0) {
      setCurrentPage(Math.floor(linkedReferralIndex / rowsPerPage) + 1);
    }
  }, [initialReferralId, linkedReferralIndex, rowsPerPage, setCurrentPage]);

  // รายละเอียดเปิดแทนตาราง จึงมีเคสที่เลือกเฉพาะตอนเปิดอยู่
  const selectedCase = detailOpen ? filteredActiveCases.find((item) => item.referralId === selectedReferralId) ?? null : null;
  const historyReferralId = selectedCase?.referralId;
  const showDetail = Boolean(selectedCase);
  const scheduledAppointment = historyReferralId ? scheduledAppointmentsByReferral.get(historyReferralId) : undefined;
  const awaitingAppointment = historyReferralId ? awaitingAppointmentsByReferral.get(historyReferralId) : undefined;
  const scheduledAppointmentId = scheduledAppointment?.id;
  const awaitingAppointmentId = awaitingAppointment?.id;
  const history = historyResult && historyResult.referralId === historyReferralId ? historyResult.data : null;
  const activityPagination = useListPagination(history?.activity ?? [], historyReferralId ?? "", { fixedRowsPerPage: 8 });

  useEffect(() => {
    if (!historyReferralId) {
      setHistoryResult(null);
      return;
    }

    let cancelled = false;
    void (async () => {
      setHistoryLoading(true);
      setHistoryError(null);
      try {
        // คิวที่ยังไม่ได้รับอ่านการติดตามไม่ได้
        const [{ data }, followUps] = await Promise.all([
          api.get<StudentHistoryResponse>(`/api/mental-health/referrals/${historyReferralId}/history`),
          isQueue ? [] : api.get<{ items: CareFollowUp[] }>(`/api/mental-health/referrals/${encodeURIComponent(historyReferralId)}/follow-ups`).then(({ data: { items } }) => items),
        ]);
        if (!cancelled) {
          setHistoryResult({ referralId: historyReferralId, data, followUps });
        }
      } catch (error) {
        if (!cancelled) {
          setHistoryResult(null);
          setHistoryError(getApiErrorMessage(error, "โหลดประวัติไม่สำเร็จ กรุณาลองใหม่"));
        }
      } finally {
        if (!cancelled) {
          setHistoryLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [careRevision, historyReloadKey, historyReferralId, isQueue, scheduledAppointmentId, awaitingAppointmentId, selectedCase?.careSessionCount, selectedCase?.status]);

  const formatWhen = formatThaiDateTime ?? ((value: string) => formatThaiDate(value));

  const followUps = history ? historyResult?.followUps ?? [] : [];
  const careEntries = history ? mergeCareEntries(history.careSessions, followUps) : [];
  const careCount = careEntries.length;
  const appointmentCount = history?.appointments.length ?? 0;
  const careTab = { id: "care" as const, label: careCount ? `ประวัติการดูแล (${careCount})` : "ประวัติการดูแล" };
  const appointmentsTab = { id: "appointments" as const, label: appointmentCount ? `ประวัตินัด (${appointmentCount})` : "ประวัตินัด" };
  const overviewTab = { id: "overview" as const, label: "ผลประเมินและประวัติ" };
  const panels: Array<{ id: HistoryPanel; label: string }> = isQueue
    ? [overviewTab, careTab, appointmentsTab]
    : [careTab, appointmentsTab, overviewTab];

  const selectedRisk = selectedCase ? getRiskClasses(selectedCase.riskLevel) : null;

  const stepOf = (item: MentalHealthCase) => caseNextStep(item, {
    awaiting: awaitingAppointmentsByReferral.get(item.referralId), scheduled: scheduledAppointmentsByReferral.get(item.referralId),
  }, today);
  const nextStep = selectedCase && !isQueue ? stepOf(selectedCase) : null;
  // ปุ่มนัดหมายและบันทึกการดูแลอยู่ในกล่องงานแล้ว ไม่แสดงซ้ำที่อื่น
  const bookable = Boolean(nextStep && ["FOLLOW_UP", "LEVEL", "BOOK"].includes(nextStep.kind));

  const recordInStep = bookable && nextStep?.kind !== "BOOK";
  const recordCare = (item: MentalHealthCase) => onRecordCare(item, { previous: followUps.find(({ issue }) => issue) });

  const scrollToWorkspace = () => {
    window.requestAnimationFrame(() => {
      workspaceRef.current?.scrollIntoView({ block: "start" });
    });
  };
  const openDetail = (referralId: string) => {
    setSelectedReferralId(referralId);
    setDetailOpen(true);
    scrollToWorkspace();
  };
  const closeDetail = () => {
    setDetailOpen(false);
    scrollToWorkspace();
  };

  return (
    <div ref={workspaceRef} className="scroll-mt-20 space-y-6">
      {showDetail && !content ? null : (
        <WorkspaceHeading title={copy.title} description={copy.subtitle} actions={action} />
      )}

      {tabs && (!showDetail || content) ? tabs : null}
      {content}

      {showDetail && !content ? (
        <button
          type="button"
          onClick={closeDetail}
          className="inline-flex min-h-10 items-center gap-2 rounded-xl px-1 text-sm font-bold text-slate-600 transition-colors hover:text-[#0057A8]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          กลับรายชื่อ
        </button>
      ) : null}

      {content || showDetail ? null : (
        <RosterTableCard toolbar={<RosterSearchInput value={searchQuery} onChange={setSearchQuery} aria-label={`ค้นหาใน${copy.title}`} placeholder="ค้นหาชื่อ รหัส หรือชั้นปี" />}>
          <RecordTable
            label={copy.title} items={pageItems} rowKey={({ referralId }) => referralId} actionsWidth={isQueue ? "22%" : "14%"}
            emptyMessage={searchQuery.trim() ? "ไม่พบรายชื่อที่ค้นหา" : copy.emptyList}
            columns={[
              { key: "student", label: "นักศึกษา", width: isQueue ? "22%" : "26%", render: (item) => (
                <>
                  <RosterPersonCell name={item.name} meta={studentLine(item.maskedStudentId, item.year)} onClick={() => openDetail(item.referralId)} />
                  {item.isUrgent ? <span className={`${STATUS_BADGE_COMPACT} ${URGENT_BADGE_CLASS} mt-1.5`}>ด่วน</span> : null}
                </>
              ) },
              isQueue
                ? { key: "reason", label: "เรื่อง", width: "26%", render: (item) => <p className="line-clamp-2">{stripSeedMarkers(item.reason) || item.reason}</p> }
                : { key: "now", label: "ตอนนี้", width: "28%", render: (item) => <CaseNow step={stepOf(item)} /> },
              { key: "risk", label: "ผลประเมิน", width: isQueue ? "14%" : "16%", render: (item) => {
                const risk = getRiskClasses(item.riskLevel);
                return <span className={`${STATUS_BADGE_COMPACT} ${risk.badge}`}>{risk.label}</span>;
              } },
              isQueue
                ? { key: "sender", label: "ส่งต่อโดย", width: "16%", render: (item) => (
                  <>{nameOrYou(item.advisorName)}<p className="mt-1 text-xs text-slate-600">{formatQueueWait(item.createdAt)}</p>{item.openedToTeamAt ? <p className="text-xs text-slate-600">{getCaseStatusLabel(item)}</p> : null}</>
                ) }
                : { key: "care", label: "การติดตาม", width: "16%", render: (item) => <CareStatusBadge status={item.careLevel ?? "UNSET"} /> },
            ]}
            actions={(item) => isQueue ? (
              <>
                <button type="button" onClick={() => openDetail(item.referralId)} aria-label={`อ่านเรื่องของ ${item.name}`} className={UI_ACTION_SECONDARY_COMPACT}>อ่าน</button>
                <button type="button" disabled={actionBusy} onClick={() => void onAcceptCase(item.referralId)} aria-label={`รับเคส ${item.name}`} className={UI_ACTION_PRIMARY_COMPACT}>
                  {busyReferralId === item.referralId ? "กำลังรับเคส..." : "รับเคส"}
                </button>
              </>
            ) : <button type="button" onClick={() => openDetail(item.referralId)} aria-label={`เปิดเคส ${item.name}`} className={UI_ACTION_PRIMARY_COMPACT}>เปิดเคส</button>}
          />
          {pagination.totalPages > 1 ? (
            <ListPaginationFooter
              total={pagination.total} rangeStart={pagination.rangeStart} rangeEnd={pagination.rangeEnd} currentPage={pagination.currentPage}
              canGoPrev={pagination.canGoPrev} canGoNext={pagination.canGoNext}
              onPrev={() => pagination.setCurrentPage((prev) => Math.max(1, prev - 1))} onNext={() => pagination.setCurrentPage((prev) => prev + 1)}
            />
          ) : null}
        </RosterTableCard>
      )}

      {content ? null : <div>
        {selectedCase ? (
          <section
            aria-label="รายละเอียดเคส"
            className={`min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5`}
          >
            <div className="space-y-5">
              <div className="-mx-1 space-y-3 bg-white px-1 pb-3 xl:sticky xl:top-0 xl:z-10">
                <div className="flex flex-wrap items-start gap-x-5 gap-y-3">
                  <div className="flex min-w-0 flex-[1_1_16rem] items-start gap-3">
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#0057A8] text-lg font-bold text-white">
                      {getNameInitials(selectedCase.name, "นศ")}
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="min-w-0 break-words text-lg font-bold text-slate-900">{selectedCase.name}</h3>
                        {selectedRisk ? (
                          <span className={`${STATUS_BADGE_COMPACT} whitespace-nowrap ${selectedRisk.badge}`}>
                            {riskText(selectedCase.riskLevel, selectedRisk.label)}
                          </span>
                        ) : null}
                        {isQueue && selectedCase.openedToTeamAt ? (
                          <span className={`${STATUS_BADGE_COMPACT} ${UI_STATUS_PENDING}`}>เปิดให้ทีมรับแล้ว</span>
                        ) : null}
                        {selectedCase.isUrgent ? (
                          <span className={`${STATUS_BADGE_COMPACT} ${URGENT_BADGE_CLASS}`}>ด่วน</span>
                        ) : null}
                      </div>
                      <p className="mt-1 flex flex-wrap gap-x-1 text-sm text-slate-600">
                        <span className="whitespace-nowrap">{selectedCase.maskedStudentId}</span>
                        <span className="whitespace-nowrap">· ชั้นปี {selectedCase.year}</span>
                      </p>
                      <p className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs leading-relaxed text-slate-600">
                        <span className="min-w-0 break-words">{selectedCase.openedBySelf ? "คุณเปิดเคสนี้เอง" : `ส่งต่อโดย ${nameOrYou(selectedCase.advisorName)}`}</span>
                        {isQueue ? <span>{formatQueueWait(selectedCase.createdAt)}</span> : null}
                      </p>
                    </div>
                  </div>
                  <div className="flex max-w-full flex-wrap gap-2">
                    {isQueue ? (
                      <>
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={() => void onCloseCase(selectedCase.referralId)}
                          className={UI_ACTION_SECONDARY_COMPACT}
                        >
                          ไม่รับเคสนี้
                        </button>
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={() => void onAcceptCase(selectedCase.referralId)}
                          className={`${UI_ACTION_PRIMARY_COMPACT}`}
                        >
                          {busyReferralId === selectedCase.referralId ? "กำลังรับเคส..." : "รับเคส"}
                        </button>
                      </>
                    ) : recordInStep ? null : (
                      <button type="button" disabled={actionBusy} onClick={() => recordCare(selectedCase)} className={UI_ACTION_SECONDARY_COMPACT}>
                        <FileText className="size-4" aria-hidden="true" /> บันทึกการดูแล
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {nextStep ? (
                <section aria-label="สิ่งที่ต้องทำตอนนี้" className="space-y-4">
                  <StageTrack stages={CASE_STAGES} current={caseStage(selectedCase)} label="ขั้นของเคส" />
                  <div className={`rounded-xl p-4 ${nextStep.mine ? "bg-blue-50" : "bg-slate-50"}`}>
                    <p className="text-xs font-semibold text-slate-600">{nextStep.mine ? "สิ่งที่ต้องทำตอนนี้" : "สถานะตอนนี้"}</p>
                    <p className="mt-0.5 text-base font-bold text-slate-900">{nextStep.title}</p>
                    <p className="mt-1 text-sm text-slate-700">{nextStep.hint}</p>
                    {selectedCase.careLevel ? (
                      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
                        <CareStatusBadge status={selectedCase.careLevel} label={careLevelText(selectedCase.careLevel)} />
                        {nextStep.title.includes("ติดตาม") ? null : <FollowUpDueText dueAt={selectedCase.followUpDueAt} className="text-sm" />}
                      </div>
                    ) : null}
                    {nextStep.kind === "OUTCOME" || nextStep.kind === "TODAY" ? (
                      <div className="mt-3">
                        <AppointmentRow
                          title={nextStep.kind === "OUTCOME" ? "นัดที่ผ่านมา" : "นัดวันนี้"} appointment={(awaitingAppointment ?? scheduledAppointment)!}
                          today={today} disabled={actionBusy} onSelect={onUpdateAppointmentStatus}
                          onReschedule={onReschedule && scheduledAppointment ? () => onReschedule(selectedCase, scheduledAppointment) : undefined}
                        />
                      </div>
                    ) : null}
                    {bookable ? (
                      <div className="mt-3 flex flex-wrap gap-2">
                        {recordInStep ? (
                          <button type="button" disabled={actionBusy} onClick={() => recordCare(selectedCase)} className={UI_ACTION_PRIMARY_COMPACT}>บันทึกการดูแล</button>
                        ) : null}
                        {scheduledAppointment ? null : (
                          <button type="button" disabled={actionBusy} onClick={() => openAppointmentModal(selectedCase)} className={nextStep.kind === "BOOK" ? UI_ACTION_PRIMARY_COMPACT : UI_ACTION_SECONDARY_COMPACT}>
                            <CalendarDays className="h-4 w-4" aria-hidden="true" /> นัดหมาย
                          </button>
                        )}
                      </div>
                    ) : null}
                    {nextStep.kind === "CLOSE" ? (
                      <button type="button" disabled={actionBusy} onClick={() => void onCloseCase(selectedCase.referralId)} className={`${UI_ACTION_PRIMARY_COMPACT} mt-3`}>ปิดเคส</button>
                    ) : null}
                  </div>
                </section>
              ) : null}

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                <p className={fieldLabelClass}>{selectedCase.openedBySelf ? "เรื่องที่ต้องดูแล" : "เหตุผลส่งต่อ"}</p>
                <p className="mt-1 text-sm text-slate-800">
                  {stripSeedMarkers(selectedCase.reason) || selectedCase.reason}
                </p>
                {selectedCase.preferredChannel ? (
                  <p className="mt-2 text-sm font-semibold text-slate-800">รูปแบบที่นักศึกษาขอ · {resolvePreferredChannelLabel(selectedCase.preferredChannel)}</p>
                ) : null}
              </div>

              {isQueue ? (
                <p className="text-sm text-slate-600">เบอร์ติดต่อของนักศึกษาจะแสดงหลังคุณรับเคส</p>
              ) : !history ? (
                <p className="text-sm text-slate-600">{historyError ? "โหลดเบอร์ติดต่อไม่สำเร็จ กดลองโหลดอีกครั้งด้านล่าง" : "กำลังโหลดเบอร์ติดต่อ"}</p>
              ) : (
                <StudentContactPanel
                  email={history?.student.email}
                  phone={history?.student.phone}
                  guardianPhone={history?.student.guardianPhone}
                  compact
                />
              )}

              {!isQueue && nextStep?.kind !== "TODAY" && (scheduledAppointment || !bookable) ? (
                <section aria-label="นัดหมายของเคสนี้" className="space-y-4 rounded-xl border border-slate-200 p-4">
                  {scheduledAppointment ? (
                    <AppointmentRow title="นัดถัดไป" appointment={scheduledAppointment} today={today} disabled={actionBusy} onSelect={onUpdateAppointmentStatus}
                      onReschedule={onReschedule ? () => onReschedule(selectedCase, scheduledAppointment) : undefined} />
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p className="text-sm font-semibold text-slate-900">นัดถัดไป</p>
                        <p className="mt-1 text-sm text-slate-600">ยังไม่มีนัดหมาย</p>
                      </div>
                      <button type="button" disabled={actionBusy} onClick={() => openAppointmentModal(selectedCase)} className={UI_ACTION_SECONDARY_COMPACT}>
                        <CalendarDays className="h-4 w-4" aria-hidden="true" /> นัดหมาย
                      </button>
                    </div>
                  )}
                </section>
              ) : null}

              {!isQueue ? (
                <CarePlanPanel
                  key={`plan-${selectedCase.referralId}`}
                  basePath="/api/mental-health"
                  referralId={selectedCase.referralId}
                  studentName={selectedCase.name}
                />
              ) : null}

              <div className="flex flex-wrap gap-2" role="tablist" aria-label="ประวัติของนักศึกษา">
                {panels.map((item) => {
                  const active = panel === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setPanel(item.id)}
                      className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${
                        active
                          ? "border-slate-800 bg-slate-800 text-white"
                          : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>

              {historyLoading && !history ? (
                <InlineLoader variant="list" label="กำลังโหลดประวัติการดูแล" />
              ) : historyError ? (
                <div className="space-y-3 py-8 text-center">
                  <p className="text-sm font-medium text-red-700">{historyError}</p>
                  <button
                    type="button"
                    onClick={() => setHistoryReloadKey((value) => value + 1)}
                    className="inline-flex items-center justify-center rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    ลองโหลดอีกครั้ง
                  </button>
                </div>
              ) : !history ? (
                <p className="py-8 text-center text-sm text-slate-600">ยังไม่มีประวัติ</p>
              ) : (
                <div className="min-h-[16rem]">
                  {panel === "care" ? (
                    careEntries.length === 0 ? (
                      isQueue ? (
                        <EmptyBlock
                          title="เปิดดูบันทึกได้หลังรับเคส"
                          description="ตอนนี้ดูผลประเมินและประวัติได้ก่อน"
                        />
                      ) : (
                        <EmptyBlock title="ยังไม่มีประวัติการดูแล" description="พบหรือโทรหานักศึกษาแล้ว กดบันทึกการดูแล" />
                      )
                    ) : (
                      <CareHistory key={historyReferralId} entries={careEntries} />
                    )
                  ) : null}

                  {panel === "appointments" ? (
                    history.appointments.length === 0 ? (
                      isQueue ? (
                        <EmptyBlock
                          title="ยังไม่มีนัดหมาย"
                          description="นัดหมายได้หลังรับเคส"
                        />
                      ) : (
                        <EmptyBlock title="ยังไม่มีนัดหมาย" />
                      )
                    ) : (
                      <ul className="max-h-[28rem] space-y-3 overflow-y-auto pr-1">
                        {history.appointments.map((item) => (
                          <li key={item.id} className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div>
                                <p className="text-sm font-bold text-slate-900">
                                  {formatThaiDate(item.date)} · {item.time || "—"}
                                </p>
                                <p className="mt-1 text-xs text-slate-600 [overflow-wrap:anywhere]">{item.location}</p>
                                <p className="mt-1 text-xs text-slate-600">โดย {nameOrYou(item.providerName)}</p>
                              </div>
                              <span className={`${STATUS_BADGE_COMPACT} ${item.status === "AWAITING_OUTCOME" ? UI_STATUS_PENDING : UI_STATUS_NEUTRAL}`}>
                                {appointmentStatusLabel[item.status] || "ไม่ทราบสถานะ"}
                              </span>
                            </div>
                            {item.note ? <p className="mt-2 text-sm text-slate-700">{item.note}</p> : null}
                          </li>
                        ))}
                      </ul>
                    )
                  ) : null}

                  {panel === "overview" ? (
                    <div className="space-y-4">
                      <div className="grid gap-2 sm:grid-cols-3">
                        <SummaryChip
                          icon={<ClipboardList size={14} />}
                          label="คะแนนล่าสุด"
                          value={history.student.latestScore === null ? "—" : String(history.student.latestScore)}
                          hint={history.student.latestInstrument ? instrumentText(history.student.latestInstrument) : "ยังไม่มีผลประเมิน"}
                        />
                        <SummaryChip
                          icon={<ArrowRightLeft size={14} />}
                          label="เคยถูกส่งต่อ"
                          value={`${history.referrals.total} ครั้ง`}
                          hint={`ยังไม่ปิด ${history.referrals.open}`}
                        />
                        <SummaryChip
                          icon={<Users size={14} />}
                          label="เคยปรึกษาอาจารย์"
                          value={`${history.consultationTotal} ครั้ง`}
                        />
                      </div>

                      <AssessmentTimelineList
                        key={historyReferralId}
                        entries={history.assessmentTimeline}
                        formatThaiDate={formatThaiDate}
                        paginate
                      />

                      <section aria-label="กิจกรรมล่าสุด" className="min-w-0 rounded-xl border border-slate-200 bg-slate-50 p-4">
                        <h4 className="mb-2 text-sm font-bold text-slate-900">กิจกรรมล่าสุด</h4>
                        {history.activity.length === 0 ? (
                          <p className="text-sm text-slate-600">ยังไม่มีกิจกรรม</p>
                        ) : (
                          <ol className="space-y-2" start={activityPagination.rangeStart}>
                            {activityPagination.pageItems.map((item) => {
                              const status = presentActivityStatus(item.kind, item.status);
                              return (
                                <li key={item.id} className="rounded-lg border border-slate-200 bg-white px-3 py-2.5">
                                  <div className="flex flex-wrap items-start justify-between gap-2">
                                    <div className="min-w-0 flex-1 basis-32 [overflow-wrap:anywhere]">
                                      <p className="text-[11px] font-semibold text-slate-600">{item.type}</p>
                                      <p className="mt-0.5 text-sm font-semibold text-slate-900">
                                        {instrumentText(item.topic) || "—"}
                                      </p>
                                      <p className="mt-1 text-[11px] text-slate-600">
                                        {item.actorName ? `โดย ${nameOrYou(item.actorName)}` : null}
                                        {item.actorName ? " · " : null}
                                        <span className="tabular-nums">{formatWhen(item.date)}</span>
                                      </p>
                                    </div>
                                    <div className="flex shrink-0 flex-col items-end gap-1">
                                      {status ? (
                                        <span
                                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${activityStatusBadgeClass[status.tone]}`}
                                        >
                                          {status.label}
                                        </span>
                                      ) : (
                                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                                          บันทึกแล้ว
                                        </span>
                                      )}
                                      {item.isUrgent ? (
                                        <span className="text-[10px] font-semibold text-rose-700">เร่งด่วน</span>
                                      ) : null}
                                    </div>
                                  </div>
                                </li>
                              );
                            })}
                          </ol>
                        )}
                        {activityPagination.totalPages > 1 ? (
                          <ListPaginationFooter
                            {...activityPagination}
                            className="mt-3"
                            onPrev={() => activityPagination.setCurrentPage((page) => page - 1)}
                            onNext={() => activityPagination.setCurrentPage((page) => page + 1)}
                          />
                        ) : null}
                      </section>
                    </div>
                  ) : null}
                </div>
              )}

              {isQueue ? null : (
                <section aria-label="จบการดูแลเคสนี้" className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
                  <div>
                    {history && selectedRisk ? (
                      <CareSummaryButton item={selectedCase} riskLabel={selectedRisk.label} entries={careEntries} appointments={history.appointments} assessments={history.assessmentTimeline} />
                    ) : null}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {onReferHospital ? (
                      <button type="button" disabled={actionBusy} className={UI_ACTION_SECONDARY_COMPACT} onClick={() => onReferHospital(selectedCase.referralId)}>ส่งต่อโรงพยาบาล</button>
                    ) : null}
                    {nextStep?.kind === "CLOSE" ? null : (
                      <button type="button" disabled={actionBusy} onClick={() => void onCloseCase(selectedCase.referralId)} className={UI_ACTION_SECONDARY_COMPACT}>ปิดเคส</button>
                    )}
                  </div>
                </section>
              )}
            </div>
          </section>
        ) : null}
      </div>}
    </div>
  );
}

/** บอกว่าป้ายนี้มาจากผลประเมิน ไม่ใช่สีการติดตามที่ผู้ดูแลเลือก */
const riskText = (level: MentalHealthCase["riskLevel"], label: string) => level === "none" ? label : `ผลประเมิน${label}`;

/** สิ่งที่ต้องทำต่อของเคสในรายชื่อ ตัวหนาเมื่อผู้ดูแลต้องลงมือ */
function CaseNow({ step }: { step: CaseNextStep }) {
  const urgent = step.kind === "OUTCOME" || step.kind === "FOLLOW_UP";
  return <p className={`text-sm ${urgent ? "font-semibold text-red-700" : step.mine ? "font-semibold text-slate-900" : "text-slate-600"}`}>{step.title}</p>;
}

function SummaryChip({
  icon,
  label,
  value,
  hint,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  hint?: string;
}) {
  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5">
      <p className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-600">
        {icon}
        {label}
      </p>
      <p className="mt-1 text-lg font-bold tabular-nums text-slate-900">{value}</p>
      {hint ? <p className="truncate text-xs text-slate-600">{hint}</p> : null}
    </div>
  );
}

function EmptyBlock({
  title,
  description,
}: {
  title: string;
  description?: string;
}) {
  return (
    <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-10 text-center">
      <p className="text-sm font-bold text-slate-800">{title}</p>
      {description ? <p className="mt-1 text-sm text-slate-600">{description}</p> : null}
    </div>
  );
}
