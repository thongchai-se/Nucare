"use client";

import { AssessmentTimelinePanel } from "@/components/assessment/assessment-timeline-panel";

import { useEffect, useState, type ReactNode } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  ClipboardList,
  MessageSquareWarning,
  Users,
} from "lucide-react";
import { StudentContactPanel } from "@/components/student-contact-panel";
import { EmptyState } from "@/components/ui/empty-state";
import { FilterSummaryChip } from "@/components/ui/filter-summary-chip";
import { InlineAlert } from "@/components/ui/inline-alert";
import { ListPaginationFooter } from "@/components/ui/list-pagination-footer";
import { InlineLoader, LoadingStatus } from "@/components/ui/page-loader";
import {
  RosterMobileCard,
  RosterMobileList,
  RosterPersonCell,
  RosterRow,
  RosterSearchInput,
  RosterSelectFilter,
  RosterTable,
  RosterTableCard,
  RosterTd,
  RosterWideFallback,
  RosterToolbarEnd,
} from "@/components/ui/roster-table";
import api from "@/lib/axios";
import {
  activityStatusBadgeClass,
  presentActivityStatus,
} from "@/lib/activity-status-display";
import { getApiErrorMessage } from "@/lib/api-error";
import { getNameInitials } from "@/lib/name-prefix";
import { STATUS_BADGE_COMPACT, URGENT_BADGE_CLASS } from "@/lib/status-badge";
import { formatStudentIdDisplay } from "@/lib/student-dashboard";
import { STUDY_YEAR_OPTIONS } from "@/lib/study-year";
import { UI_ACTION_SECONDARY_COMPACT } from "@/lib/ui-classes";
import type { ExecutiveYearFilter } from "@/types/executive";
import { formatLastAssessed, RISK_BADGE_CLASS, RISK_LABELS } from "@/lib/risk-labels";

type WellnessSignalItem = {
  code: string;
  labelTh: string;
  shortLabelTh: string;
  occurrenceCount: number;
  lastDetectedAt: string;
  resolvedAt?: string | null;
};

type ExecutiveStudentCard = {
  id: string;
  studentId: string | null;
  name: string;
  year: string;
  section?: string | null;
  email?: string | null;
  phone?: string | null;
  guardianPhone?: string | null;
  riskLevel: "high" | "medium" | "normal" | "none";
  lastAssessment: string | null;
  careRecordCount: number;
  behaviorRecordCount: number;
  latestScore: number | null;
  latestInstrument: string | null;
  wellnessSignals: WellnessSignalItem[];
  /** ต้องติดต่อโดยเร็ว จากแชทเพื่อน AI หรือคำตอบในผลคัดกรองล่าสุด */
  needsContact: boolean;
};

type ConsultationByTeacher = {
  teacherId: string;
  teacherName: string;
  totalCount: number;
  openCount: number;
  closedCount: number;
  lastRequestedAt: string;
};

type DossierActivityItem = {
  id: string;
  kind: "CONSULTATION" | "REFERRAL" | "CARE" | "BEHAVIOR" | "EMERGENCY" | "ASSESSMENT";
  date: string;
  type: string;
  topic: string;
  status: string | null;
  actorName: string;
  isUrgent: boolean;
};

type AssessmentSnapshot = {
  assessedAt: string;
  score: number | null;
  instrument: string;
  riskLevel: ExecutiveStudentCard["riskLevel"];
  urgent: boolean;
};

type ExecutiveStudentDossier = {
  student: ExecutiveStudentCard;
  consultationByTeacher: ConsultationByTeacher[];
  consultationTotal: number;
  referrals: {
    total: number;
    open: number;
    closed: number;
    urgentOpen: number;
    recent: Array<{
      id: string;
      target: string;
      status: string;
      isUrgent: boolean;
      advisorName: string;
      createdAt: string;
    }>;
  };
  emergencies: {
    total: number;
    open: number;
    resolved: number;
    recent: Array<{
      id: string;
      status: string;
      summary: string;
      openedAt: string;
      resolvedAt: string | null;
    }>;
  };
  assessments: AssessmentSnapshot[];
  specializedCareNotes: Array<{
    id: string;
    sessionDate: string;
    summary: string;
    interventionPlan: string;
    providerName: string;
  }>;
  activity: DossierActivityItem[];
};

type RiskFilter = "all" | ExecutiveStudentCard["riskLevel"] | "crisis";
type StudentRosterRow = Pick<ExecutiveStudentCard,
  "id" | "studentId" | "name" | "year" | "riskLevel" | "lastAssessment" | "latestScore" | "latestInstrument" | "needsContact"
>;
type StudentRoster = {
  students: StudentRosterRow[];
  total: number;
  page: number;
  pageSize: number;
  counts: Record<RiskFilter, number>;
};
const emptyRiskCounts: StudentRoster["counts"] = { all: 0, high: 0, medium: 0, normal: 0, none: 0, crisis: 0 };

const riskLabel: Record<ExecutiveStudentCard["riskLevel"], string> = RISK_LABELS;

const riskBadgeClass: Record<ExecutiveStudentCard["riskLevel"], string> = RISK_BADGE_CLASS;

const formatShortDate = (value: string | null | undefined): string => {
  if (!value) {
    return "—";
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "—";
  }
  return new Intl.DateTimeFormat("th-TH", {
    day: "numeric",
    month: "short",
    year: "2-digit",
  }).format(date);
};

type ExecutiveStudentLookupProps = {
  yearFilter?: ExecutiveYearFilter;
  onYearFilterChange?: (value: ExecutiveYearFilter) => void;
  selectedStudentId?: string | null;
  onSelectStudent?: (studentId: string | null) => void;
};

/** รายชื่อนิสิตทั้งคณะแบบตาราง — กดเข้าดูรายละเอียดแบบหน้าที่ปรึกษา */
export function ExecutiveStudentLookup({
  yearFilter = "ALL",
  onYearFilterChange,
  selectedStudentId = null,
  onSelectStudent,
}: ExecutiveStudentLookupProps) {
  const [search, setSearch] = useState("");
  const [riskFilter, setRiskFilter] = useState<RiskFilter>("all");
  const [pageSelection, setPageSelection] = useState<{ scope: string; page: number }>();
  const [reload, setReload] = useState(0);
  const [result, setResult] = useState<{ key: string; scope: string; data?: StudentRoster; failed?: boolean }>();
  const [internalSelectedId, setInternalSelectedId] = useState<string | null>(null);
  const [detailResult, setDetailResult] = useState<{
    studentId: string;
    data?: ExecutiveStudentDossier;
    error?: string;
  }>();

  const selectedId = onSelectStudent ? selectedStudentId : internalSelectedId;
  const trimmedSearch = search.trim().slice(0, 120);
  const keyword = trimmedSearch.length >= 2 ? trimmedSearch : "";
  const filters = new URLSearchParams();
  if (keyword) filters.set("search", keyword);
  if (yearFilter !== "ALL") filters.set("year", yearFilter);
  if (riskFilter !== "all") filters.set("risk", riskFilter);
  const scope = filters.toString();
  const requestPage = pageSelection?.scope === scope ? pageSelection.page : 1;
  filters.set("page", String(requestPage));
  const query = filters.toString();
  const requestKey = `${query}:${reload}`;
  const loading = result?.key !== requestKey;
  const listError = !loading && result?.failed;
  const roster = result?.scope === scope && !result.failed ? result.data : undefined;
  const showRosterPreview = loading && roster?.page !== requestPage;
  const selectedResult = detailResult?.studentId === selectedId ? detailResult : undefined;

  const setSelectedId = (studentId: string | null) => {
    if (onSelectStudent) {
      onSelectStudent(studentId);
      return;
    }
    setInternalSelectedId(studentId);
  };

  useEffect(() => {
    if (selectedId) return;
    const controller = new AbortController();
    setPageSelection((selection) => selection?.scope === scope ? selection : undefined);
    const load = async () => {
      try {
        const options = { signal: controller.signal };
        const { data } = keyword
          ? await api.post<StudentRoster>("/api/executive/students", Object.fromEntries(new URLSearchParams(query)), options)
          : await api.get<StudentRoster>(`/api/executive/students?${query}`, options);
        if (!controller.signal.aborted) setResult({ key: requestKey, scope, data });
      } catch {
        if (!controller.signal.aborted) setResult({ key: requestKey, scope, failed: true });
      }
    };
    const timer = window.setTimeout(load, keyword && requestPage === 1 ? 300 : 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [keyword, query, requestKey, requestPage, scope, selectedId]);

  useEffect(() => {
    if (!selectedId) {
      setDetailResult(undefined);
      return;
    }
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await api.get<ExecutiveStudentDossier>(`/api/executive/students/${encodeURIComponent(selectedId)}`, { signal: controller.signal });
        if (!controller.signal.aborted) setDetailResult({ studentId: selectedId, data: response.data });
      } catch (err) {
        if (!controller.signal.aborted) {
          setDetailResult({ studentId: selectedId, error: getApiErrorMessage(err, "โหลดรายละเอียดไม่สำเร็จ") });
        }
      }
    })();
    return () => controller.abort();
  }, [selectedId]);

  const riskFilters: Array<{ id: RiskFilter; label: string }> = [
    { id: "all", label: "ทั้งหมด" },
    { id: "high", label: RISK_LABELS.high },
    { id: "medium", label: RISK_LABELS.medium },
    { id: "normal", label: RISK_LABELS.normal },
    { id: "none", label: RISK_LABELS.none },
    { id: "crisis", label: "ติดต่อโดยเร็ว" },
  ];

  if (selectedId) {
    return (
      <ExecutiveStudentDetail
        dossier={selectedResult?.data ?? null}
        loading={!selectedResult}
        error={selectedResult?.error ?? ""}
        onBack={() => setSelectedId(null)}
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="กรองความเสี่ยง">
        {riskFilters.map((filter) => (
          <FilterSummaryChip
            key={filter.id}
            density="compact"
            label={filter.label}
            value={(roster?.counts ?? emptyRiskCounts)[filter.id]}
            selected={riskFilter === filter.id}
            onClick={() => setRiskFilter(filter.id)}
          />
        ))}
      </div>

      <RosterTableCard
        toolbar={
          <>
            <RosterSearchInput
              value={search}
              onChange={setSearch}
              placeholder="ค้นหาชื่อหรือรหัสนักศึกษา..."
              aria-label="ค้นหานักศึกษา"
            />
            <RosterToolbarEnd>
              <RosterSelectFilter
                value={yearFilter}
                onChange={(value) => onYearFilterChange?.(value as ExecutiveYearFilter)}
                aria-label="กรองชั้นปี"
              >
                <option value="ALL">ทุกชั้นปี</option>
                {STUDY_YEAR_OPTIONS.map((year) => (
                  <option key={year} value={year}>ชั้นปี {year}</option>
                ))}
              </RosterSelectFilter>
            </RosterToolbarEnd>
          </>
        }
      >
        {loading && !showRosterPreview && <LoadingStatus />}
        {showRosterPreview && !roster?.students.length ? <InlineLoader variant="table" flush label="กำลังโหลดรายชื่อนักศึกษา" /> : listError ? (
          <InlineAlert className="m-4">
            โหลดรายชื่อนักศึกษาไม่สำเร็จ{" "}
            <button type="button" className="font-semibold underline" onClick={() => setReload((value) => value + 1)}>
              ลองใหม่
            </button>
          </InlineAlert>
        ) : (
          <div className="relative">
            {showRosterPreview ? <InlineLoader variant="table" fill rows={roster?.students.length} label="กำลังโหลดรายชื่อนักศึกษา" /> : null}
            <div className={showRosterPreview ? "invisible" : undefined}>
              <RosterTable
                scrollLabel="ตารางรายชื่อนักศึกษา"
                columns={[
                  { key: "student", label: "นักศึกษา", width: "32%" },
                  { key: "risk", label: "ความเสี่ยง", width: "24%" },
                  { key: "summary", label: "ประเมินล่าสุด", width: "24%", wideOnly: true },
                  { key: "actions", label: "จัดการ", align: "center", width: "20%" },
                ]}
                emptyMessage={
                  search.trim() || riskFilter !== "all" || yearFilter !== "ALL" ? (
                    "ไม่พบนักศึกษาตามเงื่อนไข"
                  ) : (
                    <EmptyState
                      icon={Users}
                      title="ยังไม่มีรายชื่อนักศึกษา"
                      description="เมื่อมีข้อมูลนักศึกษาในระบบ รายชื่อจะแสดงที่นี่"
                    />
                  )
                }
              >
                {roster?.students.map((student) => (
                  <RosterRow key={student.id} onClick={() => setSelectedId(student.id)}>
                    <RosterTd>
                      <RosterPersonCell
                        name={student.name}
                        meta={`${formatStudentIdDisplay(student.studentId)}${student.year ? ` · ปี ${student.year}` : ""}`}
                        avatarText={getNameInitials(student.name, "นศ")}
                        onClick={() => setSelectedId(student.id)}
                      />
                    </RosterTd>
                    <RosterTd>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-bold ${riskBadgeClass[student.riskLevel]}`}
                        >
                          {riskLabel[student.riskLevel]}
                        </span>
                        {student.needsContact ? (
                          <span className="inline-flex rounded-full bg-red-600 px-2.5 py-1 text-[11px] font-bold text-white">
                            ติดต่อโดยเร็ว
                          </span>
                        ) : null}
                      </div>
                      <RosterWideFallback>
                        <p className="truncate text-slate-600">
                          {formatLastAssessed(student.lastAssessment)}
                        </p>
                      </RosterWideFallback>
                    </RosterTd>
                    <RosterTd wideOnly>
                      <p className="truncate text-slate-600">
                        {formatLastAssessed(student.lastAssessment)}
                      </p>
                    </RosterTd>
                    <RosterTd align="center">
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          setSelectedId(student.id);
                        }}
                        className={UI_ACTION_SECONDARY_COMPACT}
                      >
                        ดูรายละเอียด
                      </button>
                    </RosterTd>
                  </RosterRow>
                ))}
              </RosterTable>

              <RosterMobileList
                emptyMessage={
                  search.trim() || riskFilter !== "all" || yearFilter !== "ALL"
                    ? "ไม่พบนักศึกษาตามเงื่อนไข"
                    : "ยังไม่มีรายชื่อนักศึกษา"
                }
              >
                {roster?.students.map((student) => (
                  <RosterMobileCard key={student.id}>
                    <button type="button" onClick={() => setSelectedId(student.id)} className="w-full text-left">
                      <RosterPersonCell
                        name={student.name}
                        meta={`${formatStudentIdDisplay(student.studentId)} • ปี ${student.year || "-"}`}
                        avatarText={getNameInitials(student.name, "นศ")}
                      />
                    </button>
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      <span
                        className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-bold ${riskBadgeClass[student.riskLevel]}`}
                      >
                        {riskLabel[student.riskLevel]}
                      </span>
                      {student.needsContact ? (
                        <span className="inline-flex rounded-full bg-red-600 px-2.5 py-1 text-[11px] font-bold text-white">
                          ติดต่อโดยเร็ว
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-3 text-sm text-slate-600">
                      {formatLastAssessed(student.lastAssessment)}
                    </p>
                    <div className="mt-4">
                      <button
                        type="button"
                        onClick={() => setSelectedId(student.id)}
                        className={UI_ACTION_SECONDARY_COMPACT}
                      >
                        ดูรายละเอียด
                      </button>
                    </div>
                  </RosterMobileCard>
                ))}
              </RosterMobileList>
            </div>
          </div>
        )}

        {roster && roster.total > 0 ? (
          <ListPaginationFooter
            total={roster.total}
            rangeStart={(roster.page - 1) * roster.pageSize + 1}
            rangeEnd={(roster.page - 1) * roster.pageSize + roster.students.length}
            currentPage={roster.page}
            canGoPrev={roster.page > 1}
            canGoNext={roster.page * roster.pageSize < roster.total}
            pending={loading}
            onPrev={() => setPageSelection({ scope, page: roster.page - 1 })}
            onNext={() => setPageSelection({ scope, page: roster.page + 1 })}
          />
        ) : null}
      </RosterTableCard>
    </div>
  );
}

function ExecutiveStudentDetail({
  dossier,
  loading,
  error,
  onBack,
}: {
  dossier: ExecutiveStudentDossier | null;
  loading: boolean;
  error: string;
  onBack: () => void;
}) {
  const detail = dossier?.student ?? null;

  return (
    <div className="w-full space-y-4">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex min-h-10 items-center gap-2 rounded-xl px-1 text-sm font-bold text-slate-600 transition-colors hover:text-[#0057A8]"
      >
        <ArrowLeft className="h-4 w-4" />
        กลับรายชื่อ
      </button>

      {error ? <InlineAlert tone="error">{error}</InlineAlert> : null}

      {loading && !dossier ? (
        <InlineLoader variant="form" label="กำลังโหลดรายละเอียดนักศึกษา" />
      ) : !detail || !dossier ? (
        <div className="rounded-2xl border border-slate-200 bg-white px-6 py-16 text-center text-sm text-slate-600 shadow-sm">
          ไม่พบรายละเอียดนักศึกษา
        </div>
      ) : (
        <div className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-col gap-4 border-b border-slate-100 p-4 sm:p-6 lg:flex-row lg:items-start lg:justify-between">
            <div className="flex min-w-0 items-start gap-3 sm:gap-4">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#278ACA]/15 text-base font-bold text-[#0057A8] sm:h-14 sm:w-14 sm:text-lg">
                {getNameInitials(detail.name, "นศ")}
              </div>
              <div className="min-w-0">
                <h2 className="break-words text-lg font-bold text-slate-800 sm:text-xl">{detail.name}</h2>
                <p className="mt-0.5 text-sm text-slate-600">
                  รหัส {formatStudentIdDisplay(detail.studentId)} • ชั้นปีที่ {detail.year || "-"}
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <span
                    className={`rounded-full px-2.5 py-1 text-xs font-semibold ${riskBadgeClass[detail.riskLevel]}`}
                  >
                    {riskLabel[detail.riskLevel]}
                  </span>
                  {detail.needsContact ? (
                    <span className="rounded-full bg-red-600 px-2.5 py-1 text-xs font-semibold text-white">
                      ติดต่อโดยเร็ว
                    </span>
                  ) : null}
                </div>
              </div>
            </div>
          </div>

          <div className="border-b border-slate-100 p-4 sm:p-6">
            <StudentContactPanel
              email={detail.email}
              phone={detail.phone}
              guardianPhone={detail.guardianPhone}
            />
          </div>

          <div className="border-b border-slate-100 p-4 sm:p-6">
            <div className="grid grid-cols-2 gap-2 xl:grid-cols-4">
              <StatChip
                icon={<ClipboardList size={14} />}
                label="คะแนนล่าสุด"
                value={detail.latestScore === null ? "—" : String(detail.latestScore)}
                hint={detail.latestInstrument || "—"}
              />
              <StatChip
                icon={<Users size={14} />}
                label="ขอปรึกษา"
                value={String(dossier.consultationTotal)}
                hint={`${dossier.consultationByTeacher.length} อาจารย์`}
              />
              <StatChip
                icon={<Activity size={14} />}
                label="ส่งต่อ"
                value={String(dossier.referrals.total)}
                hint={`เปิด ${dossier.referrals.open}${dossier.referrals.urgentOpen > 0 ? ` · เร่งด่วน ${dossier.referrals.urgentOpen}` : ""}`}
              />
              <StatChip
                icon={<AlertTriangle size={14} />}
                label="ขอช่วยเหลือด่วน"
                value={String(dossier.emergencies.total)}
                hint={`เปิด ${dossier.emergencies.open}`}
              />
            </div>
          </div>

          <div className="space-y-4 p-4 sm:p-6">
            <div className="grid gap-4 lg:grid-cols-2">
              <Panel title="ปรึกษาอาจารย์ (จำนวนครั้ง)" icon={<Users size={16} className="text-blue-600" />}>
                {dossier.consultationByTeacher.length === 0 ? (
                  <p className="text-sm text-slate-600">ยังไม่มีคำขอปรึกษา</p>
                ) : (
                  <ul className="space-y-2">
                    {dossier.consultationByTeacher.map((row) => (
                      <li
                        key={row.teacherId}
                        className="flex items-start justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50/80 px-3 py-2"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-slate-800">{row.teacherName}</p>
                          <p className="text-[11px] text-slate-600">
                            ล่าสุด {formatShortDate(row.lastRequestedAt)} · เปิด {row.openCount} · ปิด{" "}
                            {row.closedCount}
                          </p>
                        </div>
                        <p className="shrink-0 text-sm font-bold tabular-nums text-slate-900">
                          {row.totalCount} ครั้ง
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </Panel>

              <Panel
                title="แนวโน้มคะแนนประเมิน"
                icon={<ClipboardList size={16} className="text-indigo-600" />}
              >
                {dossier.assessments.length === 0 ? (
                  <p className="text-sm text-slate-600">ยังไม่มีผลประเมิน</p>
                ) : (
                  <ul className="space-y-2">
                    {dossier.assessments.map((row) => (
                      <li
                        key={`${row.assessedAt}-${row.instrument}`}
                        className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50/80 px-3 py-2"
                      >
                        <div>
                          <p className="text-sm font-semibold text-slate-800">{row.instrument}</p>
                          <p className="text-[11px] text-slate-600">{formatShortDate(row.assessedAt)}</p>
                          {row.urgent ? (
                            <p className="mt-0.5 text-[11px] font-semibold text-red-700">มีคำตอบที่ต้องติดต่อโดยเร็ว</p>
                          ) : null}
                        </div>
                        <div className="text-right">
                          <p className="text-sm font-bold tabular-nums text-slate-900">
                            {row.score === null ? "—" : row.score}
                          </p>
                          <p className="text-[11px] font-semibold text-slate-600">{row.riskLevel === "none" ? "ไม่มีคะแนน" : riskLabel[row.riskLevel]}</p>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </Panel>
            </div>

            <AssessmentTimelinePanel
              key={detail.id}
              endpoint={`/api/executive/students/${encodeURIComponent(detail.id)}/assessment-history`}
              formatThaiDate={formatShortDate}
            />

            <div className="grid gap-4 lg:grid-cols-2">
              <Panel title="ส่งต่อล่าสุด">
                {dossier.referrals.recent.length === 0 ? (
                  <p className="text-sm text-slate-600">ยังไม่มีรายการส่งต่อ</p>
                ) : (
                  <ul className="space-y-2">
                    {dossier.referrals.recent.map((row) => (
                      <li key={row.id} className="rounded-lg border border-slate-100 bg-slate-50/80 px-3 py-2">
                        <p className="text-sm font-semibold text-slate-800">
                          {row.target}
                          {row.isUrgent ? (
                            <span className="ml-2 text-[11px] font-bold text-red-600">เร่งด่วน</span>
                          ) : null}
                        </p>
                        <p className="text-[11px] text-slate-600">
                          {row.advisorName} ·{" "}
                          {presentActivityStatus("REFERRAL", row.status)?.label ?? row.status} ·{" "}
                          {formatShortDate(row.createdAt)}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </Panel>

              <Panel title="สัญญาณจากแชท">
                {detail.wellnessSignals.length === 0 ? (
                  <p className="text-sm text-slate-600">ยังไม่มีสัญญาณ</p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {detail.wellnessSignals.map((signal) => (
                      <span
                        key={signal.code}
                        className={`rounded-lg border px-2.5 py-1 text-xs font-semibold ${
                          signal.code === "SELF_HARM_CRISIS" && !signal.resolvedAt
                            ? "border-red-200 bg-red-50 text-red-800"
                            : "border-slate-200 bg-white text-slate-700"
                        }`}
                      >
                        {signal.shortLabelTh} ×{signal.occurrenceCount}
                      </span>
                    ))}
                  </div>
                )}
              </Panel>

              {dossier.emergencies.recent.length > 0 ? (
                <Panel
                  title="ขอความช่วยเหลือด่วน"
                  icon={<MessageSquareWarning size={16} className="text-amber-700" />}
                >
                  <ul className="space-y-2">
                    {dossier.emergencies.recent.map((row) => (
                      <li key={row.id} className="rounded-lg border border-slate-100 bg-slate-50/80 px-3 py-2">
                        <p className="text-sm font-semibold text-slate-800">{row.summary}</p>
                        <p className="text-[11px] text-slate-600">
                          {presentActivityStatus("EMERGENCY", row.status)?.label ?? row.status} · เปิด{" "}
                          {formatShortDate(row.openedAt)}
                          {row.resolvedAt ? ` · ปิด ${formatShortDate(row.resolvedAt)}` : ""}
                        </p>
                      </li>
                    ))}
                  </ul>
                </Panel>
              ) : null}
            </div>

            <Panel
              title="บันทึกดูแลเฉพาะทาง"
              icon={<ClipboardList size={16} className="text-emerald-700" />}
            >
              {(dossier.specializedCareNotes ?? []).length === 0 ? (
                <p className="text-sm text-slate-600">ยังไม่มีบันทึกจากทีมสุขภาพจิต</p>
              ) : (
                <ul className="max-h-56 space-y-2 overflow-y-auto pr-1">
                  {dossier.specializedCareNotes.map((note) => (
                    <li key={note.id} className="rounded-lg border border-slate-100 bg-slate-50/80 px-3 py-2">
                      <p className="text-[11px] text-slate-600">
                        {formatShortDate(note.sessionDate)} · {note.providerName}
                      </p>
                      <p className="mt-1 text-sm leading-6 text-slate-800">{note.summary}</p>
                      {note.interventionPlan?.trim() ? (
                        <p className="mt-1 text-xs leading-5 text-slate-600">แผน: {note.interventionPlan}</p>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </Panel>

            <Panel title="ไทม์ไลน์กิจกรรม" icon={<Activity size={16} className="text-slate-600" />}>
              {dossier.activity.length === 0 ? (
                <p className="text-sm text-slate-600">ยังไม่มีกิจกรรม</p>
              ) : (
                <ol className="max-h-72 space-y-2 overflow-y-auto pr-1">
                  {dossier.activity.map((item) => {
                    const status = presentActivityStatus(item.kind, item.status);
                    return (
                      <li
                        key={item.id}
                        className="rounded-lg border border-slate-100 bg-white px-3 py-2"
                      >
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <p className="text-sm font-semibold text-slate-800">{item.type}</p>
                          <p className="text-[11px] tabular-nums text-slate-600">{formatShortDate(item.date)}</p>
                        </div>
                        <p className="mt-0.5 text-sm text-slate-700">{item.topic}</p>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-600">
                          <span>{item.actorName}</span>
                          {item.isUrgent ? (
                            <span className={`${STATUS_BADGE_COMPACT} ${URGENT_BADGE_CLASS}`}>เร่งด่วน</span>
                          ) : null}
                          {status ? (
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${activityStatusBadgeClass[status.tone]}`}
                            >
                              {status.label}
                            </span>
                          ) : null}
                        </div>
                      </li>
                    );
                  })}
                </ol>
              )}
            </Panel>

            <p className="text-[11px] text-slate-600">
              บันทึกของอาจารย์ {detail.careRecordCount} · ข้อสังเกตพฤติกรรม {detail.behaviorRecordCount}
              {detail.lastAssessment ? ` · ประเมินล่าสุด ${formatShortDate(detail.lastAssessment)}` : ""}
              {loading ? " · กำลังอัปเดต..." : ""}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

function Panel({
  title,
  icon,
  children,
}: {
  title: string;
  icon?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <h4 className="mb-3 flex items-center gap-2 text-sm font-bold text-slate-800">
        {icon}
        {title}
      </h4>
      {children}
    </div>
  );
}

function StatChip({
  icon,
  label,
  value,
  hint,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  hint: string;
}) {
  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/80 px-3 py-2.5">
      <p className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-600">
        {icon}
        {label}
      </p>
      <p className="mt-1 text-lg font-bold tabular-nums text-slate-900">{value}</p>
      <p className="truncate text-[10px] text-slate-600">{hint}</p>
    </div>
  );
}
