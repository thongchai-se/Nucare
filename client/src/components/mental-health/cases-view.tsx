"use client";

import { InlineLoader } from "@/components/ui/page-loader";
import { CARE_ACTIVITY_LABELS, CARE_PROGRESS_LABELS, type CareActivityType, type CareProgress } from "@/lib/care-record";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowLeft,
  ArrowRightLeft,
  CalendarDays,
  ClipboardList,
  FileText,
  Search,
  Users,
} from "lucide-react";
import { CareStatusBadge, FollowUpDueText } from "@/components/care-status-badge";
import { CarePlanPanel } from "@/components/care-plan-panel";
import { CaseFollowUpPanel } from "@/components/case-follow-up-panel";
import { StudentContactPanel } from "@/components/student-contact-panel";
import { AssessmentTimelineList, type AssessmentTimelineEntry } from "@/components/assessment/assessment-timeline-panel";
import { ConfirmSubmitLabel } from "@/components/ui/confirm-submit-label";
import { ListPaginationFooter } from "@/components/ui/list-pagination-footer";
import { useListPagination } from "@/hooks/use-list-pagination";
import api from "@/lib/axios";
import { getApiErrorMessage } from "@/lib/api-error";
import {
  activityStatusBadgeClass,
  presentActivityStatus,
} from "@/lib/activity-status-display";
import { presentClinicalNote } from "@/lib/clinical-note-display";
import { stripSeedMarkers } from "@/lib/history-display";
import { getNameInitials } from "@/lib/name-prefix";
import { resolvePreferredChannelLabel } from "@/lib/student-dashboard";
import { STATUS_BADGE_COMPACT, URGENT_BADGE_CLASS } from "@/lib/status-badge";
import { UI_ACTION_DANGER_COMPACT, UI_ACTION_PRIMARY_COMPACT, UI_ACTION_SECONDARY_COMPACT, UI_PAGE_DESCRIPTION, UI_PAGE_TITLE, UI_STATUS_NEUTRAL, UI_STATUS_PENDING } from "@/lib/ui-classes";
import { formatAppointmentWhen, getAvailableOutcomes } from "./case-appointments";
import type { MentalHealthAppointment, MentalHealthAppointmentOutcome, MentalHealthCase, RiskClasses } from "./types";

const outcomeButtons: Record<MentalHealthAppointmentOutcome, { label: string; className: string }> = {
  COMPLETED: { label: "พบแล้ว", className: UI_ACTION_PRIMARY_COMPACT },
  NO_SHOW: { label: "ไม่มาตามนัด", className: UI_ACTION_SECONDARY_COMPACT },
  CANCELLED: { label: "ยกเลิกนัด", className: UI_ACTION_DANGER_COMPACT },
};

/** แถวนัดหนึ่งรายการพร้อมปุ่มบันทึกผลที่ทำได้ในวันนั้น */
export function AppointmentRow({ appointment, today, disabled, title, onSelect, onOpen }: {
  appointment: MentalHealthAppointment;
  today: string;
  disabled: boolean;
  title: string;
  onSelect: (appointment: MentalHealthAppointment, status: MentalHealthAppointmentOutcome) => void;
  onOpen?: () => void;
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
      <div className="flex flex-wrap gap-2" role="group" aria-label={`บันทึกผลนัดของ ${appointment.studentName}`}>
        {getAvailableOutcomes(appointment, today).map((status) => (
          <button key={status} type="button" disabled={disabled} onClick={() => onSelect(appointment, status)} className={outcomeButtons[status].className}>
            {outcomeButtons[status].label}
          </button>
        ))}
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
  careSessions: Array<{
    id: string;
    sessionDate: string;
    activityType: CareActivityType | null;
    progress: CareProgress | null;
    summary: string;
    interventionPlan: string;
    confidentialNotes: string | null;
    providerName: string;
  }>;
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
  openCareModal: (item: MentalHealthCase) => void;
  openAppointmentModal: (item: MentalHealthCase) => void;
  onUpdateAppointmentStatus: (appointment: MentalHealthAppointment, status: MentalHealthAppointmentOutcome) => void;
  scheduledAppointmentsByReferral: ReadonlyMap<string, MentalHealthAppointment>;
  awaitingAppointmentsByReferral: ReadonlyMap<string, MentalHealthAppointment>;
  today: string;
  /** งานที่ต้องเห็นก่อนรายชื่อ — ซ่อนบนจอแคบเมื่อเปิดรายละเอียดเคส */
  banner?: ReactNode;
  /** เนื้อหาท้ายรายการ ซ่อนบนจอแคบเมื่อเปิดเคสอยู่ */
  footer?: ReactNode;
  /** ปุ่มหลักของหน้า วางข้างช่องค้นหา */
  action?: ReactNode;
  updatingAppointment: boolean;
  onAcceptCase: (referralId: string) => void | Promise<void>;
  onCloseCase: (referralId: string) => void | Promise<void>;
  onFollowUpSaved?: () => void | Promise<void>;
  onReferHospital?: (referralId: string) => void;
  busyReferralId?: string | null;
  initialReferralId?: string | null;
};

const workspaceCopy: Record<CasesWorkspaceMode, { title: string; subtitle: string; emptyList: string; emptyHint: string }> = {
  queue: {
    title: "คิวรอรับเคส",
    subtitle: "เลือกรายชื่อ อ่านเหตุผล แล้วกดรับเคส",
    emptyList: "ยังไม่มีคิวรอรับเคส",
    emptyHint: "เคสที่ส่งต่อเข้ามาใหม่จะแสดงที่นี่",
  },
  cases: {
    title: "เคสที่ดูแล",
    subtitle: "เลือกรายชื่อเพื่อนัดหมายและบันทึกหลังพบ",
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

/** เวิร์กสเปซคิวหรือเคสแบบ master–detail — รายชื่อซ้าย ประวัติ/นัด/บันทึกขวา */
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
  openCareModal,
  openAppointmentModal,
  onUpdateAppointmentStatus,
  scheduledAppointmentsByReferral,
  awaitingAppointmentsByReferral,
  today,
  banner = null,
  footer = null,
  action = null,
  updatingAppointment,
  onAcceptCase,
  onCloseCase,
  onFollowUpSaved = () => undefined,
  onReferHospital,
  busyReferralId = null,
  initialReferralId = null,
}: CasesViewProps) {
  const copy = workspaceCopy[mode];
  const isQueue = mode === "queue";
  const actionBusy = Boolean(busyReferralId) || updatingAppointment;
  const pagination = useListPagination(filteredActiveCases, searchQuery, isQueue ? { fixedRowsPerPage: 12 } : {
    reservedHeightDesktop: 304,
    estimatedRowHeightDesktop: 92,
    minRowsDesktop: 3,
    maxRowsDesktop: 8,
    reservedHeightMobile: 500,
    estimatedRowHeightMobile: 92,
    maxRowsMobile: 5,
  });
  const pageItems = pagination.pageItems;
  const { rowsPerPage, setCurrentPage } = pagination;
  const linkedReferralIndex = initialReferralId && !searchQuery
    ? filteredActiveCases.findIndex((item) => item.referralId === initialReferralId)
    : -1;

  const [selectedReferralId, setSelectedReferralId] = useState<string | null>(initialReferralId);
  // จอแคบแสดงทีละส่วน: รายชื่อ หรือรายละเอียดของเคสที่เลือก
  const [detailOpen, setDetailOpen] = useState(Boolean(initialReferralId));
  const workspaceRef = useRef<HTMLDivElement | null>(null);
  const [historyResult, setHistoryResult] = useState<{ referralId: string; data: StudentHistoryResponse } | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [historyReloadKey, setHistoryReloadKey] = useState(0);
  const [panel, setPanel] = useState<HistoryPanel>(isQueue ? "overview" : "care");
  const [revealedConfidentialIds, setRevealedConfidentialIds] = useState<Record<string, boolean>>({});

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

  const selectedCase =
    filteredActiveCases.find((item) => item.referralId === selectedReferralId) ??
    filteredActiveCases[0] ??
    null;
  const historyReferralId = selectedCase?.referralId;
  const showDetail = detailOpen && Boolean(selectedCase) && selectedCase?.referralId === selectedReferralId;
  const scheduledAppointment = historyReferralId ? scheduledAppointmentsByReferral.get(historyReferralId) : undefined;
  const awaitingAppointment = historyReferralId ? awaitingAppointmentsByReferral.get(historyReferralId) : undefined;
  const scheduledAppointmentId = scheduledAppointment?.id;
  const awaitingAppointmentId = awaitingAppointment?.id;
  const history = historyResult && historyResult.referralId === historyReferralId ? historyResult.data : null;
  const activityPagination = useListPagination(history?.activity ?? [], historyReferralId ?? "", { fixedRowsPerPage: 8 });

  useEffect(() => {
    setRevealedConfidentialIds({});
  }, [historyReferralId]);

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
        const response = await api.get<StudentHistoryResponse>(
          `/api/mental-health/referrals/${historyReferralId}/history`
        );
        if (!cancelled) {
          setHistoryResult({ referralId: historyReferralId, data: response.data });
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
  }, [historyReloadKey, historyReferralId, scheduledAppointmentId, awaitingAppointmentId, selectedCase?.careSessionCount, selectedCase?.status]);

  const formatWhen = formatThaiDateTime ?? ((value: string) => formatThaiDate(value));

  const careCount = history?.careSessions.length ?? 0;
  const appointmentCount = history?.appointments.length ?? 0;
  const careTab = { id: "care" as const, label: careCount ? `บันทึกหลังพบ (${careCount})` : "บันทึกหลังพบ" };
  const appointmentsTab = { id: "appointments" as const, label: appointmentCount ? `ประวัตินัด (${appointmentCount})` : "ประวัตินัด" };
  const overviewTab = { id: "overview" as const, label: "ผลประเมินและประวัติ" };
  const panels: Array<{ id: HistoryPanel; label: string }> = isQueue
    ? [overviewTab, careTab, appointmentsTab]
    : [careTab, appointmentsTab, overviewTab];

  const selectedRisk = selectedCase ? getRiskClasses(selectedCase.riskLevel) : null;

  const scrollToWorkspace = () => {
    window.requestAnimationFrame(() => {
      if (window.matchMedia("(max-width: 1279px)").matches) workspaceRef.current?.scrollIntoView({ block: "start" });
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
      <div className={`${showDetail ? "hidden xl:flex" : "flex"} ui-split-row flex-col gap-4 sm:flex-row sm:items-end sm:justify-between`}>
        <div>
          <h1 className={UI_PAGE_TITLE}>{copy.title}</h1>
          <p className={UI_PAGE_DESCRIPTION}>{copy.subtitle}</p>
        </div>
        <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row sm:items-center">
          {action}
          <div className="w-full sm:w-80">
          <label className="sr-only" htmlFor={`mh-${mode}-search`}>
            ค้นหารายชื่อ
          </label>
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-600" />
            <input
              id={`mh-${mode}-search`}
              type="search"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="ค้นหาชื่อ รหัส หรือชั้นปี"
              className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-9 pr-4 text-sm text-slate-800 outline-none placeholder:text-slate-500 focus:ring-2 focus:ring-blue-500"
            />
          </div>
          </div>
        </div>
      </div>

      {banner ? <div className={showDetail ? "hidden xl:block" : ""}>{banner}</div> : null}

      {showDetail ? (
        <button
          type="button"
          onClick={closeDetail}
          className="inline-flex min-h-10 items-center gap-2 rounded-xl px-1 text-sm font-bold text-slate-600 transition-colors hover:text-[#0057A8] xl:hidden"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          กลับรายชื่อ
        </button>
      ) : null}

      <div className={`grid items-start gap-4 ${selectedCase ? "xl:grid-cols-[minmax(0,20rem)_minmax(0,1fr)]" : ""}`}>
        <section aria-label={copy.title} className={`${showDetail ? "hidden xl:block" : ""} min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm`}>
          <p className="border-b border-slate-200 px-4 py-3 text-sm font-bold text-slate-800">
            {filteredActiveCases.length.toLocaleString()} รายการ
          </p>
          <div className="space-y-1 p-2">
            {pageItems.map((item) => {
              const risk = getRiskClasses(item.riskLevel);
              const selected = selectedCase?.referralId === item.referralId;
              return (
                <button
                  key={item.referralId}
                  type="button"
                  aria-current={selected ? "true" : undefined}
                  onClick={() => openDetail(item.referralId)}
                  className={`flex w-full items-start gap-3 rounded-xl px-3 py-3 text-left transition ${
                    selected ? "hover:bg-slate-50 xl:bg-blue-50 xl:ring-1 xl:ring-blue-200" : "hover:bg-slate-50"
                  }`}
                >
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#0057A8] text-sm font-bold text-white">
                    {getNameInitials(item.name, "นศ")}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-bold text-slate-900">{item.name}</p>
                    <p className="mt-0.5 text-xs text-slate-600">
                      {item.maskedStudentId}{item.year && item.year !== "-" ? ` · ปี ${item.year}` : ""}
                      {isQueue ? ` · ${formatQueueWait(item.createdAt)}` : null}
                    </p>
                    {isQueue && item.reason ? (
                      <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-slate-700">
                        {stripSeedMarkers(item.reason) || item.reason}
                      </p>
                    ) : null}
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      {isQueue && item.isUrgent ? (
                        <span className={`${STATUS_BADGE_COMPACT} ${URGENT_BADGE_CLASS}`}>ด่วน</span>
                      ) : null}
                      <span className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold ${risk.badge}`}>
                        {risk.label}
                      </span>
                      <span
                        className={`text-xs font-semibold ${
                          isQueue || awaitingAppointmentsByReferral.has(item.referralId)
                            ? "text-amber-800"
                            : scheduledAppointmentsByReferral.has(item.referralId)
                              ? "text-blue-800"
                              : "text-slate-600"
                        }`}
                      >
                        {getCaseStatusLabel(item)}
                      </span>
                    </div>
                    {isQueue || (!item.careLevel && !item.followUpDueAt) ? null : (
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        {item.careLevel ? <CareStatusBadge status={item.careLevel} /> : null}
                        <FollowUpDueText dueAt={item.followUpDueAt} />
                      </div>
                    )}
                  </div>
                </button>
              );
            })}
            {filteredActiveCases.length === 0 ? (
              <div className="px-3 py-10 text-center text-sm text-slate-600">
                <p className="font-semibold text-slate-800">{searchQuery.trim() ? "ไม่พบรายชื่อที่ค้นหา" : copy.emptyList}</p>
                <p className="mt-1">{searchQuery.trim() ? "ลองค้นด้วยชื่อหรือรหัสนักศึกษา" : copy.emptyHint}</p>
              </div>
            ) : null}
          </div>
          {pagination.totalPages > 1 ? (
            <ListPaginationFooter
              total={pagination.total}
              rangeStart={pagination.rangeStart}
              rangeEnd={pagination.rangeEnd}
              currentPage={pagination.currentPage}
              canGoPrev={pagination.canGoPrev}
              canGoNext={pagination.canGoNext}
              onPrev={() => pagination.setCurrentPage((prev) => Math.max(1, prev - 1))}
              onNext={() => pagination.setCurrentPage((prev) => prev + 1)}
              showSummary={false}
            />
          ) : null}
        </section>

        {selectedCase ? (
          <section
            aria-label="รายละเอียดเคส"
            className={`${showDetail ? "" : "hidden xl:block"} min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5`}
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
                            {selectedRisk.label}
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
                        <span className="min-w-0 break-words">{selectedCase.openedBySelf ? "คุณเปิดเคสนี้เอง" : `ส่งต่อโดย ${selectedCase.advisorName}`}</span>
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
                          onClick={() => void onAcceptCase(selectedCase.referralId)}
                          className={`${UI_ACTION_PRIMARY_COMPACT} px-3 py-2`}
                        >
                          <ConfirmSubmitLabel busy={busyReferralId === selectedCase.referralId}>
                            {busyReferralId === selectedCase.referralId ? "กำลังรับเคส..." : "รับเคส"}
                          </ConfirmSubmitLabel>
                        </button>
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={() => void onCloseCase(selectedCase.referralId)}
                          className={UI_ACTION_SECONDARY_COMPACT}
                        >
                          ไม่รับเคสนี้
                        </button>
                      </>
                    ) : (
                      <>
                        <button type="button" disabled={actionBusy} onClick={() => openCareModal(selectedCase)} className={UI_ACTION_SECONDARY_COMPACT}>
                          <FileText className="size-4" aria-hidden="true" /> บันทึกหลังพบ
                        </button>
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={() => void onCloseCase(selectedCase.referralId)}
                          className={UI_ACTION_SECONDARY_COMPACT}
                        >
                          ปิดเคส
                        </button>
                        {onReferHospital ? (
                          <button type="button" disabled={actionBusy} className={UI_ACTION_SECONDARY_COMPACT}
                            onClick={() => onReferHospital(selectedCase.referralId)}>
                            ส่งต่อ รพ. และปิดเคส
                          </button>
                        ) : null}
                      </>
                    )}
                  </div>
                </div>
              </div>

              {!isQueue ? (
                <section aria-label="นัดหมายของเคสนี้" className="space-y-4 rounded-xl border border-slate-200 p-4">
                  {awaitingAppointment ? (
                    <AppointmentRow title="นัดที่ผ่านมา" appointment={awaitingAppointment} today={today} disabled={actionBusy} onSelect={onUpdateAppointmentStatus} />
                  ) : null}
                  {scheduledAppointment ? (
                    <AppointmentRow title="นัดถัดไป" appointment={scheduledAppointment} today={today} disabled={actionBusy} onSelect={onUpdateAppointmentStatus} />
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p className="text-sm font-semibold text-slate-900">นัดถัดไป</p>
                        <p className="mt-1 text-sm text-slate-600">ยังไม่มีนัดหมาย</p>
                      </div>
                      <button type="button" disabled={actionBusy} onClick={() => openAppointmentModal(selectedCase)} className={awaitingAppointment ? UI_ACTION_SECONDARY_COMPACT : UI_ACTION_PRIMARY_COMPACT}>
                        <CalendarDays className="h-4 w-4" aria-hidden="true" /> นัดหมาย
                      </button>
                    </div>
                  )}
                </section>
              ) : null}

              {!isQueue ? (
                <CaseFollowUpPanel
                  key={selectedCase.referralId}
                  basePath="/api/mental-health"
                  item={{ ...selectedCase, studentName: selectedCase.name }}
                  onSaved={onFollowUpSaved}
                />
              ) : null}
              {!isQueue ? (
                <CarePlanPanel
                  key={`plan-${selectedCase.referralId}`}
                  basePath="/api/mental-health"
                  referralId={selectedCase.referralId}
                  studentName={selectedCase.name}
                />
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

              <StudentContactPanel
                email={history?.student.email}
                phone={history?.student.phone}
                guardianPhone={history?.student.guardianPhone}
                compact
              />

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
                    history.careSessions.length === 0 ? (
                      isQueue ? (
                        <EmptyBlock
                          title="เปิดดูบันทึกได้หลังรับเคส"
                          description="ตอนนี้ดูผลประเมินและประวัติได้ก่อน"
                        />
                      ) : (
                        <EmptyBlock title="ยังไม่มีบันทึกหลังพบ" />
                      )
                    ) : (
                      <div>
                        <ul className="max-h-[28rem] space-y-3 overflow-y-auto pr-1">
                          {history.careSessions.map((session) => (
                            <li key={session.id} className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                              <div className="flex flex-wrap items-baseline justify-between gap-2">
                                <p className="text-sm font-bold text-slate-900">{session.providerName}</p>
                                <p className="text-xs tabular-nums text-slate-600">{formatWhen(session.sessionDate)}</p>
                              </div>
                              {session.activityType || session.progress ? (
                                <p className="mt-1 text-xs font-semibold text-slate-700">
                                  {[
                                    session.activityType && CARE_ACTIVITY_LABELS[session.activityType],
                                    session.progress && `อาการ${CARE_PROGRESS_LABELS[session.progress]}`,
                                  ].filter(Boolean).join(" · ")}
                                </p>
                              ) : null}
                              <p className="mt-2 whitespace-pre-wrap text-sm text-slate-800">
                                {presentClinicalNote(session.summary)}
                              </p>
                              <p className="mt-2 whitespace-pre-wrap text-sm text-slate-700">
                                {presentClinicalNote(session.interventionPlan)}
                              </p>
                              {session.confidentialNotes ? (
                                revealedConfidentialIds[session.id] ? (
                                  <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-950">
                                    <span className="font-bold">บันทึกลับ: </span>
                                    {presentClinicalNote(session.confidentialNotes)}
                                  </p>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setRevealedConfidentialIds((current) => ({
                                        ...current,
                                        [session.id]: true,
                                      }))
                                    }
                                    className="mt-2 text-xs font-semibold text-amber-900 underline-offset-2 hover:underline"
                                  >
                                    แสดงบันทึกลับ
                                  </button>
                                )
                              ) : null}
                            </li>
                          ))}
                        </ul>
                      </div>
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
                                <p className="mt-1 text-xs text-slate-600">โดย {item.providerName}</p>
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
                          hint={history.student.latestInstrument || "ยังไม่มีผลประเมิน"}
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
                                        {item.topic || "—"}
                                      </p>
                                      <p className="mt-1 text-[11px] text-slate-600">
                                        {item.actorName ? `โดย ${item.actorName}` : null}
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
            </div>
          </section>
        ) : null}
      </div>

      {footer ? <div className={showDetail ? "hidden xl:block" : ""}>{footer}</div> : null}
    </div>
  );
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
