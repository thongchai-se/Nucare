"use client";

import { AnimatedCheckbox } from "@/components/ui/animated-checkbox";
import {
  Fragment,
  useEffect,
  useId,
  useMemo,
  useState,
  type Dispatch,
  type FormEvent,
  type ReactNode,
  type SetStateAction,
} from "react";
import { AppDialogHeader, AppDialogShell } from "@/components/ui/app-dialog-shell";
import { ListPaginationFooter } from "@/components/ui/list-pagination-footer";
import { InlineLoader } from "@/components/ui/page-loader";
import {
  AlertCircle,
  AlignLeft,
  ArrowDown,
  ArrowUp,
  CalendarDays,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ClipboardList,
  Copy,
  Eye,
  Hash,
  Layers,
  Loader2,
  Plus,
  SlidersHorizontal,
  Trash2,
  Type,
  Users,
  X,
} from "lucide-react";
import type {
  Survey,
  SurveyAssignmentRosterState,
  SurveyAssignmentRowStatus,
  SurveyAssignmentStatusFilter,
  SurveyAudienceType,
  SurveyEligibilityRule,
  SurveyFrequency,
  SurveyInstrumentCode,
  SurveyQuestion,
  SurveyQuestionOption,
  SurveyQuestionType,
  SurveyRiskLevel,
  SurveyScheduleUnit,
  SurveyStatus,
  SurveyVersionSummary,
  SurveyWaveSummary,
  WellnessTrendSignalCode,
} from "@/types/survey";
import { ConfirmSubmitLabel } from "@/components/ui/confirm-submit-label";
import { FOLLOW_UP_RULES, getFollowUpInstrumentLabel } from "@/lib/follow-up-instruments";
import { pickLatestVersion } from "@/lib/survey-scoring-rules-input";
import { formatOfficialRecordCode } from "@/lib/official-ref";
import { UI_ACTION_SECONDARY_COMPACT } from "@/lib/ui-classes";
import { RISK_LABELS } from "@/lib/risk-labels";

function SurveyEditorSection({ id, title, openByDefault = false, children }: {
  id?: string;
  title: string;
  openByDefault?: boolean;
  children: ReactNode;
}) {
  return (
    <details id={id} open={openByDefault} className="group scroll-mt-4 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
      onInvalidCapture={(event) => { event.currentTarget.open = true; }}>
      <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 px-5 py-3.5 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-600 group-open:border-b group-open:border-slate-200 [&::-webkit-details-marker]:hidden">
        <h3 className="text-base font-bold text-slate-900">{title}</h3>
        <ChevronDown aria-hidden className="size-5 shrink-0 text-slate-600 transition-transform group-open:rotate-180 motion-reduce:transition-none" />
      </summary>
      <div className="p-4 sm:p-5">{children}</div>
    </details>
  );
}

export type SurveyQuestionForm = Omit<SurveyQuestion, "id" | "order"> & {
  clientId: string;
  id?: string;
  order?: number;
};

export type SurveyFormState = {
  id?: string;
  title: string;
  description: string;
  status: SurveyStatus;
  isActive: boolean;
  startsAt: string;
  endsAt: string;
  frequency: SurveyFrequency;
  scheduleEvery: number | null;
  scheduleUnit: SurveyScheduleUnit | null;
  audienceType: SurveyAudienceType;
  instrumentCode: SurveyInstrumentCode;
  eligibilityRule: SurveyEligibilityRule;
  questions: SurveyQuestionForm[];
};

const frequencyLabels: Record<SurveyFrequency, string> = {
  ONE_SHOT: "ครั้งเดียว",
  WEEKLY: "รายสัปดาห์",
  ACADEMIC_TERM: "ตามเทอม (ระบุเอง)",
  CUSTOM_INTERVAL: "กำหนดเอง (กี่วัน/กี่เดือน)",
};

const scheduleUnitLabels: Record<SurveyScheduleUnit, string> = {
  DAYS: "วัน",
  WEEKS: "สัปดาห์",
  MONTHS: "เดือน",
};

const waveStatusLabels: Record<string, string> = {
  SCHEDULED: "รอเปิด",
  OPEN: "เปิดอยู่",
  CLOSED: "ปิดแล้ว",
  CANCELLED: "ยกเลิก",
};

const rosterFilterTabs: Array<{ value: SurveyAssignmentStatusFilter; label: string }> = [
  { value: "all", label: "ทั้งหมด" },
  { value: "pending", label: "รอทำ" },
  { value: "completed", label: "ทำแล้ว" },
  { value: "overdue", label: "เกินกำหนด" },
];

const rosterStatusMeta: Record<SurveyAssignmentRowStatus, { className: string; label: string }> = {
  completed: { className: "border-emerald-200 bg-emerald-50 text-emerald-700", label: "ทำแล้ว" },
  pending: { className: "border-amber-200 bg-amber-50 text-amber-700", label: "รอทำ" },
  overdue: { className: "border-red-200 bg-red-50 text-red-700", label: "เกินกำหนด" },
};

const audienceLabels: Record<SurveyAudienceType, string> = {
  ALL_STUDENTS: "นักศึกษาทุกคน",
  RULE_BASED: "เฉพาะกลุ่มตามเงื่อนไข",
};

const wellnessSignalLabels: Record<WellnessTrendSignalCode, string> = {
  DEPRESSIVE_THEME: "อารมณ์ซึมเศร้า",
  ANXIETY_THEME: "วิตกกังวล",
  ACADEMIC_STRESS: "เครียดเรียน",
  SLEEP_DISTURBANCE: "นอนไม่หลับ",
  LONELINESS_ISOLATION: "เหงา/โดดเดี่ยว",
  RELATIONSHIP_STRESS: "ความสัมพันธ์",
  BURNOUT_FATIGUE: "เหนื่อยล้า",
  SELF_HARM_CRISIS: "สัญญาณวิกฤต",
};

const riskLevelLabels: Record<SurveyRiskLevel, string> = {
  NORMAL: RISK_LABELS.normal,
  MEDIUM: RISK_LABELS.medium,
  HIGH: RISK_LABELS.high,
};

const questionTypeLabels: Record<SurveyQuestionType, string> = {
  TEXT: "คำตอบสั้น",
  TEXTAREA: "คำตอบยาว",
  SINGLE_CHOICE: "เลือกได้ข้อเดียว",
  MULTIPLE_CHOICE: "เลือกได้หลายข้อ",
  SCALE: "คะแนน/ระดับ",
  NUMBER: "ตัวเลข",
  DATE: "วันที่",
};

const questionTypeQuickActions = [
  { type: "TEXT", label: "คำตอบสั้น", icon: Type },
  { type: "TEXTAREA", label: "คำตอบยาว", icon: AlignLeft },
  { type: "SINGLE_CHOICE", label: "เลือกข้อเดียว", icon: CheckCircle2 },
  { type: "MULTIPLE_CHOICE", label: "เลือกหลายข้อ", icon: CheckSquare },
  { type: "SCALE", label: "คะแนน", icon: SlidersHorizontal },
  { type: "NUMBER", label: "ตัวเลข", icon: Hash },
  { type: "DATE", label: "วันที่", icon: CalendarDays },
] satisfies Array<{
  icon: typeof Type;
  label: string;
  type: SurveyQuestionType;
}>;

type SurveyEditorViewProps = {
  editorOpen: boolean;
  form: SurveyFormState;
  setForm: Dispatch<SetStateAction<SurveyFormState>>;
  activeQuestion: SurveyQuestionForm | null;
  activeQuestionClientId: string | null;
  loadingData: boolean;
  saving: boolean;
  serverError: string;
  setServerError: Dispatch<SetStateAction<string>>;
  setEditorOpen: Dispatch<SetStateAction<boolean>>;
  setOpenMenuSurveyId: Dispatch<SetStateAction<string | null>>;
  isCurrentSurveyGhq28: boolean;
  statusLabels: Record<SurveyStatus, string>;
  formatThaiDateTime: (value: string | null) => string;
  focusQuestion: (clientId: string) => void;
  changeQuestionType: (clientId: string, type: SurveyQuestionType) => void;
  addQuestion: (type?: SurveyQuestionType, afterClientId?: string) => void;
  removeQuestion: (clientId: string) => void;
  moveQuestion: (clientId: string, direction: -1 | 1) => void;
  updateQuestion: (clientId: string, nextQuestion: Partial<SurveyQuestionForm>) => void;
  updateQuestionOption: (
    questionClientId: string,
    optionIndex: number,
    nextOption: Partial<SurveyQuestionOption>
  ) => void;
  addQuestionOption: (questionClientId: string) => void;
  removeQuestionOption: (questionClientId: string, optionIndex: number) => void;
  handleSave: (event: FormEvent<HTMLFormElement>) => void | Promise<void>;
  handleRequestDeleteSurvey: (survey: Survey) => void | Promise<void>;
  selectedSurvey: Survey | null;
  waves?: SurveyWaveSummary[];
  eligibilityPreviewCount?: number | null;
  eligibilityPreviewLoading?: boolean;
  waveActionLoading?: boolean;
  onPreviewEligibility?: () => void | Promise<void>;
  onRequestCreateWave?: () => void;
  onOpenWave?: (waveId: string) => void | Promise<void>;
  onCloseWave?: (wave: SurveyWaveSummary) => void;
  onCancelWave?: (waveId: string) => void | Promise<void>;
  onLoadAssignments?: (waveId: string, status: SurveyAssignmentStatusFilter, page?: number) => void | Promise<void>;
  assignmentRoster?: SurveyAssignmentRosterState | null;
  assignmentRosterLoading?: boolean;
  assignmentRosterError?: string;
  versions?: SurveyVersionSummary[];
  duplicating?: boolean;
  onPreviewSurvey?: () => void | Promise<void>;
  onDuplicateSurvey?: (survey: Survey) => void | Promise<void>;
  onOpenPublishVersion?: () => void;
  /** กางและเลื่อนไปยังส่วน "รอบเปิด" ทันทีเมื่อเปิดหน้าแก้ไขจากปุ่มดู/ปิดรอบ */
  openWavesSection?: boolean;
};

export function SurveyEditorView(props: SurveyEditorViewProps) {
  const {
    editorOpen,
    form,
    setForm,
    activeQuestion,
    activeQuestionClientId,
    selectedSurvey,
    loadingData,
    saving,
    serverError,
    setServerError,
    setEditorOpen,
    setOpenMenuSurveyId,
    isCurrentSurveyGhq28,
    waves = [],
    eligibilityPreviewCount = null,
    eligibilityPreviewLoading = false,
    waveActionLoading = false,
    onPreviewEligibility,
    onRequestCreateWave,
    onOpenWave,
    onCloseWave,
    onCancelWave,
    onLoadAssignments,
    assignmentRoster = null,
    assignmentRosterLoading = false,
    assignmentRosterError = "",
    versions = [],
    duplicating = false,
    onPreviewSurvey,
    onDuplicateSurvey,
    onOpenPublishVersion,
    openWavesSection = false,
    statusLabels,
    formatThaiDateTime,
    focusQuestion,
    changeQuestionType,
    addQuestion,
    removeQuestion,
    moveQuestion,
    updateQuestion,
    updateQuestionOption,
    addQuestionOption,
    removeQuestionOption,
    handleSave,
    handleRequestDeleteSurvey,
  } = props;

  const [rosterWaveId, setRosterWaveId] = useState<string | null>(null);
  const [rosterFilter, setRosterFilter] = useState<SurveyAssignmentStatusFilter>("all");
  const [requestedRosterPage, setRequestedRosterPage] = useState(1);
  const currentRoster = assignmentRoster?.waveId === rosterWaveId && assignmentRoster.status === rosterFilter
    ? assignmentRoster : null;
  const rosterTotal = currentRoster ? currentRoster.summary[rosterFilter === "all" ? "total" : rosterFilter] : 0;
  const rosterOffset = currentRoster ? (currentRoster.page - 1) * currentRoster.pageSize : 0;

  const loadRosterPage = (waveId: string, status: SurveyAssignmentStatusFilter, page = 1) => {
    setRequestedRosterPage(page);
    void onLoadAssignments?.(waveId, status, page);
  };
  const [confirmCancelWaveId, setConfirmCancelWaveId] = useState<string | null>(null);

  // ปิดหน้าต่างหรือสลับไปแบบสอบถามอื่นต้องไม่ค้างแผงรายชื่อ/คำยืนยันยกเลิกของรอบเดิม
  useEffect(() => {
    setRosterWaveId(null);
    setRosterFilter("all");
    setConfirmCancelWaveId(null);
  }, [editorOpen, form.id]);

  useEffect(() => {
    if (!editorOpen || loadingData || !openWavesSection) return;
    const timer = window.setTimeout(() => {
      const section = document.getElementById("survey-waves");
      if (section instanceof HTMLDetailsElement) section.open = true;
      section?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 60);
    return () => window.clearTimeout(timer);
  }, [editorOpen, form.id, loadingData, openWavesSection]);

  /** เปิด/พับแผงรายชื่อมอบหมายของรอบ — เปิดแล้วโหลดแท็บ "ทั้งหมด" ใหม่ทุกครั้ง */
  const toggleRoster = (waveId: string) => {
    if (rosterWaveId === waveId) {
      setRosterWaveId(null);
      return;
    }
    setRosterWaveId(waveId);
    setRosterFilter("all");
    loadRosterPage(waveId, "all");
  };

  const changeRosterFilter = (waveId: string, status: SurveyAssignmentStatusFilter) => {
    setRosterFilter(status);
    loadRosterPage(waveId, status);
  };

  /** ยืนยันยกเลิกรอบแล้วพับแผงรายชื่อของรอบนั้น (ข้อมูลรายชื่อเปลี่ยนหลังยกเลิก) */
  const confirmCancelWave = async (waveId: string) => {
    setConfirmCancelWaveId(null);
    await onCancelWave?.(waveId);
    setRosterWaveId((current) => (current === waveId ? null : current));
  };

  const followUpInstrument = getFollowUpInstrumentLabel(form.instrumentCode);
  const usesGhqScoring = form.instrumentCode === "GHQ28" || isCurrentSurveyGhq28;
  const latestVersion = useMemo(() => pickLatestVersion(versions), [versions]);
  const titleId = useId();
  const closeEditor = () => {
    setEditorOpen(false);
    setOpenMenuSurveyId(null);
    setServerError("");
  };

  return editorOpen ? (
    <AppDialogShell labelledBy={titleId} panelClassName="max-w-6xl">
          <AppDialogHeader titleId={titleId} title={form.id ? "แก้ไขแบบสอบถาม" : "สร้างแบบสอบถามใหม่"}
            subtitle={form.title.trim()} onClose={closeEditor} closeLabel="ปิดหน้าต่างแก้ไขแบบสอบถาม" busy={saving} />
          {serverError ? (
            <div className="flex shrink-0 items-start gap-3 border-b border-red-200 bg-red-50 px-4 py-3 sm:px-5">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
              <p className="min-w-0 flex-1 text-sm font-semibold text-red-700 [overflow-wrap:anywhere]">{serverError}</p>
              <button
                type="button"
                onClick={() => setServerError("")}
                className="rounded-md p-0.5 text-red-600 transition-colors hover:bg-red-100 hover:text-red-600"
                aria-label="ปิด"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          ) : null}
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-slate-50 p-3 sm:p-5">
            <div id="survey-workspace" className="mx-auto max-w-7xl space-y-6 pb-6">
      {loadingData ? (
        <InlineLoader variant="form" label="กำลังโหลดข้อมูลแบบสอบถาม" />
      ) : (
        <form id="admin-survey-form" onSubmit={handleSave} className="space-y-5 pb-10 lg:pb-6">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
              <div className="min-w-0">
                <p className="text-xs font-bold uppercase tracking-wide text-slate-600">
                  {form.id ? "แก้ไขแบบสอบถาม" : "แบบสอบถามใหม่"}
                </p>
                <p className="truncate text-sm font-black text-slate-900">
                  {form.questions.length.toLocaleString()} คำถาม
                  {activeQuestion ? ` · กำลังแก้ข้อ ${form.questions.findIndex((question) => question.clientId === activeQuestion.clientId) + 1}` : ""}
                </p>
                <div className="mt-1 flex min-w-0 flex-wrap items-center gap-2">
                  <p className="truncate text-xs font-medium text-slate-600">
                    {form.id
                      ? `เลขอ้างอิง ${formatOfficialRecordCode({ id: form.id, entityType: "Survey" })}`
                      : "ยังไม่ได้บันทึก"}
                  </p>
                  {form.id && latestVersion ? (
                    <span
                      className="inline-flex shrink-0 items-center gap-1 rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-xs font-bold text-blue-700"
                      title={`เวอร์ชันล่าสุด ${latestVersion.questionCount.toLocaleString()} คำถาม · ${latestVersion.responseCount.toLocaleString()} คำตอบ`}
                    >
                      <Layers className="h-3 w-3" />
                      เวอร์ชัน {latestVersion.version.toLocaleString()}
                    </span>
                  ) : null}
                </div>
              </div>

              <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:justify-end">
                {form.id ? (
                  <>
                    <button
                      type="button"
                      onClick={() => void onPreviewSurvey?.()}
                      disabled={!onPreviewSurvey}
                      className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-bold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-60"
                      title="ดูแบบสอบถามตามที่นักศึกษาจะเห็น (ตามที่บันทึกล่าสุด)"
                    >
                      <Eye className="h-4 w-4" />
                      พรีวิว
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (selectedSurvey) {
                          void onDuplicateSurvey?.(selectedSurvey);
                        }
                      }}
                      disabled={!onDuplicateSurvey || !selectedSurvey || duplicating}
                      className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-bold text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
                      title="ทำสำเนาจากฉบับที่บันทึกแล้ว เป็นฉบับร่างใหม่ (การแก้ไขที่ยังไม่บันทึกจะไม่ถูกคัดลอก)"
                    >
                      {duplicating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Copy className="h-4 w-4" />}
                      ทำสำเนา
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenPublishVersion?.()}
                      disabled={!onOpenPublishVersion}
                      className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-4 text-sm font-bold text-blue-700 transition-colors hover:bg-blue-100 disabled:opacity-60"
                      title="ตั้งเกณฑ์คะแนนสำหรับรอบใหม่"
                    >
                      <Layers className="h-4 w-4" />
                      เกณฑ์คะแนน
                    </button>
                  </>
                ) : null}
                {form.id ? (
                  <button
                    type="button"
                    onClick={() => {
                      if (selectedSurvey) {
                        void handleRequestDeleteSurvey(selectedSurvey);
                      }
                    }}
                    className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-xl border border-red-200 bg-white px-4 text-sm font-bold text-red-600 transition-colors hover:bg-red-50"
                  >
                    <Trash2 className="h-4 w-4" />
                    ลบ
                  </button>
                ) : null}
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-xl bg-blue-700 px-5 text-sm font-bold text-white shadow-sm transition-colors hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-70"
                >
                  <ConfirmSubmitLabel busy={saving}>บันทึกแบบสอบถาม</ConfirmSubmitLabel>
                </button>
              </div>
            </div>
          </div>

          <SurveyEditorSection id="survey-settings" title="รายละเอียดแบบสอบถาม" openByDefault={!form.id}>
            <div className="grid gap-4 lg:grid-cols-2">
              <div className="lg:col-span-2">
                <label htmlFor="survey-title" className="mb-2 block text-sm font-bold text-slate-700">
                  ชื่อแบบสอบถาม
                </label>
                <input
                  id="survey-title"
                  type="text"
                  value={form.title}
                  onChange={(event) => setForm((current) => ({ ...current, title: event.target.value }))}
                  maxLength={200}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-medium text-slate-900 outline-none transition focus:border-blue-400 focus:ring-4 focus:ring-blue-100"
                />
              </div>

              <div className="lg:col-span-2">
                <label htmlFor="survey-description" className="mb-2 block text-sm font-bold text-slate-700">
                  คำอธิบาย
                </label>
                <textarea
                  id="survey-description"
                  value={form.description}
                  onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))}
                  rows={3}
                  maxLength={4000}
                  className="w-full resize-y rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-medium text-slate-900 outline-none transition focus:border-blue-400 focus:ring-4 focus:ring-blue-100"
                />
              </div>

              <div>
                <label htmlFor="survey-status" className="mb-2 block text-sm font-bold text-slate-700">
                  สถานะ
                </label>
                <select
                  id="survey-status"
                  value={form.status}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      status: event.target.value as SurveyStatus,
                      isActive: event.target.value === "PUBLISHED" ? current.isActive : false,
                    }))
                  }
                  className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-medium text-slate-900 outline-none transition focus:border-blue-400 focus:ring-4 focus:ring-blue-100"
                >
                  {Object.entries(statusLabels).map(([status, label]) => (
                    <option key={status} value={status}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-end">
                <label className="flex min-h-[42px] w-full cursor-pointer items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm font-bold text-slate-700">
                  <AnimatedCheckbox
                    checked={form.isActive}
                    onChange={(event) =>
                      setForm((current) => ({
                        ...current,
                        status: event.target.checked ? "PUBLISHED" : current.status,
                        isActive: event.target.checked,
                      }))
                    }
                  />
                  เปิดให้นักศึกษาทำแบบสอบถามนี้
                </label>
              </div>

              <div>
                <label htmlFor="survey-starts-at" className="mb-2 block text-sm font-bold text-slate-700">
                  เปิดตั้งแต่
                </label>
                <input
                  id="survey-starts-at"
                  type="datetime-local"
                  value={form.startsAt}
                  onChange={(event) => setForm((current) => ({ ...current, startsAt: event.target.value }))}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-medium text-slate-900 outline-none transition focus:border-blue-400 focus:ring-4 focus:ring-blue-100"
                />
              </div>

              <div>
                <label htmlFor="survey-ends-at" className="mb-2 block text-sm font-bold text-slate-700">
                  ปิดรับถึง
                </label>
                <input
                  id="survey-ends-at"
                  type="datetime-local"
                  value={form.endsAt}
                  onChange={(event) => setForm((current) => ({ ...current, endsAt: event.target.value }))}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-medium text-slate-900 outline-none transition focus:border-blue-400 focus:ring-4 focus:ring-blue-100"
                />
              </div>

              <div className="lg:col-span-2">
                <label htmlFor="survey-frequency" className="mb-2 block text-sm font-bold text-slate-700">
                  ความถี่ / รอบเปิด
                </label>
                <select
                  id="survey-frequency"
                  value={form.frequency}
                  onChange={(event) => {
                    const frequency = event.target.value as SurveyFrequency;
                    setForm((current) => ({
                      ...current,
                      frequency,
                      scheduleEvery:
                        frequency === "CUSTOM_INTERVAL" ? current.scheduleEvery || 14 : null,
                      scheduleUnit:
                        frequency === "CUSTOM_INTERVAL" ? current.scheduleUnit || "DAYS" : null,
                    }));
                  }}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-medium text-slate-900 outline-none transition focus:border-blue-400 focus:ring-4 focus:ring-blue-100"
                >
                  {Object.entries(frequencyLabels).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
                <p className="mt-1.5 text-xs text-slate-600">
                  ใช้ช่วยคำนวณรอบถัดไป — เปิด–ปิดจริงยังกดยืนยันเองได้ เพราะวันเปิดเทอมไม่ตายตัว
                </p>
              </div>

              {form.frequency === "CUSTOM_INTERVAL" ? (
                <div className="grid grid-cols-2 gap-3 lg:col-span-2">
                  <div>
                    <label htmlFor="survey-schedule-every" className="mb-2 block text-sm font-bold text-slate-700">
                      ทุกกี่ช่วง
                    </label>
                    <input
                      id="survey-schedule-every"
                      type="number"
                      min={1}
                      max={365}
                      value={form.scheduleEvery ?? ""}
                      onChange={(event) =>
                        setForm((current) => ({
                          ...current,
                          scheduleEvery: event.target.value ? Number(event.target.value) : null,
                        }))
                      }
                      className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-medium text-slate-900 outline-none transition focus:border-blue-400 focus:ring-4 focus:ring-blue-100"
                    />
                  </div>
                  <div>
                    <label htmlFor="survey-schedule-unit" className="mb-2 block text-sm font-bold text-slate-700">
                      หน่วย
                    </label>
                    <select
                      id="survey-schedule-unit"
                      value={form.scheduleUnit || "DAYS"}
                      onChange={(event) =>
                        setForm((current) => ({
                          ...current,
                          scheduleUnit: event.target.value as SurveyScheduleUnit,
                        }))
                      }
                      className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-medium text-slate-900 outline-none transition focus:border-blue-400 focus:ring-4 focus:ring-blue-100"
                    >
                      {Object.entries(scheduleUnitLabels).map(([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              ) : null}

              <div>
                <label htmlFor="survey-instrument" className="mb-2 block text-sm font-bold text-slate-700">
                  เครื่องมือ
                </label>
                <select
                  id="survey-instrument"
                  value={form.instrumentCode}
                  disabled={Boolean(followUpInstrument)}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      instrumentCode: event.target.value as SurveyInstrumentCode,
                    }))
                  }
                  className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-medium text-slate-900 outline-none transition focus:border-blue-400 focus:ring-4 focus:ring-blue-100"
                >
                  {followUpInstrument ? <option value={form.instrumentCode}>{followUpInstrument}</option> : (
                    <>
                      <option value="GHQ28">GHQ-28</option>
                      <option value="CUSTOM">กำหนดเอง</option>
                    </>
                  )}
                </select>
                {followUpInstrument ? <p className="mt-2 text-sm text-slate-600">{FOLLOW_UP_RULES[followUpInstrument]}</p> : null}
              </div>

              <div className="lg:col-span-2">
                <label htmlFor="survey-audience" className="mb-2 block text-sm font-bold text-slate-700">
                  กลุ่มเป้าหมาย
                </label>
                <select
                  id="survey-audience"
                  value={form.audienceType}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      audienceType: event.target.value as SurveyAudienceType,
                    }))
                  }
                  className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-medium text-slate-900 outline-none transition focus:border-blue-400 focus:ring-4 focus:ring-blue-100"
                >
                  {Object.entries(audienceLabels).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
                <p className="mt-2 text-xs text-slate-600">
                  นักศึกษาจะไม่เห็นว่าถูกคัดเลือกเพราะเงื่อนไขใด — ระบบแสดงแค่แบบที่เปิดให้ทำ
                </p>
              </div>

              {form.audienceType === "RULE_BASED" ? (
                <div className="lg:col-span-2 space-y-4 rounded-xl border border-slate-200 bg-slate-50/80 p-4">
                  <div>
                    <p className="text-sm font-bold text-slate-800">ความเสี่ยงจากผลรอบก่อน</p>
                    <div className="mt-2 flex flex-wrap gap-3">
                      {(Object.keys(riskLevelLabels) as SurveyRiskLevel[]).map((level) => {
                        const checked = form.eligibilityRule.priorRiskLevels.includes(level);
                        return (
                          <label key={level} className="inline-flex items-center gap-2 text-sm text-slate-700">
                            <AnimatedCheckbox
                              checked={checked}
                              onChange={() =>
                                setForm((current) => ({
                                  ...current,
                                  eligibilityRule: {
                                    ...current.eligibilityRule,
                                    priorRiskLevels: checked
                                      ? current.eligibilityRule.priorRiskLevels.filter((item) => item !== level)
                                      : [...current.eligibilityRule.priorRiskLevels, level],
                                  },
                                }))
                              }
                            />
                            {riskLevelLabels[level]}
                          </label>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <p className="text-sm font-bold text-slate-800">สัญญาณจากแชท</p>
                    <div className="mt-2 grid gap-2 sm:grid-cols-2">
                      {(Object.keys(wellnessSignalLabels) as WellnessTrendSignalCode[]).map((code) => {
                        const checked = form.eligibilityRule.wellnessSignalCodes.includes(code);
                        return (
                          <label key={code} className="inline-flex items-center gap-2 text-sm text-slate-700">
                            <AnimatedCheckbox
                              checked={checked}
                              onChange={() =>
                                setForm((current) => ({
                                  ...current,
                                  eligibilityRule: {
                                    ...current.eligibilityRule,
                                    wellnessSignalCodes: checked
                                      ? current.eligibilityRule.wellnessSignalCodes.filter((item) => item !== code)
                                      : [...current.eligibilityRule.wellnessSignalCodes, code],
                                  },
                                }))
                              }
                            />
                            {wellnessSignalLabels[code]}
                          </label>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-2 block text-sm font-bold text-slate-700" htmlFor="rule-years">
                        ชั้นปี (คั่นด้วยจุลภาค)
                      </label>
                      <input
                        id="rule-years"
                        type="text"
                        value={form.eligibilityRule.studyYears.join(",")}
                        onChange={(event) =>
                          setForm((current) => ({
                            ...current,
                            eligibilityRule: {
                              ...current.eligibilityRule,
                              studyYears: event.target.value
                                .split(",")
                                .map((part) => Number(part.trim()))
                                .filter((value) => Number.isInteger(value) && value > 0),
                            },
                          }))
                        }
                        placeholder="1,2,3,4"
                        className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm"
                      />
                      <p className="mt-1.5 text-xs text-slate-600">ตรงกับชั้นปีในโปรไฟล์นักศึกษา</p>
                    </div>
                    <div>
                      <label className="mb-2 block text-sm font-bold text-slate-700" htmlFor="rule-sections">
                        เซค / section (คั่นด้วยจุลภาค)
                      </label>
                      <input
                        id="rule-sections"
                        type="text"
                        value={form.eligibilityRule.sections.join(",")}
                        onChange={(event) =>
                          setForm((current) => ({
                            ...current,
                            eligibilityRule: {
                              ...current.eligibilityRule,
                              sections: event.target.value
                                .split(",")
                                .map((part) => part.trim())
                                .filter(Boolean),
                            },
                          }))
                        }
                        placeholder="A,B"
                        className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm"
                      />
                      <p className="mt-1.5 text-xs text-slate-600">
                        คือเซค (section) ของนักศึกษาในระบบ เช่น A, B — ไม่ใช่ช่วงเวลาเรียน
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      disabled={!onPreviewEligibility || eligibilityPreviewLoading}
                      onClick={() => void onPreviewEligibility?.()}
                      className="inline-flex min-h-10 items-center rounded-lg border border-slate-300 bg-white px-3 text-sm font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                    >
                      {eligibilityPreviewLoading ? "กำลังนับ..." : "ดูจำนวนที่เข้าเกณฑ์"}
                    </button>
                    {eligibilityPreviewCount !== null ? (
                      <p className="text-sm font-semibold text-slate-700">
                        ประมาณ {eligibilityPreviewCount.toLocaleString()} คน
                      </p>
                    ) : null}
                  </div>
                </div>
              ) : null}
            </div>
          </SurveyEditorSection>

          {form.id ? (
            <SurveyEditorSection id="survey-waves" title="รอบเปิด" openByDefault={openWavesSection}>
              <button type="button" onClick={onRequestCreateWave} disabled={!onRequestCreateWave || waveActionLoading}
                className={`${UI_ACTION_SECONDARY_COMPACT} mb-4`}>
                <Plus className="size-4" aria-hidden /> เปิดรอบใหม่
              </button>

              {waves.length === 0 ? (
                <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-6 text-sm text-slate-600">
                  ยังไม่มีรอบ
                </p>
              ) : (
                <div role="region" aria-label="ตารางรอบแบบสอบถาม" tabIndex={0}
                  className="max-w-full overflow-x-auto rounded-xl border border-slate-200 [container-type:inline-size] focus-visible:outline focus-visible:-outline-offset-2 focus-visible:outline-blue-700">
                  <p className="sticky start-0 border-b border-slate-200 px-3 py-2 text-xs text-slate-600 lg:hidden">เลื่อนตารางเพื่อดูวันเวลาและปุ่มจัดการ</p>
                  <table className="w-full min-w-[41rem] divide-y divide-slate-100 text-sm [overflow-wrap:anywhere]">
                    <thead className="bg-slate-50 text-left text-xs font-bold uppercase tracking-wide text-slate-600">
                      <tr>
                        <th className="px-3 py-2">ชื่อรอบ</th>
                        <th className="whitespace-nowrap px-3 py-2">สถานะ</th>
                        <th className="min-w-24 px-3 py-2">เปิด</th>
                        <th className="min-w-24 px-3 py-2">ปิด</th>
                        <th className="px-3 py-2">เทอม</th>
                        <th className="whitespace-nowrap px-3 py-2">ส่งแล้ว</th>
                        <th className="px-3 py-2">จัดการ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white">
                      {waves.map((wave) => (
                        <Fragment key={wave.id}>
                        <tr>
                          <td className="min-w-36 max-w-60 px-3 py-2">
                            <p className="font-semibold text-slate-900">{wave.label}</p>
                            <p className="text-xs text-slate-600">{formatOfficialRecordCode({ id: wave.id, entityType: "SurveyWave" })}</p>
                          </td>
                          <td className="whitespace-nowrap px-3 py-2 text-slate-600">
                            {waveStatusLabels[wave.status] || "ไม่ทราบสถานะ"}
                          </td>
                          <td className="px-3 py-2 text-slate-600 [overflow-wrap:normal]">{formatThaiDateTime(wave.opensAt)}</td>
                          <td className="px-3 py-2 text-slate-600 [overflow-wrap:normal]">{formatThaiDateTime(wave.closesAt)}</td>
                          <td className="max-w-24 px-3 py-2 text-slate-600">{wave.termKey || "-"}</td>
                          <td className="px-3 py-2 text-slate-600">
                            {(wave.responseCount ?? 0).toLocaleString()} / {(wave.assignmentCount ?? 0).toLocaleString()}
                          </td>
                          <td className="px-3 py-2">
                            <div className="flex min-w-36 flex-wrap gap-2 [&>button]:whitespace-nowrap">
                              {wave.status === "OPEN" ? (
                                <button
                                  type="button"
                                  disabled={waveActionLoading}
                                  onClick={() => onCloseWave?.(wave)}
                                  className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-bold text-slate-700 disabled:opacity-60"
                                >
                                  ปิดรอบ
                                </button>
                              ) : wave.status !== "CANCELLED" && wave.kind !== "FOLLOW_UP" ? (
                                <button
                                  type="button"
                                  disabled={waveActionLoading}
                                  onClick={() => void onOpenWave?.(wave.id)}
                                  className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-700 disabled:opacity-60"
                                >
                                  เปิด
                                </button>
                              ) : null}

                              {onCancelWave && (wave.status === "SCHEDULED" || wave.status === "OPEN") ? (
                                confirmCancelWaveId === wave.id ? (
                                  <>
                                    <button
                                      type="button"
                                      disabled={waveActionLoading}
                                      onClick={() => void confirmCancelWave(wave.id)}
                                      className="rounded-lg border border-red-300 bg-red-600 px-2.5 py-1 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-60"
                                    >
                                      ยืนยันยกเลิก
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmCancelWaveId(null)}
                                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-bold text-slate-600 hover:bg-slate-50"
                                    >
                                      ไม่ยกเลิก
                                    </button>
                                  </>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={waveActionLoading}
                                    onClick={() => setConfirmCancelWaveId(wave.id)}
                                    className="rounded-lg border border-red-200 bg-white px-2.5 py-1 text-xs font-bold text-red-600 hover:bg-red-50 disabled:opacity-60"
                                  >
                                    ยกเลิกรอบ
                                  </button>
                                )
                              ) : null}

                              <button
                                type="button"
                                aria-expanded={rosterWaveId === wave.id}
                                onClick={() => toggleRoster(wave.id)}
                                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-bold transition-colors ${
                                  rosterWaveId === wave.id
                                    ? "border-blue-300 bg-blue-50 text-blue-700"
                                    : "border-slate-200 bg-white text-slate-700 hover:border-blue-200 hover:text-blue-700"
                                }`}
                              >
                                <Users className="h-3.5 w-3.5" />
                                รายชื่อมอบหมาย
                              </button>
                            </div>
                          </td>
                        </tr>
                        {rosterWaveId === wave.id ? (
                          <tr>
                            <td colSpan={7} className="bg-slate-50/70 p-0">
                              <div className="sticky start-0 w-[100cqw] max-w-full p-3">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap gap-1.5" role="group" aria-label="กรองรายชื่อตามสถานะ">
                                  {rosterFilterTabs.map((tab) => {
                                    const count =
                                      assignmentRoster?.waveId === wave.id
                                        ? tab.value === "all"
                                          ? assignmentRoster.summary.total
                                          : assignmentRoster.summary[tab.value]
                                        : null;
                                    return (
                                      <button
                                        key={tab.value}
                                        type="button"
                                        aria-pressed={rosterFilter === tab.value}
                                        onClick={() => changeRosterFilter(wave.id, tab.value)}
                                        className={`rounded-full border px-3 py-1 text-xs font-bold transition-colors ${
                                          rosterFilter === tab.value
                                            ? "border-blue-600 bg-blue-600 text-white"
                                            : "border-slate-200 bg-white text-slate-600 hover:border-blue-200 hover:text-blue-700"
                                        }`}
                                      >
                                        {tab.label}
                                        {count !== null ? ` (${count.toLocaleString()})` : ""}
                                      </button>
                                    );
                                  })}
                                </div>
                                <button
                                  type="button"
                                  onClick={() => setRosterWaveId(null)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-bold text-slate-600 hover:bg-slate-50"
                                >
                                  <X className="h-3.5 w-3.5" />
                                  ซ่อนรายชื่อ
                                </button>
                              </div>

                              {assignmentRosterError ? (
                                <div role="alert" className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
                                  {assignmentRosterError}{" "}
                                  <button type="button" className="font-semibold underline" onClick={() => loadRosterPage(wave.id, rosterFilter, requestedRosterPage)}>ลองใหม่</button>
                                </div>
                              ) : null}

                              {assignmentRosterLoading ? <InlineLoader variant="table" label="กำลังโหลดรายชื่อ" /> : currentRoster && !assignmentRosterError ? (
                                <div role="region" aria-label="ตารางรายชื่อมอบหมาย" tabIndex={0} className="mt-3 max-h-64 overflow-auto rounded-lg border border-slate-200 bg-white focus-visible:outline focus-visible:-outline-offset-2 focus-visible:outline-blue-700">
                                  <table className="min-w-full divide-y divide-slate-100 text-xs [overflow-wrap:anywhere]">
                                    <thead className="sticky top-0 bg-slate-50 text-left font-bold text-slate-600">
                                      <tr>
                                        <th className="px-3 py-2">ชื่อ</th>
                                        <th className="px-3 py-2">รหัสนักศึกษา</th>
                                        <th className="px-3 py-2">สถานะ</th>
                                        <th className="px-3 py-2">ส่งเมื่อ</th>
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100">
                                      {currentRoster.rows.length === 0 ? (
                                        <tr>
                                          <td colSpan={4} className="px-3 py-6 text-center text-slate-600">
                                            ไม่มีรายชื่อในสถานะนี้
                                          </td>
                                        </tr>
                                      ) : (
                                        currentRoster.rows.map((row) => {
                                          const meta = rosterStatusMeta[row.status] ?? rosterStatusMeta.pending;
                                          return (
                                            <tr key={row.id}>
                                              <td className="px-3 py-2 font-semibold text-slate-900">{row.studentName}</td>
                                              <td className="px-3 py-2 text-slate-600">{row.studentCode || "-"}</td>
                                              <td className="px-3 py-2">
                                                <span
                                                  className={`inline-flex rounded-full border px-2 py-0.5 font-bold ${meta.className}`}
                                                >
                                                  {meta.label}
                                                </span>
                                              </td>
                                              <td className="px-3 py-2 text-slate-600">
                                                {formatThaiDateTime(row.completedAt)}
                                              </td>
                                            </tr>
                                          );
                                        })
                                      )}
                                    </tbody>
                                  </table>
                                </div>
                              ) : null}
                              {currentRoster && rosterTotal > currentRoster.pageSize ? (
                                <ListPaginationFooter
                                  className="mt-2"
                                  total={rosterTotal}
                                  rangeStart={rosterOffset + 1}
                                  rangeEnd={rosterOffset + currentRoster.rows.length}
                                  currentPage={currentRoster.page}
                                  canGoPrev={currentRoster.page > 1}
                                  canGoNext={rosterOffset + currentRoster.pageSize < rosterTotal}
                                  pending={assignmentRosterLoading}
                                  onPrev={() => loadRosterPage(wave.id, rosterFilter, currentRoster.page - 1)}
                                  onNext={() => loadRosterPage(wave.id, rosterFilter, currentRoster.page + 1)}
                                />
                              ) : null}
                              </div>
                            </td>
                          </tr>
                        ) : null}
                        </Fragment>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </SurveyEditorSection>
          ) : (
            <SurveyEditorSection title="รอบเปิด">
              <p className="text-sm text-slate-600">บันทึกแบบสอบถามก่อนสร้างรอบ</p>
            </SurveyEditorSection>
          )}

          <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm lg:grid lg:min-h-[34rem] lg:grid-cols-[minmax(15rem,18rem)_minmax(0,1fr)] xl:grid-cols-[18rem_minmax(0,1fr)]">
            <aside className="border-b border-slate-200 bg-white lg:border-b-0 lg:border-r">
              <div className="border-b border-slate-200 bg-slate-50/70 p-4">
                <div className="mb-3 flex items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-black text-slate-900">โครงสร้างคำถาม</h2>
                    <p className="mt-0.5 text-xs font-medium text-slate-600">
                      {form.questions.length.toLocaleString()} ข้อ
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => addQuestion("TEXT", activeQuestionClientId || undefined)}
                    className="inline-flex h-9 items-center justify-center rounded-lg bg-blue-700 px-3 text-xs font-bold text-white transition-colors hover:bg-blue-800"
                  >
                    <Plus className="mr-1.5 h-3.5 w-3.5" />
                    เพิ่ม
                  </button>
                </div>

                <div className="grid grid-cols-4 gap-2 sm:grid-cols-7 lg:grid-cols-4">
                  {questionTypeQuickActions.map(({ icon: Icon, label, type }) => (
                    <button
                      key={`panel-add-${type}`}
                      type="button"
                      onClick={() => addQuestion(type, activeQuestionClientId || undefined)}
                      className="flex min-h-[3.25rem] flex-col items-center justify-center rounded-lg border border-slate-200 bg-white px-1.5 py-2 text-[10px] font-bold text-slate-600 transition-colors hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700"
                      title={label}
                    >
                      <Icon className="mb-1 h-4 w-4" />
                      <span className="max-w-full truncate">{label}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="max-h-72 space-y-2 overflow-y-auto p-3 lg:max-h-[30rem] xl:max-h-[34rem]">
                {form.questions.map((question, questionIndex) => {
                  const isActiveQuestion = question.clientId === activeQuestionClientId;

                  return (
                    <div
                      key={`structure-${question.clientId}`}
                      className={`group rounded-xl border p-3 transition-colors ${
                        isActiveQuestion
                          ? "border-blue-500 bg-blue-50 shadow-sm"
                          : "border-slate-200 bg-white hover:border-blue-200 hover:bg-slate-50"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => focusQuestion(question.clientId)}
                        className="block w-full text-left"
                      >
                        <span className="mb-1 flex items-center gap-2">
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-black ${
                              isActiveQuestion
                                ? "bg-blue-100 text-blue-700"
                                : "bg-slate-100 text-slate-600"
                            }`}
                          >
                            ข้อ {questionIndex + 1}
                          </span>
                          <span className="truncate text-[10px] font-bold text-slate-600">
                            {questionTypeLabels[question.type]}
                          </span>
                          {question.isRequired ? (
                            <span className="ml-auto text-xs font-black text-red-600">*</span>
                          ) : null}
                        </span>
                        <span
                          className={`line-clamp-2 text-sm leading-5 [overflow-wrap:anywhere] ${
                            isActiveQuestion
                              ? "font-black text-blue-800"
                              : "font-semibold text-slate-800"
                          }`}
                        >
                          {question.prompt.trim() || "ยังไม่ได้ใส่คำถาม"}
                        </span>
                      </button>

                      <div className="mt-3 flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => moveQuestion(question.clientId, -1)}
                          disabled={questionIndex === 0}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 transition-colors hover:bg-white disabled:cursor-not-allowed disabled:opacity-35"
                          title="เลื่อนขึ้น"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveQuestion(question.clientId, 1)}
                          disabled={questionIndex === form.questions.length - 1}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 transition-colors hover:bg-white disabled:cursor-not-allowed disabled:opacity-35"
                          title="เลื่อนลง"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => addQuestion("TEXT", question.clientId)}
                          className="ml-auto inline-flex h-8 items-center justify-center rounded-lg border border-slate-200 bg-white px-2 text-xs font-bold text-slate-600 transition-colors hover:border-blue-200 hover:text-blue-700"
                        >
                          <Plus className="mr-1 h-3.5 w-3.5" />
                          ต่อ
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </aside>

            <div id="survey-question-editor" className="min-w-0 bg-slate-50/60 p-4 sm:p-5 lg:max-h-[38rem] lg:overflow-y-auto lg:p-6 xl:max-h-[42rem]">
              {activeQuestion ? (
                <div className="mx-auto max-w-2xl space-y-5">
                  <div className="ui-split-row flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <span className="inline-flex items-center gap-2 rounded-full bg-blue-100 px-3 py-1 text-xs font-black text-blue-700">
                        <ClipboardList className="h-3.5 w-3.5" />
                        กำลังแก้ข้อ {form.questions.findIndex((question) => question.clientId === activeQuestion.clientId) + 1}
                      </span>
                      <h3 className="mt-2 text-xl font-black text-slate-900">
                        {questionTypeLabels[activeQuestion.type]}
                      </h3>
                    </div>

                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => moveQuestion(activeQuestion.clientId, -1)}
                        disabled={form.questions.findIndex((question) => question.clientId === activeQuestion.clientId) === 0}
                        className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                        title="เลื่อนขึ้น"
                      >
                        <ArrowUp className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveQuestion(activeQuestion.clientId, 1)}
                        disabled={form.questions.findIndex((question) => question.clientId === activeQuestion.clientId) === form.questions.length - 1}
                        className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                        title="เลื่อนลง"
                      >
                        <ArrowDown className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => removeQuestion(activeQuestion.clientId)}
                        disabled={form.questions.length <= 1}
                        className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-red-200 bg-white text-red-600 transition-colors hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-40"
                        title="ลบคำถาม"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
                    <div className="grid gap-5">
                      <div>
                        <label className="mb-2 block text-sm font-black text-slate-800">
                          คำถาม
                        </label>
                        <textarea
                          rows={3}
                          value={activeQuestion.prompt}
                          onChange={(event) => updateQuestion(activeQuestion.clientId, { prompt: event.target.value })}
                          maxLength={800}
                          placeholder="พิมพ์คำถามที่ต้องการถาม"
                          className="w-full resize-y rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-base font-semibold leading-7 text-slate-900 outline-none transition focus:border-blue-400 focus:bg-white focus:ring-4 focus:ring-blue-100"
                        />
                      </div>

                      <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_14rem]">
                        <div>
                          <label className="mb-2 block text-sm font-black text-slate-800">
                            คำอธิบายใต้คำถาม
                          </label>
                          <input
                            type="text"
                            value={activeQuestion.description || ""}
                            onChange={(event) => updateQuestion(activeQuestion.clientId, { description: event.target.value })}
                            maxLength={1200}
                            placeholder="เว้นว่างได้"
                            className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-medium text-slate-900 outline-none transition focus:border-blue-400 focus:ring-4 focus:ring-blue-100"
                          />
                        </div>

                        <div>
                          <label className="mb-2 block text-sm font-black text-slate-800">
                            ชนิดคำถาม
                          </label>
                          <select
                            value={activeQuestion.type}
                            onChange={(event) => changeQuestionType(activeQuestion.clientId, event.target.value as SurveyQuestionType)}
                            className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-semibold text-slate-900 outline-none transition focus:border-blue-400 focus:ring-4 focus:ring-blue-100"
                          >
                            {Object.entries(questionTypeLabels).map(([type, label]) => (
                              <option key={type} value={type}>
                                {label}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      {!usesGhqScoring && activeQuestion.type !== "SINGLE_CHOICE" && activeQuestion.type !== "MULTIPLE_CHOICE" ? (
                        <div className="max-w-xs">
                          <label className="block text-sm font-semibold text-slate-700">
                            คะแนนคงที่เมื่อตอบ
                            <input type="number" min={-100000} max={100000} step={1}
                              value={activeQuestion.pointsWhenAnswered ?? ""}
                              onChange={(event) => updateQuestion(activeQuestion.clientId, { pointsWhenAnswered: event.target.value === "" ? null : Number(event.target.value) })}
                              className="mt-2 min-h-11 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
                            />
                          </label>
                          <p className="mt-1 text-xs text-slate-600">
                            {activeQuestion.type === "SCALE" || (activeQuestion.type === "NUMBER" && (activeQuestion.maxValue ?? 0) > 0)
                              ? "เว้นว่างเพื่อใช้ตัวเลขที่ตอบเป็นคะแนน"
                              : "เว้นว่างหากข้อนี้ไม่มีคะแนน"}
                          </p>
                        </div>
                      ) : null}
                      <div className="flex flex-wrap gap-2">
                        <label className="inline-flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-bold text-slate-700">
                          <AnimatedCheckbox
                            checked={activeQuestion.isRequired}
                            onChange={(event) => updateQuestion(activeQuestion.clientId, { isRequired: event.target.checked })}
                          />
                          จำเป็นต้องตอบ
                        </label>
                        <label className="inline-flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-bold text-slate-700">
                          <AnimatedCheckbox
                            checked={activeQuestion.retainAnswer ?? false}
                            onChange={(event) => updateQuestion(activeQuestion.clientId, { retainAnswer: event.target.checked })}
                          />
                          เก็บคำตอบข้อนี้
                        </label>
                      </div>
                      {activeQuestion.retainAnswer ? null : (
                        <p className="text-sm text-slate-700">คำตอบข้อนี้จะไม่ถูกบันทึก เหลือเฉพาะคะแนน และเปิดดูย้อนหลังไม่ได้</p>
                      )}
                    </div>
                  </div>

                  {activeQuestion.type === "SINGLE_CHOICE" || activeQuestion.type === "MULTIPLE_CHOICE" ? (
                    <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                      <div className="ui-split-row flex flex-col gap-3 border-b border-slate-200 bg-slate-50/80 p-4 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                          <h4 className="text-sm font-black text-slate-900">ตัวเลือกคำตอบ</h4>
                          <p className="mt-0.5 text-xs font-medium text-slate-600">
                            {activeQuestion.options.length.toLocaleString()} ตัวเลือก
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => addQuestionOption(activeQuestion.clientId)}
                          className="inline-flex h-9 items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 transition-colors hover:border-blue-200 hover:text-blue-700"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          เพิ่มตัวเลือก
                        </button>
                      </div>

                      <div id={`question-options-${activeQuestion.clientId}`} className="max-h-[24rem] space-y-2 overflow-y-auto p-3 sm:p-4">
                        {activeQuestion.options.map((option, optionIndex) => (
                          <div
                            key={`${activeQuestion.clientId}-${optionIndex}`}
                            className="grid grid-cols-[minmax(0,1fr)_2.75rem] items-end gap-2 rounded-xl border border-slate-100 bg-white p-2 sm:grid-cols-[minmax(0,1fr)_6.5rem_2.75rem]"
                          >
                            <label className="col-span-2 min-w-0 text-xs font-semibold text-slate-700 sm:col-span-1">
                              ตัวเลือก {optionIndex + 1}
                              <input type="text" value={option.label}
                                onChange={(event) => updateQuestionOption(activeQuestion.clientId, optionIndex, { label: event.target.value })}
                                className="mt-1 min-h-11 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
                              />
                            </label>
                            <label className="min-w-0 text-xs font-semibold text-slate-700">
                              <span aria-hidden>คะแนน</span>
                              <input type="number" aria-label={`คะแนนตัวเลือก ${optionIndex + 1}`} min={-100000} max={100000} step={1}
                                readOnly={usesGhqScoring} value={usesGhqScoring ? optionIndex : option.score ?? ""}
                                onChange={(event) => updateQuestionOption(activeQuestion.clientId, optionIndex, { score: event.target.value === "" ? null : Number(event.target.value) })}
                                className="mt-1 min-h-11 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100 read-only:bg-slate-50"
                              />
                            </label>
                            <button
                              type="button"
                              onClick={() => removeQuestionOption(activeQuestion.clientId, optionIndex)}
                              disabled={activeQuestion.options.length <= 2}
                              className="inline-flex size-11 items-center justify-center rounded-lg border border-red-200 text-red-600 transition-colors hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-40"
                              aria-label={`ลบตัวเลือก ${optionIndex + 1}`}
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  {activeQuestion.type === "SCALE" || activeQuestion.type === "NUMBER" ? (
                    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                      <h4 className="text-sm font-black text-slate-900">ช่วงตัวเลขที่ตอบได้</h4>
                      <div className="mt-4 grid gap-4 sm:grid-cols-2">
                        <div>
                          <label className="mb-2 block text-sm font-bold text-slate-700">
                            ค่าต่ำสุด
                          </label>
                          <input
                            type="number"
                            value={activeQuestion.minValue ?? ""}
                            onChange={(event) => updateQuestion(activeQuestion.clientId, { minValue: event.target.value === "" ? null : Number(event.target.value) })}
                            className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none transition focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
                          />
                        </div>
                        <div>
                          <label className="mb-2 block text-sm font-bold text-slate-700">
                            ค่าสูงสุด
                          </label>
                          <input
                            type="number"
                            value={activeQuestion.maxValue ?? ""}
                            onChange={(event) => updateQuestion(activeQuestion.clientId, { maxValue: event.target.value === "" ? null : Number(event.target.value) })}
                            className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none transition focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
                          />
                        </div>
                      </div>
                    </div>
                  ) : null}

                  <button
                    type="button"
                    onClick={() => addQuestion("TEXT", activeQuestion.clientId)}
                    className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-bold text-slate-700 transition-colors hover:bg-slate-50 sm:w-auto"
                  >
                    <Plus className="h-4 w-4" />
                    เพิ่มคำถามต่อจากข้อนี้
                  </button>
                </div>
              ) : (
                <div className="flex min-h-[24rem] items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white text-sm font-medium text-slate-600">
                  เลือกคำถามจากด้านซ้ายเพื่อแก้ไข
                </div>
              )}
            </div>
          </section>



        </form>
      )}

            </div>
          </div>
    </AppDialogShell>
  ) : null;
}
