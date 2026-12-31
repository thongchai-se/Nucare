"use client";

import { AnimatedCheckbox } from "@/components/ui/animated-checkbox";
import { Fragment, useEffect, useId, useMemo, useState, type Dispatch, type FormEvent, type SetStateAction } from "react";
import { flushSync } from "react-dom";
import { SurveyQuestionList, type SurveyQuestionActions, type SurveyQuestionForm } from "@/components/admin/survey-question-list";
import { AppDialogHeader, AppDialogShell } from "@/components/ui/app-dialog-shell";
import { ListPaginationFooter } from "@/components/ui/list-pagination-footer";
import { InlineLoader } from "@/components/ui/page-loader";
import { UiChipGroup } from "@/components/ui/ui-chip-group";
import { AlertCircle, Copy, Eye, Layers, Loader2, Plus, Trash2, Users, X } from "lucide-react";
import type {
  Survey,
  SurveyAssignmentRosterState,
  SurveyAssignmentRowStatus,
  SurveyAssignmentStatusFilter,
  SurveyAudienceType,
  SurveyEligibilityRule,
  SurveyFrequency,
  SurveyInstrumentCode,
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
import { UI_ACTION_SECONDARY_COMPACT, UI_DIALOG_CANCEL, UI_DIALOG_PRIMARY } from "@/lib/ui-classes";
import { RISK_LABELS } from "@/lib/risk-labels";

export type { SurveyQuestionForm };

type EditorTab = "questions" | "settings" | "waves";

const GROUP_HEADING = "text-base font-bold text-slate-900 lg:col-span-2";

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

type SurveyEditorViewProps = SurveyQuestionActions & {
  editorOpen: boolean;
  form: SurveyFormState;
  setForm: Dispatch<SetStateAction<SurveyFormState>>;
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
  /** เปิดที่แท็บ "รอบเปิด" ทันทีเมื่อเข้าจากปุ่มดู/ปิดรอบ */
  openWavesSection?: boolean;
  /** เพิ่มค่าเมื่อบันทึกไม่ผ่านการตรวจ เพื่อพากลับไปแท็บคำถาม */
  validationAttempt?: number;
};

export function SurveyEditorView(props: SurveyEditorViewProps) {
  const {
    editorOpen,
    form,
    setForm,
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
    validationAttempt = 0,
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

  const [tab, setTab] = useState<EditorTab>("questions");
  useEffect(() => {
    if (editorOpen) setTab(openWavesSection ? "waves" : "questions");
  }, [editorOpen, openWavesSection]);
  useEffect(() => {
    if (validationAttempt) setTab("questions");
  }, [validationAttempt]);
  // ช่องที่เบราว์เซอร์ตีตกอาจอยู่แท็บที่ซ่อน ต้องเปิดทันทีก่อนเบราว์เซอร์ย้ายโฟกัส
  const showTab = (next: EditorTab) => flushSync(() => setTab(next));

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

  const tabs: Array<{ value: EditorTab; label: string }> = [
    { value: "questions", label: loadingData ? "คำถาม" : `คำถาม ${form.questions.length.toLocaleString()} ข้อ` },
    { value: "settings", label: "ตั้งค่า" },
    ...(form.id ? [{ value: "waves" as const, label: "รอบเปิด" }] : []),
  ];

  return editorOpen ? (
    <AppDialogShell labelledBy={titleId} panelClassName="max-w-3xl h-[calc(100dvh-2rem)]">
      <AppDialogHeader titleId={titleId} title={form.id ? "แก้ไขแบบสอบถาม" : "สร้างแบบสอบถามใหม่"}
        subtitle={form.title.trim()} onClose={closeEditor} closeLabel="ปิดหน้าต่างแก้ไขแบบสอบถาม" busy={saving} />
      <div className="shrink-0 border-b border-slate-200 bg-white px-4 py-2 sm:px-6">
        <UiChipGroup options={tabs} value={tab} onChange={setTab} />
      </div>
      {serverError ? (
        <div role="alert" className="flex shrink-0 items-start gap-3 border-b border-red-200 bg-red-50 px-4 py-3 sm:px-6">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden />
          <p className="min-w-0 flex-1 text-sm font-semibold text-red-700 [overflow-wrap:anywhere]">{serverError}</p>
          <button type="button" onClick={() => setServerError("")} aria-label="ปิดข้อความ"
            className="rounded-md p-0.5 text-red-600 transition-colors hover:bg-red-100">
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>
      ) : null}
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-slate-50 p-3 sm:p-5">
        {loadingData ? (
          <InlineLoader variant="form" label="กำลังโหลดข้อมูลแบบสอบถาม" />
        ) : (
          <form id="admin-survey-form" onSubmit={handleSave}>
            <div hidden={tab !== "questions"} onInvalidCapture={() => showTab("questions")} className="space-y-4">
              <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
              <div>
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

              <div>
                <label htmlFor="survey-description" className="mb-2 block text-sm font-bold text-slate-700">
                  คำอธิบาย
                </label>
                <textarea
                  id="survey-description"
                  value={form.description}
                  onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))}
                  rows={2}
                  maxLength={4000}
                  className="w-full resize-y rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-medium text-slate-900 outline-none transition focus:border-blue-400 focus:ring-4 focus:ring-blue-100"
                />
              </div>
              </div>
              <SurveyQuestionList
                questions={form.questions} activeClientId={activeQuestionClientId} usesGhqScoring={usesGhqScoring}
                focusQuestion={focusQuestion} changeQuestionType={changeQuestionType} addQuestion={addQuestion}
                removeQuestion={removeQuestion} moveQuestion={moveQuestion} updateQuestion={updateQuestion}
                updateQuestionOption={updateQuestionOption} addQuestionOption={addQuestionOption}
                removeQuestionOption={removeQuestionOption}
              />
            </div>

            <div hidden={tab !== "settings"} onInvalidCapture={() => showTab("settings")} className="space-y-4">
              <div className="grid gap-4 rounded-xl border border-slate-200 bg-white p-4 sm:p-5 lg:grid-cols-2">
                <h3 className={GROUP_HEADING}>การเปิดให้ทำ</h3>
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

              <h3 className={`${GROUP_HEADING} border-t border-slate-200 pt-4`}>ผู้ที่ต้องทำ</h3>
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
              <h3 className={`${GROUP_HEADING} border-t border-slate-200 pt-4`}>การให้คะแนน</h3>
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

              {form.id ? (
                <div className="flex flex-wrap items-end gap-3">
                  <button type="button" onClick={() => onOpenPublishVersion?.()} disabled={!onOpenPublishVersion}
                    className={`${UI_ACTION_SECONDARY_COMPACT} min-h-11`}>
                    <Layers className="size-4" aria-hidden /> เกณฑ์คะแนน
                  </button>
                  {latestVersion ? (
                    <span className="pb-3 text-sm text-slate-600"
                      title={`เวอร์ชันล่าสุด ${latestVersion.questionCount.toLocaleString()} คำถาม · ${latestVersion.responseCount.toLocaleString()} คำตอบ`}>
                      เวอร์ชัน {latestVersion.version.toLocaleString()}
                    </span>
                  ) : null}
                </div>
              ) : null}
              </div>

              {form.id ? (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="text-xs text-slate-600">เลขอ้างอิง {formatOfficialRecordCode({ id: form.id, entityType: "Survey" })}</p>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className={`${UI_ACTION_SECONDARY_COMPACT} min-h-11`}
                      title="ทำสำเนาจากฉบับที่บันทึกแล้ว เป็นฉบับร่างใหม่ (การแก้ไขที่ยังไม่บันทึกจะไม่ถูกคัดลอก)"
                      disabled={!onDuplicateSurvey || !selectedSurvey || duplicating}
                      onClick={() => { if (selectedSurvey) void onDuplicateSurvey?.(selectedSurvey); }}>
                      {duplicating ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Copy className="size-4" aria-hidden />}
                      ทำสำเนา
                    </button>
                    <button type="button" className={`${UI_ACTION_SECONDARY_COMPACT} min-h-11 !text-red-700`}
                      onClick={() => { if (selectedSurvey) void handleRequestDeleteSurvey(selectedSurvey); }}>
                      <Trash2 className="size-4" aria-hidden /> ลบแบบสอบถาม
                    </button>
                  </div>
                </div>
              ) : null}
            </div>

            {form.id ? (
              <div id="survey-waves" hidden={tab !== "waves"} className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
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
                        <th className="whitespace-nowrap px-3 py-2">เทอม</th>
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
              </div>
            ) : null}
          </form>
        )}
      </div>
      <footer className="flex shrink-0 justify-center gap-2 border-t border-slate-200 bg-white px-4 py-3">
        {form.id ? (
          <button type="button" onClick={() => void onPreviewSurvey?.()} disabled={!onPreviewSurvey || loadingData}
            title="ดูแบบสอบถามตามที่นักศึกษาจะเห็น (ตามที่บันทึกล่าสุด)" className={`${UI_DIALOG_CANCEL} gap-2`}>
            <Eye className="size-4" aria-hidden /> พรีวิว
          </button>
        ) : null}
        <button type="submit" form="admin-survey-form" disabled={saving || loadingData} className={UI_DIALOG_PRIMARY}>
          <ConfirmSubmitLabel busy={saving}>บันทึกแบบสอบถาม</ConfirmSubmitLabel>
        </button>
      </footer>
    </AppDialogShell>
  ) : null;
}
