"use client";

import { FormEvent, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { FileText, X } from "lucide-react";
import { SurveyEditorView } from "@/components/admin/survey-editor-view";
import { SurveyResponseSummary } from "@/components/admin/survey-response-summary";
import { SurveyResultsOverview } from "@/components/admin/survey-results-overview";
import { GroupRoundsCard } from "@/components/student-development/group-rounds-card";
import { SurveyLinkMapView } from "@/components/student-development/survey-link-map";
import { describeIncomingLinks, type SurveyLinkMap } from "@/lib/survey-links";
import { SurveyListView } from "@/components/admin/survey-list-view";
import { SurveyPreviewModal } from "@/components/admin/survey-preview-modal";
import { SurveyPublishVersionModal } from "@/components/admin/survey-publish-version-modal";
import { DeleteSurveyDialog } from "@/components/delete-survey-dialog";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { RoleToast, type RoleToastTone } from "@/components/role-toast";
import { AppDialogHeader, AppDialogShell } from "@/components/ui/app-dialog-shell";
import { InlineAlert } from "@/components/ui/inline-alert";
import { InlineLoader } from "@/components/ui/page-loader";
import { UiChipGroup } from "@/components/ui/ui-chip-group";
import { UI_PAGE_DESCRIPTION, UI_PAGE_TITLE } from "@/lib/ui-classes";
import { describeSurveyOpening, describeWaveNotification, waveOpenedTitle, type WaveNotifyResult } from "@/lib/wave-notification";
import api from "@/lib/axios";
import { getApiErrorMessage as getErrorMessage } from "@/lib/api-error";
import { downloadCsv, pushCsvSection, pushKeyValueRows, pushRetainedAnswerRows } from "@/lib/csv-export";
import { formatOfficialRecordCode } from "@/lib/official-ref";
import { getUnratedResultLabel, resolveSurveySummaryId } from "@/lib/survey-response-summary";
import { filterResponseDownload } from "@/lib/table-download";
import { toDateTimeLocalValue, type SurveyWaveSubmission } from "@/lib/survey-schedule";
import { SurveyWaveModal } from "@/components/admin/survey-wave-modal";
import { pickLatestVersion } from "@/lib/survey-scoring-rules-input";
import type {
  Ghq28DistressLevel,
  Survey,
  SurveyAdminPreview,
  SurveyAssignmentRosterResponse,
  SurveyAssignmentRosterState,
  SurveyAssignmentStatusFilter,
  SurveyEligibilityRule,
  SurveyQuestion,
  SurveyQuestionOption,
  SurveyQuestionType,
  SurveyRiskLevel,
  SurveyResponseRow,
  SurveyRetainedAnswerExportRow,
  SurveyScoringRules,
  SurveyStatus,
  SurveyVersionSummary,
  SurveyWaveSummary,
} from "@/types/survey";
import { getOpenSurveyWave } from "@/lib/survey-open-wave";
import type { SurveyFormState } from "@/components/admin/survey-editor-view";
import { localDateInputValue } from "@/lib/schedule-datetime";

type SurveyQuestionForm = Omit<SurveyQuestion, "id" | "order"> & {
  clientId: string;
  id?: string;
  order?: number;
};

type SurveyForm = SurveyFormState;

const emptyEligibilityRule = (): SurveyEligibilityRule => ({
  priorRiskLevels: [],
  wellnessSignalCodes: [],
  studyYears: [],
  sections: [],
});

type SurveysResponse = {
  surveys: Survey[];
};

type SurveyResponse = {
  survey: Survey;
};

type SurveyResponsesResponse = {
  survey: Survey;
  responses: SurveyResponseRow[];
};

type SurveyExportResponse = {
  survey: Pick<Survey, "id" | "title" | "instrumentCode">;
  responses: SurveyResponseRow[];
  answers: SurveyRetainedAnswerExportRow[];
};

type ToastState = {
  description: string;
  open: boolean;
  title: string;
  tone: RoleToastTone;
};

const statusLabels: Record<SurveyStatus, string> = {
  DRAFT: "ฉบับร่าง",
  PUBLISHED: "เผยแพร่",
  ARCHIVED: "เก็บถาวร",
};

const surveyRiskMeta: Record<SurveyRiskLevel, { className: string; label: string }> = {
  NORMAL: {
    className: "bg-emerald-700 text-white",
    label: "ปกติ",
  },
  MEDIUM: {
    className: "bg-amber-700 text-white",
    label: "เฝ้าระวัง",
  },
  HIGH: {
    className: "bg-red-600 text-white",
    label: "คัดกรองสูง",
  },
};

const ghq28DistressMeta: Record<Ghq28DistressLevel, { className: string; label: string }> = {
  NORMAL: {
    className: "bg-emerald-700 text-white",
    label: "ปกติ",
  },
  MILD: {
    className: "bg-[#0057A8] text-white",
    label: "ทุกข์ใจระดับน้อย",
  },
  MODERATE: {
    className: "bg-amber-700 text-white",
    label: "ทุกข์ใจระดับปานกลาง",
  },
  SEVERE: {
    className: "bg-red-600 text-white",
    label: "ทุกข์ใจระดับรุนแรง",
  },
};

const isGhq28SurveyTitle = (title: string): boolean =>
  /GHQ\s*-?\s*28/i.test(title) || title.includes("แบบทดสอบสุขภาพทั่วไป");

const formatSurveyScore = (response: SurveyResponseRow): string => {
  if (response.totalScore === null || response.maxScore <= 0) {
    return "-";
  }

  return `${response.totalScore.toLocaleString()} / ${response.maxScore.toLocaleString()}`;
};

const formatSurveyPercent = (response: SurveyResponseRow): string =>
  response.scorePercent === null ? "-" : `${response.scorePercent.toLocaleString()}%`;

const newClientId = (): string =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `draft-${Date.now()}-${Math.random().toString(36).slice(2)}`;

const defaultOptions = (): SurveyQuestionOption[] => [
  { label: "ตัวเลือก 1", score: null, value: "option_1" },
  { label: "ตัวเลือก 2", score: null, value: "option_2" },
];

const createQuestion = (type: SurveyQuestionType = "TEXT"): SurveyQuestionForm => ({
  clientId: newClientId(),
  type,
  prompt: "",
  description: null,
  isRequired: true,
  // ปิดไว้แล้วคำตอบจะหายหลังส่ง จึงให้ผู้สร้างเลือกปิดเอง
  retainAnswer: true,
  options:
    type === "SINGLE_CHOICE" || type === "MULTIPLE_CHOICE"
      ? defaultOptions()
      : [],
  minValue: type === "SCALE" ? 1 : null,
  maxValue: type === "SCALE" ? 5 : null,
});

const createGhq28ChoiceQuestion = (
  order: number,
  prompt: string,
  labels: [string, string, string, string]
): SurveyQuestionForm => ({
  ...createQuestion("SINGLE_CHOICE"),
  prompt,
  retainAnswer: false,
  order,
  options: labels.map((label, index) => ({
    label,
    score: index,
    value: `ghq28_q${String(order).padStart(2, "0")}_${index + 1}`,
  })),
});

const createBlankSurveyForm = (): SurveyForm => ({
  title: "แบบสอบถามใหม่",
  description: "",
  status: "DRAFT",
  isActive: false,
  startsAt: "",
  endsAt: "",
  frequency: "ONE_SHOT",
  scheduleEvery: null,
  scheduleUnit: null,
  audienceType: "ALL_STUDENTS",
  instrumentCode: "CUSTOM",
  eligibilityRule: emptyEligibilityRule(),
  questions: [
    {
      ...createQuestion("TEXT"),
      prompt: "คำถามที่ 1",
    },
  ],
});

const createGhq28SurveyForm = (): SurveyForm => ({
  title: "แบบทดสอบสุขภาพทั่วไป Thai GHQ-28",
  description:
    "นึกถึงช่วงสองถึงสามสัปดาห์ที่ผ่านมา แล้วเลือกคำตอบที่ตรงกับคุณที่สุด ไม่มีคำตอบถูกหรือผิด",
  status: "DRAFT",
  isActive: false,
  startsAt: "",
  endsAt: "",
  frequency: "ONE_SHOT",
  scheduleEvery: null,
  scheduleUnit: null,
  audienceType: "ALL_STUDENTS",
  instrumentCode: "GHQ28",
  eligibilityRule: emptyEligibilityRule(),
  questions: [
    createGhq28ChoiceQuestion(1, "รู้สึกสบายและมีสุขภาพดี", [
      "ดีกว่าปกติ",
      "เหมือนปกติ",
      "แย่กว่าปกติ",
      "แย่กว่าปกติมาก",
    ]),
    createGhq28ChoiceQuestion(2, "รู้สึกต้องการยาบำรุงให้มีกำลังวังชา", [
      "ไม่เลย",
      "ไม่มากกว่าปกติ",
      "ค่อนข้างมากกว่าปกติ",
      "มากกว่าปกติมาก",
    ]),
    createGhq28ChoiceQuestion(3, "รู้สึกทรุดโทรมและสุขภาพไม่ดี", [
      "ไม่เลย",
      "ไม่มากกว่าปกติ",
      "ค่อนข้างมากกว่าปกติ",
      "มากกว่าปกติ",
    ]),
    createGhq28ChoiceQuestion(4, "รู้สึกไม่สบาย", [
      "ไม่เลย",
      "ไม่มากกว่าปกติ",
      "ค่อนข้างมากกว่าปกติ",
      "มากกว่าปกติ",
    ]),
    createGhq28ChoiceQuestion(5, "เจ็บหรือปวดบริเวณศีรษะ", [
      "ไม่เลย",
      "ไม่มากกว่าปกติ",
      "ค่อนข้างมากกว่าปกติ",
      "มากกว่าปกติ",
    ]),
    createGhq28ChoiceQuestion(6, "รู้สึกตึงหรือคล้ายมีแรงกดที่ศีรษะ", [
      "ไม่เลย",
      "ไม่มากกว่าปกติ",
      "ค่อนข้างมากกว่าปกติ",
      "มากกว่าปกติ",
    ]),
    createGhq28ChoiceQuestion(7, "มีอาการวูบร้อนหรือหนาว", [
      "ไม่เลย",
      "ไม่มากกว่าปกติ",
      "ค่อนข้างมากกว่าปกติ",
      "มากกว่าปกติ",
    ]),
    createGhq28ChoiceQuestion(8, "นอนไม่หลับเพราะกังวลใจ", [
      "ไม่เลย",
      "ไม่มากกว่าปกติ",
      "ค่อนข้างมากกว่าปกติ",
      "มากกว่าปกติ",
    ]),
    createGhq28ChoiceQuestion(9, "ไม่สามารถนอนหลับสนิทหลังจากหลับแล้ว", [
      "ไม่เลย",
      "ไม่มากกว่าปกติ",
      "ค่อนข้างมากกว่าปกติ",
      "มากกว่าปกติ",
    ]),
    createGhq28ChoiceQuestion(10, "รู้สึกตึงเครียดอยู่ตลอดเวลา", [
      "ไม่เลย",
      "ไม่มากกว่าปกติ",
      "ค่อนข้างมากกว่าปกติ",
      "มากกว่าปกติ",
    ]),
    createGhq28ChoiceQuestion(11, "รู้สึกหงุดหงิด อารมณ์ไม่ดี", [
      "ไม่เลย",
      "ไม่มากกว่าปกติ",
      "ค่อนข้างมากกว่าปกติ",
      "มากกว่าปกติ",
    ]),
    createGhq28ChoiceQuestion(12, "รู้สึกกลัวหรือตกใจโดยไม่มีเหตุผลสมควร", [
      "ไม่เคย",
      "ไม่มากกว่าปกติ",
      "ค่อนข้างมากกว่าปกติ",
      "มากกว่าปกติ",
    ]),
    createGhq28ChoiceQuestion(13, "รู้สึกเรื่องต่าง ๆ ทับถมจนรับไม่ไหว", [
      "ไม่เลย",
      "ไม่มากกว่าปกติ",
      "ค่อนข้างมากกว่าปกติ",
      "มากกว่าปกติ",
    ]),
    createGhq28ChoiceQuestion(14, "รู้สึกกังวล กระวนกระวาย และเครียดอยู่ตลอดเวลา", [
      "ไม่เลย",
      "ไม่มากกว่าปกติ",
      "ค่อนข้างมากกว่าปกติ",
      "มากกว่าปกติ",
    ]),
    createGhq28ChoiceQuestion(15, "หาอะไรทำให้ตัวเองไม่มีเวลาว่างได้", [
      "มากกว่าปกติ",
      "เหมือนเดิม",
      "ค่อนข้างน้อยกว่าปกติ",
      "น้อยกว่าปกติ",
    ]),
    createGhq28ChoiceQuestion(16, "ทำอะไรช้ากว่าปกติ", [
      "เร็วกว่าปกติ",
      "เหมือนปกติ",
      "ช้ากว่าปกติ",
      "ช้ากว่าปกติมาก",
    ]),
    createGhq28ChoiceQuestion(17, "รู้สึกโดยทั่วไปแล้วทำอะไร ๆ ได้ดี", [
      "ดีกว่าปกติ",
      "เหมือนปกติ",
      "ดีน้อยกว่าปกติ",
      "ดีน้อยกว่าปกติมาก",
    ]),
    createGhq28ChoiceQuestion(18, "พอใจกับการทำงานที่ลุล่วงไป", [
      "มากกว่าปกติ",
      "พอ ๆ กับตามปกติ",
      "น้อยกว่าปกติ",
      "น้อยกว่าปกติมาก",
    ]),
    createGhq28ChoiceQuestion(19, "รู้สึกว่าทำตัวให้เป็นประโยชน์ในเรื่องต่าง ๆ", [
      "มากกว่าปกติ",
      "เหมือนปกติ",
      "น้อยกว่าปกติ",
      "น้อยกว่าปกติมาก",
    ]),
    createGhq28ChoiceQuestion(20, "รู้สึกสามารถตัดสินใจเรื่องต่าง ๆ ได้", [
      "มากกว่าปกติ",
      "เหมือนปกติ",
      "น้อยกว่าปกติ",
      "น้อยกว่าปกติมาก",
    ]),
    createGhq28ChoiceQuestion(21, "สามารถมีความสุขกับกิจกรรมในชีวิตประจำวันได้", [
      "มากกว่าปกติ",
      "เหมือนปกติ",
      "น้อยกว่าปกติ",
      "น้อยกว่าปกติมาก",
    ]),
    createGhq28ChoiceQuestion(22, "คิดว่าตัวเองเป็นคนไร้ค่า", [
      "ไม่เลย",
      "ไม่มากกว่าปกติ",
      "ค่อนข้างมากกว่าปกติ",
      "มากกว่าปกติ",
    ]),
    createGhq28ChoiceQuestion(23, "รู้สึกชีวิตนี้หมดหวังโดยสิ้นเชิง", [
      "ไม่เลย",
      "ไม่มากกว่าปกติ",
      "ค่อนข้างมากกว่าปกติ",
      "มากกว่าปกติมาก",
    ]),
    createGhq28ChoiceQuestion(24, "รู้สึกไม่คุ้มค่าที่จะมีชีวิตอยู่ต่อไป", [
      "ไม่เลย",
      "ไม่มากกว่าปกติ",
      "ค่อนข้างมากกว่าปกติ",
      "มากกว่าปกติมาก",
    ]),
    createGhq28ChoiceQuestion(25, "คิดว่ามีความเป็นไปได้ที่อยากจบชีวิตตัวเอง", [
      "ไม่อย่างแน่นอน",
      "ไม่คิดว่าเป็นอย่างนั้น",
      "มีอยู่บ้างเหมือนกัน",
      "มีแน่ ๆ",
    ]),
    createGhq28ChoiceQuestion(26, "รู้สึกว่าบางครั้งทำอะไรไม่ได้เลยเพราะประสาทตึงเครียดมาก", [
      "ไม่เลย",
      "ไม่มากกว่าปกติ",
      "ค่อนข้างมากกว่าปกติ",
      "มากกว่าปกติมาก",
    ]),
    createGhq28ChoiceQuestion(27, "พบว่าตัวเองรู้สึกอยากตายไปให้พ้น ๆ", [
      "ไม่เลย",
      "ไม่มากกว่าปกติ",
      "ค่อนข้างมากกว่าปกติ",
      "มากกว่าปกติมาก",
    ]),
    createGhq28ChoiceQuestion(28, "พบว่ามีความรู้สึกที่อยากจะทำลายชีวิตตัวเองเข้ามาอยู่ในความคิดเสมอ", [
      "ไม่อย่างแน่นอน",
      "ไม่คิดว่าเป็นอย่างนั้น",
      "มีอยู่เหมือนกัน",
      "มีแน่ ๆ",
    ]),
    {
      ...createQuestion("TEXTAREA"),
      prompt: "นักศึกษาต้องการรับความช่วยเหลือ / ให้คำปรึกษาจากอาจารย์ท่านใดหรือไม่ เรื่องใดโปรดระบุ",
      isRequired: false,
      retainAnswer: true,
      order: 29,
    },
  ],
});

const formatDateTimeInput = (value: string | null): string => toDateTimeLocalValue(value);

const formatThaiDateTime = (value: string | null): string => {
  if (!value) {
    return "-";
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "-";
  }

  return new Intl.DateTimeFormat("th-TH", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
};

const surveyToForm = (survey: Survey): SurveyForm => ({
  id: survey.id,
  title: survey.title,
  description: survey.description || "",
  status: survey.status,
  isActive: survey.isActive,
  startsAt: formatDateTimeInput(survey.startsAt),
  endsAt: formatDateTimeInput(survey.endsAt),
  frequency: survey.frequency ?? "ONE_SHOT",
  scheduleEvery: survey.scheduleEvery ?? null,
  scheduleUnit: survey.scheduleUnit ?? null,
  audienceType: survey.audienceType ?? "ALL_STUDENTS",
  instrumentCode: survey.instrumentCode ?? (survey.title.includes("GHQ") ? "GHQ28" : "CUSTOM"),
  eligibilityRule: survey.eligibilityRule
    ? {
        priorRiskLevels: survey.eligibilityRule.priorRiskLevels ?? [],
        wellnessSignalCodes: survey.eligibilityRule.wellnessSignalCodes ?? [],
        studyYears: survey.eligibilityRule.studyYears ?? [],
        sections: survey.eligibilityRule.sections ?? [],
      }
    : emptyEligibilityRule(),
  questions: survey.questions.map((question) => ({
    ...question,
    clientId: question.id,
    description: question.description || "",
    options: question.options || [],
  })),
});

const buildSurveyPayload = (form: SurveyForm) => ({
  title: form.title.trim(),
  description: form.description.trim(),
  status: form.isActive ? "PUBLISHED" : form.status,
  isActive: form.isActive,
  startsAt: form.startsAt || null,
  endsAt: form.endsAt || null,
  frequency: form.frequency,
  scheduleEvery: form.frequency === "CUSTOM_INTERVAL" ? form.scheduleEvery : null,
  scheduleUnit: form.frequency === "CUSTOM_INTERVAL" ? form.scheduleUnit : null,
  audienceType: form.audienceType,
  instrumentCode: form.instrumentCode,
  eligibilityRule:
    form.audienceType === "RULE_BASED"
      ? {
          priorRiskLevels: form.eligibilityRule.priorRiskLevels,
          wellnessSignalCodes: form.eligibilityRule.wellnessSignalCodes,
          studyYears: form.eligibilityRule.studyYears,
          sections: form.eligibilityRule.sections,
        }
      : null,
  questions: form.questions.map((question, index) => ({
    id: question.id,
    type: question.type,
    prompt: question.prompt.trim(),
    description: question.description?.trim() || null,
    isRequired: question.isRequired,
    retainAnswer: question.retainAnswer ?? false,
    pointsWhenAnswered: question.pointsWhenAnswered ?? null,
    order: index + 1,
    options:
      question.type === "SINGLE_CHOICE" || question.type === "MULTIPLE_CHOICE"
        ? question.options.map((option) => ({
            label: option.label.trim(),
            score: option.score ?? null,
            value: option.value.trim(),
          }))
        : undefined,
    minValue:
      question.type === "SCALE" || question.type === "NUMBER"
        ? question.minValue
        : null,
    maxValue:
      question.type === "SCALE" || question.type === "NUMBER"
        ? question.maxValue
        : null,
  })),
});

type SurveyTab = "surveys" | "links" | "results" | "groups";

const SURVEY_TABS: Array<{ value: SurveyTab; label: string; hint: string }> = [
  { value: "surveys", label: "แบบสอบถาม", hint: "กดเปิดรอบเพื่อส่งแบบสอบถามให้นักศึกษา" },
  { value: "links", label: "แผนผังการโยง", hint: "กดเงื่อนไขบนเส้นเพื่อแก้ หรือกดเครื่องหมายบวกเพื่อโยงไปแบบอื่น" },
  { value: "results", label: "ผลคำตอบ", hint: "เลือกแบบสอบถามเพื่อดูคำตอบและดาวน์โหลด" },
  { value: "groups", label: "ส่งตามกลุ่มเสี่ยง", hint: "ให้ระบบส่ง GHQ-28 ซ้ำเองเมื่อครบรอบของแต่ละกลุ่ม" },
];

export function SurveyManagementView() {
  const templateTitleId = useId();
  const [surveys, setSurveys] = useState<Survey[]>([]);
  const [form, setForm] = useState<SurveyForm>(() => createBlankSurveyForm());
  const [showTemplatePicker, setShowTemplatePicker] = useState(false);
  const [responseCount, setResponseCount] = useState(0);
  const [initialSurveysReady, setInitialSurveysReady] = useState(false);
  const [loadingData, setLoadingData] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [serverError, setServerError] = useState("");
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [focusWavesSection, setFocusWavesSection] = useState(false);
  const [validationAttempt, setValidationAttempt] = useState(0);
  const [summaryChoice, setSummaryChoice] = useState<string | null>(null);
  const [summaryAttempt, setSummaryAttempt] = useState(0);
  const [summaryResult, setSummaryResult] = useState<{
    surveyId: string;
    attempt: number;
    rows?: SurveyResponseRow[];
    error?: string;
  } | null>(null);
  const surveySelectionRef = useRef<AbortController | null>(null);
  const [waveTarget, setWaveTarget] = useState<Survey | null>(null);
  const [closeRequest, setCloseRequest] = useState<{
    scope: "survey" | "round";
    label: string;
    run: () => Promise<void>;
    onCancel?: () => void;
  } | null>(null);
  const [openRequest, setOpenRequest] = useState<{ description: string; run: () => Promise<void> } | null>(null);
  const [togglingSurveyId, setTogglingSurveyId] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastState>({
    open: false,
    title: "",
    description: "",
    tone: "success",
  });
  const [toastKey, setToastKey] = useState(0);
  const [backupSurveyId, setBackupSurveyId] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const exportInFlight = useRef(false);
  const [backupError, setBackupError] = useState("");
  const [viewMode, setViewMode] = useState<"active" | "archived">("active");
  const [tab, setTab] = useState<SurveyTab>("surveys");
  const [linkMap, setLinkMap] = useState<SurveyLinkMap | null>(null);
  const [linkMapError, setLinkMapError] = useState("");
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [activeQuestionClientId, setActiveQuestionClientId] = useState<string | null>(
    () => form.questions[0]?.clientId || null
  );
  const [waves, setWaves] = useState<SurveyWaveSummary[]>([]);
  const [eligibilityPreviewCount, setEligibilityPreviewCount] = useState<number | null>(null);
  const [eligibilityPreviewLoading, setEligibilityPreviewLoading] = useState(false);
  const [waveActionLoading, setWaveActionLoading] = useState(false);
  const [assignmentRoster, setAssignmentRoster] = useState<SurveyAssignmentRosterState | null>(null);
  const [assignmentRosterLoading, setAssignmentRosterLoading] = useState(false);
  const [assignmentRosterError, setAssignmentRosterError] = useState("");
  // ยกเลิกคำขอเมื่อสลับหน้ารายชื่อ ตัวกรอง หรือรอบแบบสอบถาม
  const assignmentRosterRequestRef = useRef<AbortController | null>(null);
  useEffect(() => {
    if (!editorOpen) assignmentRosterRequestRef.current?.abort();
    return () => assignmentRosterRequestRef.current?.abort();
  }, [editorOpen, form.id]);
  const [versionResult, setVersionResult] = useState<{ surveyId: string; versions: SurveyVersionSummary[] } | null>(null);
  const versions = versionResult && versionResult.surveyId === form.id ? versionResult.versions : [];
  const [duplicatingId, setDuplicatingId] = useState<string | null>(null);
  const [publishOpen, setPublishOpen] = useState(false);
  const [publishingVersion, setPublishingVersion] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState("");
  const [previewData, setPreviewData] = useState<SurveyAdminPreview | null>(null);
  // นับลำดับคำขอ เพื่อทิ้งผลของคำขอเก่าเมื่อปิดพรีวิว/สลับแบบสอบถามเร็ว ๆ
  const versionsRequestRef = useRef(0);
  const previewRequestRef = useRef(0);


  const selectedSurvey = useMemo(
    () => surveys.find((survey) => survey.id === form.id) || null,
    [form.id, surveys]
  );

  const loadWaves = useCallback(async (surveyId: string) => {
    try {
      const response = await api.get<{ waves: SurveyWaveSummary[] }>(`/api/student-development/surveys/${surveyId}/waves`);
      setWaves(response.data.waves || []);
    } catch {
      setWaves([]);
    }
  }, []);

  const isCurrentSurveyGhq28 = isGhq28SurveyTitle(form.title);

  const activeSurveys = useMemo(
    () => surveys.filter((survey) => survey.status !== "ARCHIVED"),
    [surveys]
  );

  const archivedSurveys = useMemo(
    () => surveys.filter((survey) => survey.status === "ARCHIVED"),
    [surveys]
  );

  const linkedSurveyIds = useMemo(() => new Set(linkMap?.links.map(({ toSurveyId }) => toSurveyId)), [linkMap]);

  const displaySurveys = viewMode === "archived" ? archivedSurveys : activeSurveys;
  const summarySurveyId = resolveSurveySummaryId(surveys, summaryChoice);
  const summarySurvey = surveys.find((survey) => survey.id === summarySurveyId);
  const currentSummary = summaryResult?.surveyId === summarySurveyId && summaryResult.attempt === summaryAttempt
    ? summaryResult
    : null;

  useEffect(() => {
    if (editorOpen || tab !== "results" || !summarySurveyId) return;

    const request = new AbortController();
    setSummaryResult(null);
    void api.get<SurveyResponsesResponse>(`/api/student-development/surveys/${summarySurveyId}/responses`, {
      signal: request.signal,
    }).then(({ data }) => {
      if (!request.signal.aborted) {
        setSummaryResult({ surveyId: summarySurveyId, attempt: summaryAttempt, rows: data.responses });
      }
    }).catch((error: unknown) => {
      if (!request.signal.aborted) {
        setSummaryResult({
          surveyId: summarySurveyId,
          attempt: summaryAttempt,
          error: getErrorMessage(error, "โหลดผลแบบสอบถามไม่สำเร็จ"),
        });
      }
    });

    return () => request.abort();
  }, [editorOpen, summaryAttempt, summarySurveyId, tab]);

  const showToast = useCallback((title: string, description = "", tone: RoleToastTone = "success") => {
    setToastKey((k) => k + 1);
    setToast({ open: true, title, description, tone });
  }, []);

  const closeToast = useCallback(() => {
    setToast((current) => ({ ...current, open: false }));
  }, []);

  const loadSurveyDetail = useCallback(async (surveyId: string, signal?: AbortSignal) => {
    const [surveyResponse, wavesResponse] = await Promise.all([
      api.get<SurveyResponse>(`/api/student-development/surveys/${surveyId}`, { signal }),
      api.get<{ waves: SurveyWaveSummary[] }>(`/api/student-development/surveys/${surveyId}/waves`, { signal }),
    ]);

    if (signal?.aborted) return;
    const loadedWaves = wavesResponse.data.waves || surveyResponse.data.survey.waves || [];
    // "เปิดอยู่" ต้องมีรอบจริง แบบที่ติดมากับระบบตั้ง isActive ไว้โดยไม่มีรอบ บันทึกแล้วจะเปิดให้นักศึกษาเองโดยไม่ถาม
    const nextForm = {
      ...surveyToForm(surveyResponse.data.survey),
      isActive: Boolean(getOpenSurveyWave({ status: surveyResponse.data.survey.status, waves: loadedWaves })),
    };
    setForm(nextForm);
    setActiveQuestionClientId(nextForm.questions[0]?.clientId || null);
    setResponseCount(surveyResponse.data.survey.responseCount);
    setWaves(loadedWaves);
    setEligibilityPreviewCount(null);
  }, []);

  const fetchSurveys = useCallback(async (showLoading = true) => {
    if (showLoading) setLoadingData(true);
    setServerError("");

    try {
      const response = await api.get<SurveysResponse>("/api/student-development/surveys");
      setSurveys(response.data.surveys);
      return response.data.surveys;
    } catch (error) {
      setServerError(getErrorMessage(error, "ไม่สามารถโหลดแบบสอบถามได้"));
    } finally {
      setInitialSurveysReady(true);
      if (showLoading) setLoadingData(false);
    }
  }, []);

  useEffect(() => {
    void fetchSurveys();
  }, [fetchSurveys]);

  const loadLinkMap = useCallback(async (signal?: AbortSignal) => {
    setLinkMapError("");
    try {
      const { data } = await api.get<SurveyLinkMap>("/api/student-development/survey-links", { signal });
      if (!signal?.aborted) setLinkMap(data);
    } catch (error) {
      if (!signal?.aborted) setLinkMapError(getErrorMessage(error, "โหลดแผนผังการโยงไม่สำเร็จ"));
    }
  }, []);

  // ชื่อ จำนวนข้อ และสถานะบนแผนผังเปลี่ยนตามรายการแบบสอบถาม
  useEffect(() => {
    if (!initialSurveysReady) return;
    const request = new AbortController();
    void loadLinkMap(request.signal);
    return () => request.abort();
  }, [initialSurveysReady, loadLinkMap, surveys]);

  const scrollEditorIntoView = (clientId: string) => {
    window.setTimeout(() => {
      document.getElementById(`survey-question-${clientId}`)?.scrollIntoView({
        behavior: "smooth",
        block: "start",
        inline: "nearest",
      });
    }, 60);
  };

  const focusQuestion = (clientId: string) => {
    setActiveQuestionClientId(clientId);
    scrollEditorIntoView(clientId);
  };

  const updateQuestion = (clientId: string, nextQuestion: Partial<SurveyQuestionForm>) => {
    setForm((current) => ({
      ...current,
      questions: current.questions.map((question) =>
        question.clientId === clientId ? { ...question, ...nextQuestion } : question
      ),
    }));
  };

  const changeQuestionType = (clientId: string, type: SurveyQuestionType) => {
    updateQuestion(clientId, {
      type,
      pointsWhenAnswered: null,
      options:
        type === "SINGLE_CHOICE" || type === "MULTIPLE_CHOICE"
          ? defaultOptions()
          : [],
      minValue: type === "SCALE" ? 1 : null,
      maxValue: type === "SCALE" ? 5 : null,
    });
  };

  const addQuestion = (type: SurveyQuestionType = "TEXT", afterClientId?: string) => {
    const nextQuestion = createQuestion(type);

    setForm((current) => {
      const nextQuestions = [...current.questions];
      const targetIndex = afterClientId
        ? nextQuestions.findIndex((question) => question.clientId === afterClientId)
        : -1;

      if (targetIndex >= 0) {
        nextQuestions.splice(targetIndex + 1, 0, nextQuestion);
      } else {
        nextQuestions.push(nextQuestion);
      }

      return {
        ...current,
        questions: nextQuestions,
      };
    });
    setActiveQuestionClientId(nextQuestion.clientId);
    scrollEditorIntoView(nextQuestion.clientId);
  };

  const removeQuestion = (clientId: string) => {
    setForm((current) => {
      if (current.questions.length <= 1) {
        return current;
      }

      const removedIndex = current.questions.findIndex((question) => question.clientId === clientId);
      const nextQuestions = current.questions.filter((question) => question.clientId !== clientId);

      if (activeQuestionClientId === clientId) {
        setActiveQuestionClientId(
          nextQuestions[Math.min(Math.max(removedIndex, 0), nextQuestions.length - 1)]?.clientId ||
            null
        );
      }

      return {
        ...current,
        questions: nextQuestions,
      };
    });
  };

  const moveQuestion = (clientId: string, direction: -1 | 1) => {
    setForm((current) => {
      const index = current.questions.findIndex((question) => question.clientId === clientId);
      const nextIndex = index + direction;

      if (index < 0 || nextIndex < 0 || nextIndex >= current.questions.length) {
        return current;
      }

      const nextQuestions = [...current.questions];
      const [question] = nextQuestions.splice(index, 1);
      nextQuestions.splice(nextIndex, 0, question);

      return {
        ...current,
        questions: nextQuestions,
      };
    });
    setActiveQuestionClientId(clientId);
  };

  const updateQuestionOption = (
    questionClientId: string,
    optionIndex: number,
    nextOption: Partial<SurveyQuestionOption>
  ) => {
    setForm((current) => ({
      ...current,
      questions: current.questions.map((question) => {
        if (question.clientId !== questionClientId) {
          return question;
        }

        return {
          ...question,
          options: question.options.map((option, index) =>
            index === optionIndex ? { ...option, ...nextOption } : option
          ),
        };
      }),
    }));
  };

  const addQuestionOption = (questionClientId: string) => {
    setForm((current) => ({
      ...current,
      questions: current.questions.map((question) =>
        question.clientId === questionClientId
          ? {
              ...question,
              options: [
                ...question.options,
                {
                  label: `ตัวเลือก ${question.options.length + 1}`,
                  value: newClientId(),
                },
              ],
            }
          : question
      ),
    }));
  };

  const removeQuestionOption = (questionClientId: string, optionIndex: number) => {
    setForm((current) => ({
      ...current,
      questions: current.questions.map((question) =>
        question.clientId === questionClientId && question.options.length > 2
          ? {
              ...question,
              options: question.options.filter((_, index) => index !== optionIndex),
            }
          : question
      ),
    }));
  };

  const validateForm = (): { message: string; clientId?: string } | null => {
    if (form.title.trim().length < 3) {
      return { message: "กรุณาระบุชื่อแบบสอบถามอย่างน้อย 3 ตัวอักษร" };
    }

    if (form.questions.length === 0) {
      return { message: "แบบสอบถามต้องมีอย่างน้อย 1 คำถาม" };
    }

    for (const [index, question] of form.questions.entries()) {
      if (!question.prompt.trim()) {
        return { message: `กรุณากรอกคำถามข้อที่ ${index + 1}`, clientId: question.clientId };
      }

      if (question.type === "SINGLE_CHOICE" || question.type === "MULTIPLE_CHOICE") {
        const validOptions = question.options.filter(
          (option) => option.label.trim() && option.value.trim()
        );

        if (validOptions.length < 2) {
          return { message: `คำถามข้อที่ ${index + 1} ต้องมีตัวเลือกอย่างน้อย 2 ตัวเลือก`, clientId: question.clientId };
        }

        const uniqueValues = new Set(validOptions.map((option) => option.value.trim()));
        if (uniqueValues.size !== validOptions.length) {
          return { message: `คำถามข้อที่ ${index + 1} มีค่าตัวเลือกซ้ำกัน`, clientId: question.clientId };
        }
      }

      if (
        (question.type === "SCALE" || question.type === "NUMBER") &&
        question.minValue !== null &&
        question.maxValue !== null &&
        question.minValue >= question.maxValue
      ) {
        return { message: `คำถามข้อที่ ${index + 1} ต้องมีค่าสูงสุดมากกว่าค่าต่ำสุด`, clientId: question.clientId };
      }
    }

    return null;
  };

  const handleSave = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    const validationError = validateForm();
    if (validationError) {
      setServerError(validationError.message);
      setValidationAttempt((current) => current + 1);
      if (validationError.clientId) focusQuestion(validationError.clientId);
      return;
    }

    const wasOpen = Boolean(selectedSurvey && getOpenSurveyWave(selectedSurvey));
    if (selectedSurvey && wasOpen && !form.isActive) {
      setCloseRequest({
        scope: "survey",
        label: form.title,
        run: saveSurvey,
        onCancel: () => setForm((current) => ({ ...current, status: selectedSurvey.status, isActive: true })),
      });
      return;
    }

    if (form.isActive && !wasOpen) {
      setOpenRequest({ description: describeSurveyOpening(form), run: saveSurvey });
      return;
    }

    await saveSurvey();
  };

  const saveSurvey = async () => {
    setSaving(true);
    setServerError("");

    try {
      const payload = buildSurveyPayload(form);
      const response = form.id
        ? await api.put<SurveyResponse>(`/api/student-development/surveys/${form.id}`, payload)
        : await api.post<SurveyResponse>("/api/student-development/surveys", payload);

      const nextForm = surveyToForm(response.data.survey);
      setForm(nextForm);
      setActiveQuestionClientId(nextForm.questions[0]?.clientId || null);
      await Promise.all([
        fetchSurveys(false),
        ...(selectedSurvey && getOpenSurveyWave(selectedSurvey) && !nextForm.isActive ? [loadWaves(response.data.survey.id)] : []),
      ]);
      showToast(
        "บันทึกแบบสอบถามแล้ว",
        form.isActive
          ? "นักศึกษาทำแบบสอบถามนี้ได้แล้ว"
          : "ยังเป็นฉบับร่าง เผยแพร่ได้เมื่อพร้อม"
      );
    } catch (error) {
      setServerError(getErrorMessage(error, "ไม่สามารถบันทึกแบบสอบถามได้"));
    } finally {
      setSaving(false);
    }
  };

  const handleSelectSurvey = async (surveyId: string, options?: { focusWaves?: boolean }) => {
    surveySelectionRef.current?.abort();
    const request = new AbortController();
    surveySelectionRef.current = request;
    setFocusWavesSection(Boolean(options?.focusWaves));
    setEditorOpen(true);
    setLoadingData(true);
    setServerError("");

    try {
      await loadSurveyDetail(surveyId, request.signal);
    } catch (error) {
      if (request.signal.aborted) return;
      setServerError(getErrorMessage(error, "ไม่สามารถโหลดรายละเอียดแบบสอบถามได้"));
    } finally {
      if (surveySelectionRef.current === request) {
        surveySelectionRef.current = null;
        setLoadingData(false);
      }
    }
  };


  const openEditorWithForm = (nextForm: SurveyForm) => {
    surveySelectionRef.current?.abort();
    surveySelectionRef.current = null;
    setFocusWavesSection(false);
    setForm(nextForm);
    setActiveQuestionClientId(nextForm.questions[0]?.clientId || null);
    setResponseCount(0);
    setWaves([]);
    assignmentRosterRequestRef.current?.abort();
    setAssignmentRoster(null);
    setAssignmentRosterLoading(false);
    setAssignmentRosterError("");
    setEligibilityPreviewCount(null);
    setServerError("");
    setLoadingData(false);
    setShowTemplatePicker(false);
    setEditorOpen(true);
  };

  const handleCreateNew = () => {
    setServerError("");
    setShowTemplatePicker(true);
  };

  const handlePreviewEligibility = async () => {
    if (!form.id) {
      setServerError("บันทึกแบบสอบถามก่อน จึงจะดูจำนวนกลุ่มเป้าหมายได้");
      return;
    }

    setEligibilityPreviewLoading(true);
    setServerError("");
    try {
      const response = await api.post<{ matchedCount: number }>(
        `/api/student-development/surveys/${form.id}/eligibility-preview`,
        {
          audienceType: form.audienceType,
          rule: form.audienceType === "RULE_BASED" ? form.eligibilityRule : null,
        }
      );
      setEligibilityPreviewCount(response.data.matchedCount);
    } catch (error) {
      setServerError(getErrorMessage(error, "ไม่สามารถดูจำนวนกลุ่มเป้าหมายได้"));
    } finally {
      setEligibilityPreviewLoading(false);
    }
  };

  /** สร้างรอบของแบบที่เปิดฟอร์มไว้ และอัปเดตสถานะในหน้าแก้ไขเมื่อเป็นแบบเดียวกัน */
  const handleCreateWave = async (surveyId: string, input: SurveyWaveSubmission) => {
    const { data } = await api.post<{ wave: SurveyWaveSummary } & WaveNotifyResult>(`/api/student-development/surveys/${encodeURIComponent(surveyId)}/waves`, input);
    const { wave } = data;
    if (wave.status === "OPEN") {
      setForm((current) => current.id === surveyId ? {
        ...current, status: "PUBLISHED", isActive: true,
        startsAt: formatDateTimeInput(wave.opensAt), endsAt: formatDateTimeInput(wave.closesAt),
      } : current);
    }
    setWaveTarget(null);
    if (wave.status === "OPEN") showToast(waveOpenedTitle(data), describeWaveNotification(data));
    else showToast("สร้างรอบแบบสอบถามแล้ว", "ระบบจะแจ้งนักศึกษาเมื่อถึงเวลาเปิด");
    await Promise.all([fetchSurveys(), ...(editorOpen && form.id === surveyId ? [loadWaves(surveyId)] : [])]);
  };

  const handleOpenWave = async (waveId: string) => {
    if (!form.id) {
      return;
    }
    setWaveActionLoading(true);
    try {
      const { data } = await api.post<WaveNotifyResult>(`/api/student-development/surveys/${form.id}/waves/${waveId}/open`);
      await Promise.all([loadWaves(form.id), fetchSurveys()]);
      showToast(waveOpenedTitle(data), describeWaveNotification(data));
    } catch (error) {
      setServerError(getErrorMessage(error, "เปิดรอบแบบสอบถามไม่สำเร็จ"));
    } finally {
      setWaveActionLoading(false);
    }
  };

  const handleCloseWave = async (waveId: string) => {
    if (!form.id) {
      return;
    }
    setWaveActionLoading(true);
    setServerError("");
    try {
      await api.post(`/api/student-development/surveys/${form.id}/waves/${waveId}/close`);
      if (assignmentRoster?.waveId === waveId) void handleLoadAssignments(waveId, assignmentRoster.status, assignmentRoster.page);
      const [, updatedSurveys] = await Promise.all([loadWaves(form.id), fetchSurveys(false)]);
      const updated = updatedSurveys?.find((survey) => survey.id === form.id);
      if (updated) setForm((current) => current.id === updated.id ? { ...current, isActive: updated.isActive } : current);
      showToast("ปิดรับคำตอบรอบนี้แล้ว");
    } catch (error) {
      setServerError(getErrorMessage(error, "ปิดรอบแบบสอบถามไม่สำเร็จ"));
    } finally {
      setWaveActionLoading(false);
    }
  };

  /** ยกเลิกรอบที่ SCHEDULED/OPEN ผ่าน API แล้วรีโหลดรายการรอบและรายการแบบสอบถาม */
  const handleCancelWave = async (waveId: string) => {
    if (!form.id) {
      return;
    }
    setWaveActionLoading(true);
    setServerError("");
    try {
      await api.post(`/api/student-development/surveys/${form.id}/waves/${waveId}/cancel`);
      if (assignmentRoster?.waveId === waveId) void handleLoadAssignments(waveId, assignmentRoster.status, assignmentRoster.page);
      await Promise.all([loadWaves(form.id), fetchSurveys()]);
      showToast("ยกเลิกรอบแล้ว", "นักศึกษาจะไม่เห็นแบบสอบถามของรอบนี้อีก");
    } catch (error) {
      setServerError(getErrorMessage(error, "ไม่สามารถยกเลิกรอบได้"));
    } finally {
      setWaveActionLoading(false);
    }
  };

  /** โหลดรายชื่อมอบหมายของรอบตามตัวกรองสถานะ; ทิ้งผลเมื่อมีคำขอใหม่กว่าแซงหน้า */
  const handleLoadAssignments = async (waveId: string, status: SurveyAssignmentStatusFilter, page = 1) => {
    if (!form.id) {
      return;
    }
    assignmentRosterRequestRef.current?.abort();
    const request = new AbortController();
    assignmentRosterRequestRef.current = request;
    setAssignmentRosterLoading(true);
    setAssignmentRosterError("");
    try {
      const response = await api.get<SurveyAssignmentRosterResponse>(
        `/api/student-development/surveys/${form.id}/waves/${waveId}/assignments`,
        { params: { status, page }, signal: request.signal }
      );
      if (request.signal.aborted) {
        return;
      }
      setAssignmentRoster({
        waveId,
        status,
        rows: response.data.assignments || [],
        summary: response.data.summary,
        page: response.data.page,
        pageSize: response.data.pageSize,
      });
    } catch (error) {
      if (request.signal.aborted) {
        return;
      }
      setAssignmentRoster(null);
      setAssignmentRosterError(getErrorMessage(error, "ไม่สามารถโหลดรายชื่อมอบหมายได้"));
    } finally {
      if (!request.signal.aborted) {
        setAssignmentRosterLoading(false);
      }
    }
  };

  /** โหลดรายการเวอร์ชัน ทิ้งผลของคำขอเก่าหากสลับแบบสอบถามระหว่างโหลด */
  const loadVersions = useCallback(async (surveyId: string) => {
    const requestId = versionsRequestRef.current + 1;
    versionsRequestRef.current = requestId;
    try {
      const response = await api.get<{ versions: SurveyVersionSummary[] }>(
        `/api/student-development/surveys/${surveyId}/versions`
      );
      if (versionsRequestRef.current === requestId) {
        setVersionResult({ surveyId, versions: response.data.versions });
        return true;
      }
    } catch {
      if (versionsRequestRef.current === requestId) {
        setVersionResult(null);
        return false;
      }
    }
  }, []);

  /** ปิด modal พรีวิวและยกเลิกคำขอที่ค้างอยู่ ไม่ให้ผลเก่าเด้งกลับมาเปิดใหม่ */
  const handleClosePreview = useCallback(() => {
    previewRequestRef.current += 1;
    setPreviewOpen(false);
    setPreviewLoading(false);
    setPreviewData(null);
    setPreviewError("");
  }, []);

  // เปิด/ปิดหน้าแก้ไขหรือสลับแบบสอบถาม: โหลดเวอร์ชันใหม่ และปิด modal พรีวิว/เผยแพร่ของแบบเดิม
  useEffect(() => {
    handleClosePreview();
    setPublishOpen(false);
    if (editorOpen && form.id) {
      void loadVersions(form.id);
    } else {
      versionsRequestRef.current += 1;
      setVersionResult(null);
    }
  }, [editorOpen, form.id, handleClosePreview, loadVersions]);

  const handleOpenScoringRules = async () => {
    if (!form.id) return;
    const loaded = versionResult?.surveyId === form.id ? true : await loadVersions(form.id);
    if (loaded) setPublishOpen(true);
    if (loaded === false) setServerError("โหลดเกณฑ์คะแนนไม่สำเร็จ กรุณาลองอีกครั้ง");
  };

  /** ทำสำเนาแบบสอบถามเป็นฉบับร่างใหม่ (ไม่เปิดใช้งาน) แล้วเปิดหน้าแก้ไขของฉบับใหม่ พร้อมรีเฟรชรายการ */
  const handleDuplicateSurvey = async (survey: Survey) => {
    setDuplicatingId(survey.id);
    setServerError("");

    try {
      const response = await api.post<SurveyResponse>(`/api/student-development/surveys/${survey.id}/duplicate`);
      openEditorWithForm(surveyToForm(response.data.survey));
      await fetchSurveys();
      showToast("ทำสำเนาแล้ว", "เป็นฉบับร่าง นักศึกษายังไม่เห็น");
    } catch (error) {
      setServerError(getErrorMessage(error, "ไม่สามารถทำสำเนาแบบสอบถามได้"));
    } finally {
      setDuplicatingId(null);
    }
  };

  /** เปิด modal พรีวิวมุมมองนักศึกษาของแบบสอบถามที่บันทึกแล้ว (อ่านอย่างเดียว) */
  const handlePreviewSurvey = async () => {
    if (!form.id) {
      return;
    }

    const requestId = previewRequestRef.current + 1;
    previewRequestRef.current = requestId;
    setPreviewOpen(true);
    setPreviewLoading(true);
    setPreviewError("");
    setPreviewData(null);

    try {
      const response = await api.get<{ preview: SurveyAdminPreview }>(`/api/student-development/surveys/${form.id}/preview`);
      if (previewRequestRef.current === requestId) {
        setPreviewData(response.data.preview);
      }
    } catch (error) {
      if (previewRequestRef.current === requestId) {
        setPreviewError(getErrorMessage(error, "ไม่สามารถโหลดพรีวิวได้"));
      }
    } finally {
      if (previewRequestRef.current === requestId) {
        setPreviewLoading(false);
      }
    }
  };

  /** เผยแพร่เวอร์ชันพร้อมเกณฑ์ที่กรอก คืนข้อความผิดพลาดหรือ null เมื่อสำเร็จ */
  const handlePublishVersion = async (scoringRules: SurveyScoringRules | undefined): Promise<string | null> => {
    if (!form.id) {
      return "ต้องบันทึกแบบสอบถามก่อนจึงจะเผยแพร่เวอร์ชันได้";
    }

    setPublishingVersion(true);
    try {
      const response = await api.post<{ version: SurveyVersionSummary }>(
        `/api/student-development/surveys/${form.id}/publish-version`,
        scoringRules ? { scoringRules } : {}
      );
      setPublishOpen(false);
      await Promise.all([loadVersions(form.id), fetchSurveys()]);
      showToast("เผยแพร่ชุดคำถามแล้ว", `ชุดที่ ${response.data.version.version}`);
      return null;
    } catch (error) {
      const status = (error as { response?: { status?: number } }).response?.status;
      if (status === 409) {
        return "มีการเผยแพร่เวอร์ชันพร้อมกัน กรุณาลองอีกครั้ง";
      }
      return getErrorMessage(error, "ไม่สามารถเผยแพร่เวอร์ชันได้");
    } finally {
      setPublishingVersion(false);
    }
  };

  const handleRequestDeleteSurvey = async (survey: Survey) => {
    setBackupSurveyId(null);
    setBackupError("");
    setLoadingData(true);
    setServerError("");

    try {
      await loadSurveyDetail(survey.id);
    } catch (error) {
      setServerError(getErrorMessage(error, "ไม่สามารถโหลดรายละเอียดแบบสอบถามได้"));
      setLoadingData(false);
      return;
    } finally {
      setLoadingData(false);
    }

    setDeleteDialogOpen(true);
  };

  const handleToggleSurveyActive = (survey: Survey, nextIsActive: boolean) => {
    setServerError("");
    if (nextIsActive) {
      setWaveTarget(survey);
      return;
    }
    setCloseRequest({ scope: "survey", label: survey.title, run: () => closeSurvey(survey.id) });
  };

  const closeSurvey = async (surveyId: string) => {
    setTogglingSurveyId(surveyId);
    try {
      const surveyResponse = await api.get<SurveyResponse>(`/api/student-development/surveys/${surveyId}`);
      const surveyForm = surveyToForm(surveyResponse.data.survey);
      const payload = buildSurveyPayload({ ...surveyForm, isActive: false });

      await api.put<SurveyResponse>(`/api/student-development/surveys/${surveyId}`, payload);
      await fetchSurveys(false);
      showToast("ปิดรับคำตอบแล้ว");
    } catch (error) {
      setServerError(getErrorMessage(error, "ไม่สามารถเปลี่ยนสถานะแบบสอบถามได้"));
    } finally {
      setTogglingSurveyId(null);
    }
  };

  const handleDelete = async () => {
    if (!form.id || exporting || (responseCount > 0 && backupSurveyId !== form.id)) {
      return;
    }

    setDeleting(true);
    setServerError("");

    try {
      const hasResponses = responseCount > 0;
      await api.delete(`/api/student-development/surveys/${form.id}${hasResponses ? "?force=true" : ""}`);
      setDeleteDialogOpen(false);
      setEditorOpen(false);
      setBackupSurveyId(null);
      showToast(
        "ลบแบบสอบถามแล้ว",
        hasResponses ? `ลบคำตอบ ${responseCount.toLocaleString("th-TH")} รายการไปด้วย` : ""
      );
      const nextForm = createBlankSurveyForm();
      setForm(nextForm);
      setActiveQuestionClientId(nextForm.questions[0]?.clientId || null);
      setResponseCount(0);
      await fetchSurveys();
    } catch (error) {
      setServerError(getErrorMessage(error, "ไม่สามารถลบแบบสอบถามได้"));
      setDeleteDialogOpen(false);
    } finally {
      setDeleting(false);
    }
  };

  const handleRestoreSurvey = async (survey: Survey) => {
    setRestoringId(survey.id);
    setServerError("");

    try {
      const { data } = await api.get<SurveyResponse>(`/api/student-development/surveys/${survey.id}`);
      const savedForm = surveyToForm(data.survey);
      const payload = buildSurveyPayload({ ...savedForm, status: "DRAFT", isActive: false });
      await api.put<SurveyResponse>(`/api/student-development/surveys/${survey.id}`, payload);
      await fetchSurveys();
      setViewMode("active");
      showToast("นำแบบสอบถามกลับมาแล้ว", "เป็นฉบับร่าง แก้ไขแล้วเผยแพร่ใหม่ได้");
    } catch (error) {
      setServerError(getErrorMessage(error, "ไม่สามารถดึงกลับแบบสอบถามได้"));
    } finally {
      setRestoringId(null);
    }
  };

  const handleArchiveSurvey = async () => {
    if (!form.id) {
      return;
    }

    setDeleting(true);
    setServerError("");

    try {
      const { data } = await api.get<SurveyResponse>(`/api/student-development/surveys/${form.id}`);
      const savedForm = surveyToForm(data.survey);
      const payload = buildSurveyPayload({ ...savedForm, status: "ARCHIVED", isActive: false });
      await api.put<SurveyResponse>(`/api/student-development/surveys/${form.id}`, payload);
      setDeleteDialogOpen(false);
      setForm((current) => ({ ...current, status: "ARCHIVED", isActive: false }));
      await fetchSurveys();
      showToast("เก็บแบบสอบถามถาวรแล้ว", "คำตอบเดิมยังอยู่ในระบบ");
    } catch (error) {
      setServerError(getErrorMessage(error, "ไม่สามารถเก็บถาวรแบบสอบถามได้"));
      setDeleteDialogOpen(false);
    } finally {
      setDeleting(false);
    }
  };

  /** ส่งออกข้อมูลที่ยืนยันจากตาราง หรือสำรองทั้งแบบสอบถามก่อนลบ */
  const exportResponsesCsv = async (surveyId: string, options: { selectedIds: ReadonlySet<string> } | { forBackup: true }) => {
    if (exportInFlight.current) return;
    exportInFlight.current = true;
    setExporting(true);
    const forBackup = "forBackup" in options;
    if (forBackup) setBackupError("");
    try {
      const { data } = await api.get<SurveyExportResponse>(
        `/api/student-development/surveys/${encodeURIComponent(surveyId)}/responses/export`,
      );
      const selection = "selectedIds" in options
        ? filterResponseDownload(data.responses, data.answers, options.selectedIds, (row) => row.id)
        : data;
      if (!selection) {
        showToast("ดาวน์โหลดไฟล์ไม่สำเร็จ", "รายการเปลี่ยนไปแล้ว กรุณาโหลดหน้าใหม่แล้วเลือกอีกครั้ง", "error");
        return;
      }
      downloadSurveyResponsesCsv({ survey: data.survey, responses: selection.responses, answers: selection.answers });
      if (forBackup) {
        setResponseCount(data.responses.length);
        setBackupSurveyId(surveyId);
      }
    } catch (error) {
      const message = getErrorMessage(error, "ลองดาวน์โหลดอีกครั้ง");
      if (forBackup) setBackupError(message);
      else showToast("ดาวน์โหลดไฟล์ไม่สำเร็จ", message, "error");
    } finally {
      exportInFlight.current = false;
      setExporting(false);
    }
  };

  const downloadSurveyResponsesCsv = ({ survey: selectedSurvey, responses, answers }: SurveyExportResponse) => {
    const isCurrentSurveyGhq28 = selectedSurvey.instrumentCode === "GHQ28" || isGhq28SurveyTitle(selectedSurvey.title);
    const earliestSubmittedAt = formatThaiDateTime(responses.at(-1)?.submittedAt ?? null);
    const latestSubmittedAt = formatThaiDateTime(responses[0]?.submittedAt ?? null);

    const dataRows = responses.map((response) => {
      const distressLevel = response.distressLevel;
      const distressLabel =
        response.distressLabel ??
        (distressLevel ? ghq28DistressMeta[distressLevel].label : "");

      return [
        response.submittedAt,
        response.student.studentId || "",
        response.student.name,
        response.student.studyYear || "",
        response.student.section || "",
        response.instrument || "",
        response.totalScore === null ? "" : response.totalScore,
        response.maxScore > 0 ? response.maxScore : "",
        response.scorePercent === null ? "" : response.scorePercent,
        response.resultLabel ?? getUnratedResultLabel(response)
          ?? (isCurrentSurveyGhq28 ? distressLabel : surveyRiskMeta[response.riskLevel].label),
        formatOfficialRecordCode({ id: response.id, entityType: "SurveyResponse" }),
        response.waveLabel,
      ];
    });

    const rows: unknown[][] = [];
    rows.push(["Metadata"]);
    rows.push(["รายการ", "ค่า"]);
    pushKeyValueRows(rows, [
      ["วันที่ส่งออก", localDateInputValue()],
      ["ชื่อแบบสอบถาม", selectedSurvey.title],
      ["จำนวน response", responses.length],
      ["ส่งแบบเร็วที่สุด", earliestSubmittedAt],
      ["ส่งแบบล่าสุด", latestSubmittedAt],
    ]);

    pushCsvSection(
      rows,
      "Responses",
      [
        "submittedAt",
        "studentId",
        "name",
        "studyYear",
        "section",
        "instrument",
        "totalScore",
        "maxScore",
        "scorePercent",
        isCurrentSurveyGhq28 ? "distressLevel" : "riskLevel",
        "responseRef",
        "round",
      ],
      dataRows
    );

    pushRetainedAnswerRows(rows, answers);
    downloadCsv(`${selectedSurvey.title.replace(/[^\wก-๙-]+/g, "_")}_responses.csv`, rows);
  };

  if (!initialSurveysReady) return <InlineLoader variant="table" label="กำลังโหลดแบบสอบถาม" />;

  return (
    <>
      <RoleToast
        key={toastKey}
        open={toast.open}
        title={toast.title}
        description={toast.description}
        tone={toast.tone}
        onClose={closeToast}
      />

      <DeleteSurveyDialog
        open={deleteDialogOpen}
        surveyTitle={form.title}
        responseCount={responseCount}
        hasDownloaded={Boolean(form.id && backupSurveyId === form.id)}
        deleting={deleting}
        exporting={exporting}
        exportError={backupError}
        onDownload={() => { if (form.id) void exportResponsesCsv(form.id, { forBackup: true }); }}
        onArchive={handleArchiveSurvey}
        onDelete={handleDelete}
        onCancel={() => setDeleteDialogOpen(false)}
      />
      <ConfirmDialog
        open={closeRequest !== null}
        title={closeRequest?.scope === "round" ? "ปิดรับคำตอบรอบนี้หรือไม่?" : "ปิดรับคำตอบหรือไม่?"}
        description={closeRequest ? `“${closeRequest.label}” จะหยุดรับคำตอบ คำตอบที่ส่งแล้วจะยังอยู่` : undefined}
        confirmLabel="ปิดรับคำตอบ"
        loading={saving || waveActionLoading || togglingSurveyId !== null}
        onCancel={() => {
          closeRequest?.onCancel?.();
          setCloseRequest(null);
        }}
        onConfirm={async () => {
          if (!closeRequest) return;
          await closeRequest.run();
          setCloseRequest(null);
        }}
      />
      <ConfirmDialog
        open={openRequest !== null}
        tone="primary"
        title="เปิดแบบสอบถามและแจ้งนักศึกษาหรือไม่?"
        description={openRequest?.description}
        confirmLabel="เปิดและแจ้งนักศึกษา"
        loading={saving || waveActionLoading}
        onCancel={() => setOpenRequest(null)}
        onConfirm={async () => {
          await openRequest?.run();
          setOpenRequest(null);
        }}
      />

      <div className="space-y-5">
        <div>
          <h1 className={UI_PAGE_TITLE}>แบบสอบถาม</h1>
          <p className={UI_PAGE_DESCRIPTION}>{SURVEY_TABS.find(({ value }) => value === tab)?.hint}</p>
        </div>
        <UiChipGroup options={SURVEY_TABS} value={tab} onChange={setTab} />

        {serverError && !editorOpen ? (
          <InlineAlert className="rounded-2xl p-4">
            <div className="flex items-start gap-3">
              <p className="min-w-0 flex-1 [overflow-wrap:anywhere]">{serverError}</p>
              <button type="button" onClick={() => setServerError("")} aria-label="ปิดข้อความ"
                className="rounded-lg p-1 text-red-700 transition-colors hover:bg-red-100">
                <X className="size-4" aria-hidden />
              </button>
            </div>
          </InlineAlert>
        ) : null}

        {tab === "surveys" ? (
          <SurveyListView
            activeSurveys={activeSurveys}
            archivedSurveys={archivedSurveys}
            displaySurveys={displaySurveys}
            formatThaiDateTime={formatThaiDateTime}
            handleCreateNew={handleCreateNew}
            handleRequestDeleteSurvey={handleRequestDeleteSurvey}
            handleDuplicateSurvey={handleDuplicateSurvey}
            handleManageWaves={(survey) => handleSelectSurvey(survey.id, { focusWaves: true })}
            handleRequestCreateWave={setWaveTarget}
            handleRestoreSurvey={handleRestoreSurvey}
            handleSelectSurvey={handleSelectSurvey}
            handleToggleSurveyActive={handleToggleSurveyActive}
            handleViewResults={(survey) => { setSummaryChoice(survey.id); setTab("results"); }}
            duplicatingId={duplicatingId}
            loadingData={loadingData}
            restoringId={restoringId}
            setViewMode={setViewMode}
            viewMode={viewMode}
            linkedSurveyIds={linkedSurveyIds}
          />
        ) : null}

        {tab === "links" ? (
          <SurveyLinkMapView map={linkMap} error={linkMapError} onReload={() => void loadLinkMap()}
            onChange={(next) => { setLinkMap(next); void fetchSurveys(false); }} />
        ) : null}

        {tab === "groups" ? <GroupRoundsCard /> : null}

        {tab === "results" ? (
          <section aria-label="ผลคำตอบ" className="space-y-4">
            <label className="block w-full text-sm font-semibold text-slate-700 sm:max-w-md">
              แบบสอบถามที่แสดง
              <select
                value={summarySurvey?.id ?? ""}
                onChange={(event) => setSummaryChoice(event.target.value)}
                className="mt-1 block min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
              >
                <option value="">ภาพรวมทุกแบบสอบถาม</option>
                {surveys.map((survey) => (
                  <option key={survey.id} value={survey.id}>
                    {survey.title}{survey.status === "ARCHIVED" ? " (เก็บถาวร)" : ""}
                  </option>
                ))}
              </select>
            </label>
            {summarySurvey ? (
              !currentSummary ? <InlineLoader variant="table" label="กำลังโหลดผลแบบสอบถาม" /> : currentSummary.error ? (
                <div className="flex flex-wrap items-center gap-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
                  <p role="alert">{currentSummary.error}</p>
                  <button type="button" className="font-semibold underline" onClick={() => setSummaryAttempt((attempt) => attempt + 1)}>
                    ลองอีกครั้ง
                  </button>
                </div>
              ) : currentSummary.rows ? (
                <SurveyResponseSummary
                  key={summarySurvey.id}
                  survey={summarySurvey}
                  responses={currentSummary.rows}
                  isGhq28={summarySurvey.instrumentCode === "GHQ28" || isGhq28SurveyTitle(summarySurvey.title)}
                  formatSurveyPercent={formatSurveyPercent}
                  formatSurveyScore={formatSurveyScore}
                  formatThaiDateTime={formatThaiDateTime}
                  ghq28DistressMeta={ghq28DistressMeta}
                  surveyRiskMeta={surveyRiskMeta}
                  exporting={exporting}
                  exportResponsesCsv={(rows) => void exportResponsesCsv(summarySurvey.id, { selectedIds: new Set(rows.map((row) => row.id)) })}
                />
              ) : null
            ) : loadingData ? <InlineLoader variant="table" label="กำลังโหลดภาพรวมแบบสอบถาม" /> : surveys.length ? (
              <SurveyResultsOverview surveys={surveys} formatDateTime={formatThaiDateTime} />
            ) : <p className="text-sm text-slate-600">ยังไม่มีแบบสอบถามให้ดูผลสรุป</p>}
          </section>
        ) : null}

        <SurveyEditorView
          activeQuestionClientId={activeQuestionClientId}
          addQuestion={addQuestion}
          addQuestionOption={addQuestionOption}
          changeQuestionType={changeQuestionType}
          editorOpen={editorOpen}
          focusQuestion={focusQuestion}
          form={form}
          formatThaiDateTime={formatThaiDateTime}
          handleRequestDeleteSurvey={handleRequestDeleteSurvey}
          handleSave={handleSave}
          isCurrentSurveyGhq28={isCurrentSurveyGhq28}
          loadingData={loadingData}
          moveQuestion={moveQuestion}
          removeQuestion={removeQuestion}
          removeQuestionOption={removeQuestionOption}
          saving={saving}
          selectedSurvey={selectedSurvey}
          serverError={serverError}
          setEditorOpen={setEditorOpen}
          setForm={setForm}
          setServerError={setServerError}
          statusLabels={statusLabels}
          updateQuestion={updateQuestion}
          updateQuestionOption={updateQuestionOption}
          waves={waves}
          eligibilityPreviewCount={eligibilityPreviewCount}
          eligibilityPreviewLoading={eligibilityPreviewLoading}
          waveActionLoading={waveActionLoading}
          onPreviewEligibility={handlePreviewEligibility}
          onRequestCreateWave={selectedSurvey ? () => setWaveTarget(selectedSurvey) : undefined}
          onOpenWave={(waveId) => setOpenRequest({
            description: describeSurveyOpening({ audienceType: form.audienceType, startsAt: "" }),
            run: () => handleOpenWave(waveId),
          })}
          onCloseWave={(wave) => setCloseRequest({ scope: "round", label: wave.label, run: () => handleCloseWave(wave.id) })}
          onCancelWave={handleCancelWave}
          onLoadAssignments={handleLoadAssignments}
          assignmentRoster={assignmentRoster}
          assignmentRosterLoading={assignmentRosterLoading}
          assignmentRosterError={assignmentRosterError}
          incomingLinks={linkMap && form.id ? describeIncomingLinks(linkMap, form.id) : []}
          versions={versions}
          duplicating={duplicatingId !== null}
          onPreviewSurvey={handlePreviewSurvey}
          onDuplicateSurvey={handleDuplicateSurvey}
          onOpenPublishVersion={handleOpenScoringRules}
          openWavesSection={focusWavesSection}
          validationAttempt={validationAttempt}
        />
      </div>

      {waveTarget ? (
        <SurveyWaveModal key={waveTarget.id} survey={waveTarget} onClose={() => setWaveTarget(null)}
          onCreate={(input) => handleCreateWave(waveTarget.id, input)} />
      ) : null}

      <SurveyPreviewModal
        open={previewOpen}
        loading={previewLoading}
        error={previewError}
        preview={previewData}
        onClose={handleClosePreview}
      />

      <SurveyPublishVersionModal
        open={publishOpen}
        isGhq28={form.instrumentCode === "GHQ28" || isCurrentSurveyGhq28}
        publishing={publishingVersion}
        latestVersion={pickLatestVersion(versions)}
        onCancel={() => setPublishOpen(false)}
        onConfirm={handlePublishVersion}
      />

      {showTemplatePicker ? (
        <AppDialogShell labelledBy={templateTitleId} panelClassName="max-w-xl" onEscape={() => setShowTemplatePicker(false)}>
          <AppDialogHeader titleId={templateTitleId} title="สร้างแบบสอบถามใหม่"
            subtitle="เลือกฟอร์มว่างหรือแม่แบบ GHQ-28" onClose={() => setShowTemplatePicker(false)} />
          <div className="grid min-h-0 gap-3 overflow-y-auto overscroll-contain p-5 sm:grid-cols-2 sm:px-6">
            <button
              type="button"
              onClick={() => openEditorWithForm(createBlankSurveyForm())}
              className="flex min-w-0 flex-col items-start rounded-2xl border border-slate-200 bg-white p-4 text-start transition-colors hover:border-blue-300 hover:bg-blue-50/40 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-700"
            >
              <FileText className="size-5 text-blue-700" aria-hidden />
              <span className="mt-3 text-sm font-bold text-slate-900">ฟอร์มว่าง</span>
              <span className="mt-1 text-xs text-slate-600">เริ่มจากคำถามเดียว แล้วเพิ่มคำถามเองได้</span>
            </button>
            <button
              type="button"
              onClick={() => openEditorWithForm(createGhq28SurveyForm())}
              className="flex min-w-0 flex-col items-start rounded-2xl border border-slate-200 bg-white p-4 text-start transition-colors hover:border-blue-300 hover:bg-blue-50/40 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-700"
            >
              <FileText className="size-5 text-emerald-700" aria-hidden />
              <span className="mt-3 text-sm font-bold text-slate-900">แม่แบบ GHQ-28</span>
              <span className="mt-1 text-xs text-slate-600">ชุดคำถามมาตรฐานพร้อมคะแนนคัดกรอง</span>
            </button>
          </div>
        </AppDialogShell>
      ) : null}
    </>
  );
}
