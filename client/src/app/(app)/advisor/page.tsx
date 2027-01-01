"use client";

import { InlineLoader, LoadingStatus, PageLoader } from "@/components/ui/page-loader";
import { useAppointmentDay } from "@/hooks/use-appointment-day";

import { FormEvent, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertCircle,
  BookOpen,
  ClipboardList,
  LayoutDashboard,
  MessagesSquare,
  PenLine,
  Send,
  Users,
  X,
} from "lucide-react";
import { useAuth } from "@/context/auth.context";
import { useConsultationPolling } from "@/hooks/use-consultation-polling";
import { useWaitingConsultations } from "@/hooks/use-waiting-consultations";
import { filterAdvisees } from "@/lib/home-care";
import { CONSULTATION_SIDES } from "@/lib/staff-consultation";
import { useDashboardToast } from "@/context/dashboard-toast.context";
import { StaffSidebar } from "@/components/staff-sidebar";
import { StaffSidebarNavButton } from "@/components/staff-sidebar-nav-item";
import { AccountProfileSettings } from "@/components/account-profile-settings";
import { StaffSidebarSection } from "@/components/staff-sidebar-section";
import { StaffTopBar } from "@/components/staff-top-bar";
import api from "@/lib/axios";
import { getApiErrorMessage } from "@/lib/api-error";
import type { CareLevel } from "@/lib/care-level";
import { getRoleHomePath, hasRole } from "@/lib/roles";
import { UNAUTHENTICATED_PATH } from "@/lib/auth-routes";
import { AcademicSignalsView } from "@/components/advisor/academic-signals-view";
import { AdviseeDetailView } from "@/components/advisor/advisee-detail-view";
import { AdviseesView } from "@/components/advisor/advisees-view";
import { ConsultationRequestsView } from "@/components/advisor/consultation-requests-view";
import {
  ConversationRecordDialog, ConversationReplyDialog, MatterChecklist,
} from "@/components/advisor/conversation-record-dialog";
import { DashboardView } from "@/components/advisor/dashboard-view";
import type { SearchStudents } from "@/components/staff-consultation/new-consultation-dialog";
import { StaffConsultationView } from "@/components/staff-consultation/staff-consultation-view";
import { isCrisisSignal } from "@/components/advisor/types";
import { CrisisContactDialog } from "@/components/crisis-contact-dialog";
import { crisisCountText, openCrisisSignal, type CrisisContactSummary } from "@/lib/crisis-contact";
import { LearningReportDialog } from "@/components/advisor/learning-report-dialog";
import { ReportChoiceDialog, type ReportChoice } from "@/components/advisor/report-choice-dialog";
import { LearningIssuesView } from "@/components/advisor/learning-issues-view";
import type { AdvisorHistoryItem, OtherActiveReferral } from "@/components/advisor/types";
import {
  ObservationReportView,
  type ObservationRecord,
  type ObservationSeverity,
  type ObservationStatus,
  type ObservationStudentOption,
} from "@/components/advisor/observation-report-view";
import { StudentSearchPicker, type StudentSearchOption } from "@/components/advisor/student-search-picker";
import { SentMattersView } from "@/components/advisor/sent-matters-view";
import { ReferralDialog, type ReferralInput } from "@/components/referral-dialog";
import { ReferralHistoryView } from "@/components/advisor/referral-history-view";
import { availableReferralTargets, pickReferralForStudent, referralTargetsForStudent } from "@/components/advisor/referral-active";
import {
  isUpcomingAppointment,
  sortScheduledByAppointment,
} from "@/components/advisor/consultation-negotiate";
import { ConfirmSubmitLabel } from "@/components/ui/confirm-submit-label";
import { InlineAlert } from "@/components/ui/inline-alert";
import { StaffModalOverlay } from "@/components/ui/staff-modal-overlay";
import {
  ADVISOR_CANCEL_REASONS,
  ADVISOR_CANCEL_REASON_OTHER,
} from "@/lib/consultation-close";
import {
  buildClientAdvisorBusySlots,
} from "@/lib/consultation-schedule-conflict";
import {
  consultationStatusToastMessage,
} from "@/lib/expandable-toast";
import { formatStudentIdDisplay } from "@/lib/student-id";
import {
  bangkokDatetimeInputValue,
  isScheduleAtOnOrAfterNow,
  localDateInputValue,
  scheduleDatetimeInputMin,
} from "@/lib/schedule-datetime";
import { recordedAppointment, type AfterTalk, type TalkProgress } from "@/lib/advisor-follow-up";
import { conversationMatters, type ConversationOrigin } from "@/lib/conversation-matters";
import { incomingSource } from "@/lib/incoming-alerts";
import { countLearningActions, type LearningIssue } from "@/lib/learning-issues";
import { REFERRAL_TARGET_LABEL } from "@/lib/referral-labels";
import { scheduleLocationPlaceholder } from "@/lib/student-dashboard";
import {
  UI_BUTTON_GHOST,
  UI_BUTTON_PRIMARY,
  UI_CHIP_ACTIVE,
  UI_CHIP_INACTIVE,
  UI_CHOICE_CHIP,
  UI_CHOICE_CHIP_DANGER,
  UI_CHOICE_CHIP_PRIMARY,
  UI_CHOICE_CHIP_SELECTED,
  UI_CHOICE_CHIP_SUCCESS,
  UI_CHOICE_CHIP_UNSELECTED,
  UI_DIALOG_CLOSE,
  UI_STATUS_ACTIVE,
  UI_STATUS_CANCEL,
  UI_STATUS_DANGER,
  UI_STATUS_DONE,
  UI_STATUS_NEUTRAL,
  UI_STATUS_PENDING,
  UI_STATUS_SCHEDULED,
} from "@/lib/ui-classes";
import { isConsultationNotice, newsByStudent, referralNews, stalledReferralIds } from "@/lib/referral-updates";
import { compareRiskPriority, formatLastAssessed, RISK_LABELS } from "@/lib/risk-labels";

type StudentRiskLevel = "high" | "medium" | "normal" | "none";
type ActiveView =
  | "dashboard"
  | "advisees"
  | "consultations"
  | "referrals"
  | "academic"
  | "observations"
  | "learning"
  | "development"
  | "profile";
type ReferralTarget = "STUDENT_DEVELOPMENT" | "COUNSELING_CENTER";
type ReferralStatus = "PENDING" | "ACCEPTED" | "CLOSED";
type ConsultationRequestStatus =
  | "PENDING"
  | "ACCEPTED"
  | "SCHEDULED"
  | "AWAITING_OUTCOME"
  | "CANCEL_REQUESTED"
  | "CLOSED"
  | "CANCELLED";
type AssessmentInstrument = string | null;

const observationQuickCategories = [
  { id: "mood", label: "ซึมเศร้า/ร้องไห้บ่อย" },
  { id: "social", label: "มีปัญหาความสัมพันธ์" },
] as const;

/** ค่าคงที่ ให้รายการงานวันนี้ไม่คำนวณใหม่ทุกครั้งที่หน้าเรนเดอร์ */
const NO_LEARNING_ISSUES: LearningIssue[] = [];

const observationStatusBadgeMap: Record<ObservationStatus, string> = {
  PENDING: UI_STATUS_PENDING,
  ACKNOWLEDGED: UI_STATUS_ACTIVE,
  COMPLETED: UI_STATUS_DONE,
};

const observationStatusLabelMap: Record<ObservationStatus, string> = {
  PENDING: "รอรับเรื่อง",
  ACKNOWLEDGED: "รับเรื่องแล้ว",
  COMPLETED: "จบแล้ว",
};

/** หน้าที่เปิดประวัตินักศึกษาได้ ปุ่มกลับต้องพาไปที่เดิม */
const ADVISEE_BACK_LABEL = {
  advisees: "กลับรายชื่อ",
  dashboard: "กลับงานวันนี้",
  academic: "กลับเรื่องที่แจ้งเข้ามา",
  consultations: "กลับคำขอปรึกษา",
  learning: "กลับปัญหาการเรียน/ฝึก",
} as const;

const isAdvisorView = (value: string | null): value is ActiveView =>
  value === "dashboard" ||
  value === "advisees" ||
  value === "consultations" ||
  value === "referrals" ||
  value === "academic" ||
  value === "observations" ||
  value === "learning" ||
  value === "development" ||
  value === "profile";

type WellnessSignalItem = {
  code: string;
  labelTh: string;
  shortLabelTh: string;
  occurrenceCount: number;
  firstDetectedAt: string;
  lastDetectedAt: string;
  resolvedAt?: string | null;
};

type AdvisorStudent = {
  id: string;
  studentId: string | null;
  name: string;
  year: string;
  riskLevel: StudentRiskLevel;
  lastAssessment: string | null;
  careRecordCount: number;
  behaviorRecordCount: number;
  image: string;
  latestScore: number | null;
  latestInstrument: AssessmentInstrument;
  wellnessSignals?: WellnessSignalItem[];
  hasCrisisWellnessSignal?: boolean;
  crisisContact?: CrisisContactSummary | null;
  otherActiveReferrals?: OtherActiveReferral[];
  nextFollowUpDueAt?: string | null;
  lastTalkedAt?: string | null;
  lastProgress?: TalkProgress | null;
};

type AdvisorReferralItem = {
  id: string;
  studentId: string;
  studentName: string;
  studentCode: string | null;
  year: string;
  target: ReferralTarget;
  reason: string;
  isUrgent: boolean;
  status: ReferralStatus;
  createdAt: string;
  updatedAt: string;
  currentOwnerName: string | null;
  currentOwnerAssignedAt: string | null;
  careLevel?: CareLevel | null;
  followUpDueAt?: string | null;
  careSessionCount: number;
  latestCareSessionAt: string | null;
  roadmap?: Array<{
    key: string;
    label: string;
    at: string;
    actorName?: string;
    detail?: string;
    kind?: "sent" | "accepted" | "care" | "closed";
  }>;
};

type ConsultationScheduleOfferItem = {
  id: string;
  proposedAt: string;
  location: string;
  note: string | null;
  status: "PENDING" | "ACCEPTED" | "SUPERSEDED" | "CANCELLED";
  createdAt: string;
  proposedById: string;
  proposedByName: string;
  proposedByRole: "ADVISOR" | "STUDENT";
  waitingOn: "ADVISOR" | "STUDENT" | null;
};

type ConsultationTab = "awaiting" | "pending" | "scheduled" | "closed";

type AdvisorConsultationRequestItem = {
  id: string;
  studentId: string;
  studentName: string;
  studentCode: string | null;
  year: string;
  topic: string;
  preferredChannel: string;
  preferredChannelLabel: string;
  note: string | null;
  status: ConsultationRequestStatus;
  advisorNote: string | null;
  scheduledAt: string | null;
  scheduleLocation: string | null;
  acceptedAt: string | null;
  closedAt: string | null;
  createdAt: string;
  updatedAt: string;
  alertId: string | null;
  latestPendingOffer?: ConsultationScheduleOfferItem | null;
  scheduleOffers?: ConsultationScheduleOfferItem[];
};

type AdvisorAlertItem = {
  id: string;
  type: string;
  priority: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
  title: string;
  message: string;
  status: "OPEN" | "ACKNOWLEDGED" | "CLOSED";
  sourceType: string | null;
  sourceId: string | null;
  studentId: string | null;
  createdAt: string;
  closedAt: string | null;
  resolutionNote: string | null;
  reporterName: string | null;
};

type AdvisorStudentsResponse = {
  students: AdvisorStudent[];
  total: number;
};

type StudentHistoryResponse = {
  student: AdvisorStudent;
  history: AdvisorHistoryItem[];
};

type AdvisorReferralsResponse = {
  referrals: AdvisorReferralItem[];
};

type AdvisorConsultationRequestsResponse = {
  requests: AdvisorConsultationRequestItem[];
};

type AdvisorAlertsResponse = {
  alerts: AdvisorAlertItem[];
};

const riskMeta: Record<
  StudentRiskLevel,
  {
    label: string;
    badgeClassName: string;
    dotClassName: string;
  }
> = {
  high: {
    label: RISK_LABELS.high,
    badgeClassName: UI_STATUS_DANGER,
    dotClassName: "bg-red-500",
  },
  medium: {
    label: RISK_LABELS.medium,
    badgeClassName: UI_STATUS_PENDING,
    dotClassName: "bg-amber-500",
  },
  normal: {
    label: RISK_LABELS.normal,
    badgeClassName: UI_STATUS_DONE,
    dotClassName: "bg-emerald-500",
  },
  none: {
    label: RISK_LABELS.none,
    badgeClassName: UI_STATUS_NEUTRAL,
    dotClassName: "bg-slate-400",
  },
};

const referralStatusMap: Record<
  ReferralStatus,
  {
    label: string;
    className: string;
  }
> = {
  PENDING: {
    label: "รอรับเรื่อง",
    className: UI_STATUS_PENDING,
  },
  ACCEPTED: {
    label: "กำลังดูแล",
    className: UI_STATUS_ACTIVE,
  },
  CLOSED: {
    label: "จบแล้ว",
    className: UI_STATUS_DONE,
  },
};

const consultationStatusMap: Record<
  ConsultationRequestStatus,
  {
    label: string;
    className: string;
  }
> = {
  PENDING: {
    label: "รอนัดเวลา",
    className: UI_STATUS_PENDING,
  },
  ACCEPTED: {
    label: "รับเรื่องแล้ว",
    className: UI_STATUS_ACTIVE,
  },
  SCHEDULED: {
    label: "นัดหมายแล้ว",
    className: UI_STATUS_SCHEDULED,
  },
  AWAITING_OUTCOME: { label: "รอบันทึกผล", className: UI_STATUS_PENDING },
  CANCEL_REQUESTED: {
    label: "นศขอยกเลิก",
    className: UI_STATUS_DANGER,
  },
  CLOSED: {
    label: "จบแล้ว",
    className: UI_STATUS_DONE,
  },
  CANCELLED: {
    label: "ยกเลิก",
    className: UI_STATUS_CANCEL,
  },
};

const referralTargetMap: Record<ReferralTarget, string> = {
  STUDENT_DEVELOPMENT: REFERRAL_TARGET_LABEL.STUDENT_DEVELOPMENT,
  COUNSELING_CENTER: REFERRAL_TARGET_LABEL.COUNSELING_CENTER,
};

const REFERRAL_TARGETS: readonly ReferralTarget[] = ["COUNSELING_CENTER", "STUDENT_DEVELOPMENT"];
const MEETING_CHANNELS = [{ value: "IN_PERSON", label: "พบตัว" }, { value: "PHONE", label: "โทรศัพท์" }, { value: "ONLINE", label: "ออนไลน์" }] as const;
type MeetingChannel = (typeof MEETING_CHANNELS)[number]["value"];

const formatThaiDate = (value: string | null): string => {
  if (!value) {
    return "-";
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "-";
  }

  return new Intl.DateTimeFormat("th-TH", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date);
};

const formatThaiDateTime = (value: string | null): string => {
  if (!value) {
    return "-";
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "-";
  }

  return new Intl.DateTimeFormat("th-TH", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
};

const formatAssessmentSummary = (student: AdvisorStudent): string => formatLastAssessed(student.lastAssessment);


function AdvisorDashboardContent() {
  const router = useRouter();
  const appointmentDay = useAppointmentDay();
  const searchParams = useSearchParams();
  const { user, loading, isAuthenticated, logout } = useAuth();
  const { pushToast } = useDashboardToast();

  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [showReferralModal, setShowReferralModal] = useState(false);
  /** ฟอร์มนี้เปิดต่อจากการบันทึกการพูดคุย จึงบอกในฟอร์มแทนข้อความลอยที่จะบังปุ่มบนมือถือ */
  const [afterTalkSaved, setAfterTalkSaved] = useState(false);

  const [students, setStudents] = useState<AdvisorStudent[]>([]);
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);
  const [historyItems, setHistoryItems] = useState<AdvisorHistoryItem[]>([]);
  const [historyFor, setHistoryFor] = useState<string>();
  const historyRequest = useRef<AbortController | null>(null);
  const activeHistoryStudent = useRef(selectedStudentId);
  activeHistoryStudent.current = selectedStudentId;
  const [referrals, setReferrals] = useState<AdvisorReferralItem[]>([]);
  const [consultationRequests, setConsultationRequests] = useState<AdvisorConsultationRequestItem[]>([]);
  const [advisorAlerts, setAdvisorAlerts] = useState<AdvisorAlertItem[]>([]);

  const [searchQuery, setSearchQuery] = useState("");
  const [serverError, setServerError] = useState("");
  const [appointmentError, setAppointmentError] = useState("");
  const [initialAdvisorReady, setInitialAdvisorReady] = useState(false);
  const [loadingStudents, setLoadingStudents] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [loadingReferrals, setLoadingReferrals] = useState(false);
  const [loadingConsultationRequests, setLoadingConsultationRequests] = useState(false);
  const [loadingAlerts, setLoadingAlerts] = useState(false);
  const [updatingAlertId, setUpdatingAlertId] = useState<string | null>(null);
  const [observationRecords, setObservationRecords] = useState<ObservationRecord[]>([]);
  const [loadingObservationRecords, setLoadingObservationRecords] = useState(false);
  const [observationSearch, setObservationSearch] = useState("");
  const [observationStudentOptions, setObservationStudentOptions] = useState<ObservationStudentOption[]>([]);
  const [observationStudentQuery, setObservationStudentQuery] = useState("");
  const [showObservationModal, setShowObservationModal] = useState(false);
  const [observationStudentId, setObservationStudentId] = useState("");
  const [observationSelectedStudent, setObservationSelectedStudent] = useState<ObservationStudentOption | null>(null);
  const [observationCategory, setObservationCategory] = useState("");
  const [observationDetails, setObservationDetails] = useState("");
  const [observationSeverity, setObservationSeverity] = useState<ObservationSeverity>("MEDIUM");
  const [observationObservedAt, setObservationObservedAt] = useState(() => localDateInputValue());
  const [submittingObservation, setSubmittingObservation] = useState(false);
  const [observationError, setObservationError] = useState("");
  const [loadingObservationStudents, setLoadingObservationStudents] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelDetail, setCancelDetail] = useState("");
  const [consultationAction, setConsultationAction] = useState<null | {
    /** null เมื่ออาจารย์เป็นคนนัดก่อน ยังไม่มีคำขอของนักศึกษา */
    requestId: string | null;
    studentId?: string;
    status: "SCHEDULE" | "CANCELLED";
    /** เลื่อนนัดจากคำขอที่ยืนยันนัดไว้แล้ว */
    isReschedule?: boolean;
    /** ยกเลิกคำขอที่ยืนยันนัดไว้แล้ว */
    hasAppointment?: boolean;
    studentName?: string;
    preferredChannel?: string;
    preferredChannelLabel?: string;
  }>(null);
  const [scheduledAtLocal, setScheduledAtLocal] = useState("");
  const [scheduleLocationLocal, setScheduleLocationLocal] = useState("");
  const [scheduleNoteLocal, setScheduleNoteLocal] = useState("");
  const [meetingChannel, setMeetingChannel] = useState<MeetingChannel>("IN_PERSON");
  const [isUpdatingConsultation, setIsUpdatingConsultation] = useState(false);
  const [contactStudentId, setContactStudentId] = useState<string | null>(null);
  const [conversation, setConversation] = useState<{ studentId: string; studentName: string; origin?: ConversationOrigin } | null>(null);
  /** เพิ่มค่าเมื่อบันทึกจากฟอร์มกลาง ให้หน้างานวันนี้โหลดผลประเมินใหม่ */
  const [reviewsVersion, setReviewsVersion] = useState(0);
  /** null จนกว่าจะโหลดสำเร็จครั้งแรก */
  const [learningIssues, setLearningIssues] = useState<LearningIssue[] | null>(null);
  /** ขั้นของการแจ้งเรื่อง choice = เลือกประเภท · learning = ฟอร์มปัญหาการเรียน */
  const [reporting, setReporting] = useState<"choice" | "learning" | null>(null);
  /** เวลาที่ขอเปิดฟอร์มคุยกับงานพัฒนานักศึกษา ใช้เป็น key เพื่อเปิดซ้ำได้ */
  const [developmentCompose, setDevelopmentCompose] = useState(0);
  const [learningError, setLearningError] = useState("");
  const [referralCloseIds, setReferralCloseIds] = useState<ReadonlySet<string>>(new Set());

  const selectedStudent = useMemo(
    () => students.find((student) => student.id === selectedStudentId) ?? null,
    [selectedStudentId, students]
  );

  const referralTargets = selectedStudent
    ? referralTargetsForStudent(referrals, selectedStudent.id, selectedStudent.otherActiveReferrals)
    : availableReferralTargets();
  const referralMatters = selectedStudent
    ? conversationMatters({ studentId: selectedStudent.id, alerts: advisorAlerts, consultations: [], now: new Date() })
    : [];

  // เรียงคนที่เสี่ยงสูงไว้บนสุด ให้อาจารย์เห็นคนที่ต้องดูก่อน
  const filteredStudents = useMemo(() => {
    const normalized = searchQuery.trim().toLowerCase();
    const matched = normalized
      ? students.filter((student) => {
          const fullText = [student.name, formatStudentIdDisplay(student.studentId), student.year].join(" ").toLowerCase();
          return fullText.includes(normalized);
        })
      : students;
    return [...matched].sort(
      (left, right) => compareRiskPriority(left.riskLevel, right.riskLevel) || left.name.localeCompare(right.name, "th"),
    );
  }, [searchQuery, students]);

  const latestReferralByStudent = useMemo(() => {
    const map = new Map<string, AdvisorReferralItem>();
    const studentIds = new Set(referrals.map((referral) => referral.studentId));

    for (const studentId of studentIds) {
      const picked = pickReferralForStudent(referrals, studentId);
      if (picked) {
        map.set(studentId, picked);
      }
    }

    return map;
  }, [referrals]);

  const studentsWithActiveReferral = useMemo(() => {
    const ids = new Set<string>();
    for (const [studentId, referral] of latestReferralByStudent) {
      if (referral.status === "PENDING" || referral.status === "ACCEPTED") {
        ids.add(studentId);
      }
    }
    return ids;
  }, [latestReferralByStudent]);

  const pendingConsultationCount = useMemo(
    () => consultationRequests.filter((request) => request.status === "PENDING").length,
    [consultationRequests]
  );

  const acceptedConsultationCount = useMemo(
    () => consultationRequests.filter((request) => request.status === "ACCEPTED").length,
    [consultationRequests]
  );

  const awaitingOutcomeCount = useMemo(
    () => consultationRequests.filter((request) => request.status === "AWAITING_OUTCOME").length,
    [consultationRequests]
  );

  const actionableConsultationCount =
    pendingConsultationCount + acceptedConsultationCount + awaitingOutcomeCount;

  const scheduledConsultationCount = useMemo(
    () => consultationRequests.filter((request) => request.status === "SCHEDULED").length,
    [consultationRequests]
  );

  const upcomingAppointments = useMemo(() => {
    const now = new Date();
    return sortScheduledByAppointment(
      consultationRequests.filter((request) => isUpcomingAppointment(request, now))
    )
      .slice(0, 5)
      .map((request) => ({
        id: request.id,
        studentName: request.studentName,
        topic: request.topic,
        location: request.scheduleLocation?.trim() || request.preferredChannelLabel || "-",
        scheduledAt: request.scheduledAt ?? "",
        scheduledAtLabel: formatThaiDateTime(request.scheduledAt),
      }));
  }, [consultationRequests]);

  const activeConsultationRequest = useMemo(
    () =>
      consultationAction
        ? consultationRequests.find((item) => item.id === consultationAction.requestId) ?? null
        : null,
    [consultationAction, consultationRequests]
  );

  const scheduleBusySlots = useMemo(() => {
    if (!consultationAction || consultationAction.status !== "SCHEDULE") {
      return [];
    }
    return buildClientAdvisorBusySlots({
      excludeRequestId: consultationAction.requestId ?? "",
      requests: consultationRequests
        .filter((request) => request.status === "SCHEDULED")
        .map((request) => ({ ...request, latestPendingOffer: null })),
      formatLabel: formatThaiDateTime,
    });
  }, [consultationAction, consultationRequests]);

  const incomingAlerts = useMemo(
    () => advisorAlerts.filter((alert) => incomingSource(alert) !== null),
    [advisorAlerts]
  );

  const pendingSignalsCount = useMemo(
    () => incomingAlerts.filter((alert) => alert.status !== "CLOSED").length,
    [incomingAlerts]
  );
  const hasAdvisees = students.length > 0;
  const requestedView = searchParams.get("view");
  const studentQueryId = searchParams.get("student")?.trim() || null;
  const requestedOrigin = studentQueryId ? searchParams.get("from") : null;
  const adviseeOrigin = requestedOrigin && requestedOrigin in ADVISEE_BACK_LABEL
    ? requestedOrigin as keyof typeof ADVISEE_BACK_LABEL : "advisees";
  const openedFromSignals = adviseeOrigin === "academic";
  const adviseeBackLabel = ADVISEE_BACK_LABEL[adviseeOrigin];
  const requestedConsultationTab = searchParams.get("tab");
  const learningIssueId = searchParams.get("issue");
  const consultationTab: ConsultationTab =
    requestedConsultationTab === "awaiting" ||
    requestedConsultationTab === "scheduled" ||
    requestedConsultationTab === "closed" ||
    requestedConsultationTab === "pending"
      ? requestedConsultationTab
      : awaitingOutcomeCount ? "awaiting" : "pending";
  const [waitingConsultations, setWaitingConsultations] = useWaitingConsultations("TEACHER", !loading && hasRole(user, "ADVISOR"));
  /** นักศึกษาในที่ปรึกษาก่อน แล้วคนอื่นทั้งคณะ */
  const searchAnyStudent = useCallback<SearchStudents>(async (search, signal) => {
    const { data } = await api.get<{ students: StudentSearchOption[] }>("/api/advisor/observation-students", { params: { search }, signal });
    return [...filterAdvisees(students, search), ...data.students].slice(0, 20);
  }, [students]);
  const rawActiveView: ActiveView = isAdvisorView(requestedView)
    ? requestedView : "dashboard";
  const redirectEmptyRoster = rawActiveView === "advisees" && initialAdvisorReady &&
    !hasAdvisees && !loadingStudents && !openedFromSignals;
  const activeView: ActiveView = redirectEmptyRoster ? "dashboard" : rawActiveView;

  const showingAdviseeDetail = activeView === "advisees" && Boolean(studentQueryId);
  const profileView = activeView === "profile";

  const fetchStudents = useCallback(async () => {
    setLoadingStudents(true);
    setServerError("");

    try {
      const response = await api.get<AdvisorStudentsResponse>("/api/advisor/students");
      const nextStudents = response.data.students;

      setStudents(nextStudents);
      setSelectedStudentId((current) => {
        if (!current) {
          return null;
        }
        return nextStudents.some((student) => student.id === current) ? current : null;
      });
    } catch (error) {
      setServerError(getApiErrorMessage(error, "โหลดรายชื่อนักศึกษาไม่สำเร็จ กรุณาลองใหม่"));
    } finally {
      setLoadingStudents(false);
    }
  }, []);

  const fetchStudentHistory = useCallback(async (studentId: string) => {
    if (activeHistoryStudent.current !== studentId) return;
    historyRequest.current?.abort();
    const request = new AbortController();
    historyRequest.current = request;
    setLoadingHistory(true);

    try {
      const response = await api.get<StudentHistoryResponse>(`/api/advisor/students/${encodeURIComponent(studentId)}/history`, {
        signal: request.signal,
      });
      if (request.signal.aborted) return;
      setHistoryItems(response.data.history);
      setStudents((current) =>
        current.map((student) => (student.id === response.data.student.id ? response.data.student : student))
      );
    } catch (error) {
      if (request.signal.aborted) return;
      setHistoryItems([]);
      setServerError(getApiErrorMessage(error, "โหลดประวัตินักศึกษาไม่สำเร็จ กรุณาลองใหม่"));
    } finally {
      if (!request.signal.aborted) {
        setHistoryFor(studentId);
        setLoadingHistory(false);
      }
    }
  }, []);

  const fetchReferrals = useCallback(async () => {
    setLoadingReferrals(true);

    try {
      const response = await api.get<AdvisorReferralsResponse>("/api/advisor/referrals");
      setReferrals(response.data.referrals);
    } catch (error) {
      setServerError(getApiErrorMessage(error, "โหลดเรื่องที่ส่งต่อไม่สำเร็จ กรุณาลองใหม่"));
    } finally {
      setLoadingReferrals(false);
    }
  }, []);

  const fetchConsultationRequests = useCallback(async () => {
    setLoadingConsultationRequests(true);

    try {
      const response = await api.get<AdvisorConsultationRequestsResponse>("/api/advisor/consultation-requests");
      setConsultationRequests(response.data.requests);
      return response.data.requests;
    } catch (error) {
      setServerError(getApiErrorMessage(error, "โหลดคำขอปรึกษาไม่สำเร็จ กรุณาลองใหม่"));
    } finally {
      setLoadingConsultationRequests(false);
    }
  }, []);

  const fetchAdvisorAlerts = useCallback(async () => {
    setLoadingAlerts(true);

    try {
      const response = await api.get<AdvisorAlertsResponse>("/api/alerts/me");
      setAdvisorAlerts(response.data.alerts);
    } catch (error) {
      setServerError(getApiErrorMessage(error, "โหลดเรื่องที่แจ้งเข้ามาไม่สำเร็จ กรุณาลองใหม่"));
    } finally {
      setLoadingAlerts(false);
    }
  }, []);

  const fetchLearningIssues = useCallback(async () => {
    setLearningError("");
    try {
      const response = await api.get<{ issues: LearningIssue[] }>("/api/advisor/learning-issues");
      setLearningIssues(response.data.issues);
    } catch (error) {
      setLearningError(getApiErrorMessage(error, "โหลดปัญหาการเรียนและการฝึกไม่สำเร็จ"));
    }
  }, []);

  const fetchObservationRecords = useCallback(async () => {
    setLoadingObservationRecords(true);
    try {
      const response = await api.get<{ records: ObservationRecord[] }>("/api/advisor/observation-records");
      setObservationRecords(response.data.records);
    } catch (error) {
      setServerError(getApiErrorMessage(error, "โหลดเรื่องที่แจ้งที่ปรึกษาท่านอื่นไม่สำเร็จ กรุณาลองใหม่"));
    } finally {
      setLoadingObservationRecords(false);
    }
  }, []);

  /** ดึงข้อมูลหน้าหลักชุดเดียวกับตอนเปิดหน้า ไม่แสดงสถานะโหลด และคงข้อมูลเดิมเมื่อรอบใดไม่สำเร็จ */
  const refreshDashboard = useCallback(async (signal: AbortSignal): Promise<boolean> => {
    const [studentData, referralData, requestData, alertData, issueData] = await Promise.all([
      api.get<AdvisorStudentsResponse>("/api/advisor/students", { signal }),
      api.get<AdvisorReferralsResponse>("/api/advisor/referrals", { signal }),
      api.get<AdvisorConsultationRequestsResponse>("/api/advisor/consultation-requests", { signal }),
      api.get<AdvisorAlertsResponse>("/api/alerts/me", { signal }),
      api.get<{ issues: LearningIssue[] }>("/api/advisor/learning-issues", { signal }),
    ]);
    if (signal.aborted) return true;
    setStudents(studentData.data.students);
    setReferrals(referralData.data.referrals);
    setConsultationRequests(requestData.data.requests);
    setAdvisorAlerts(alertData.data.alerts);
    setLearningIssues(issueData.data.issues);
    setReviewsVersion((version) => version + 1);
    return true;
  }, []);

  // หยุดระหว่างบันทึกหรือเปิดกล่องข้อความ คำตอบรอบเก่าจึงไม่ทับสิ่งที่เพิ่งบันทึก
  const refreshesInBackground = activeView === "dashboard" && initialAdvisorReady && !loadingStudents && !updatingAlertId
    && !isUpdatingConsultation && !submittingObservation && !consultationAction && !conversation && !showReferralModal && !showObservationModal;
  useConsultationPolling(refreshDashboard, refreshesInBackground ? 60_000 : null);

  useEffect(() => {
    if (!loading && !isAuthenticated) {
      router.replace(UNAUTHENTICATED_PATH);
    }
  }, [isAuthenticated, loading, router]);

  useEffect(() => {
    if (loading || !user) {
      return;
    }

    if (!hasRole(user, "ADVISOR")) {
      router.replace(getRoleHomePath(user.role));
    }
  }, [loading, router, user]);

  useEffect(() => {
    if (loading || profileView || !user || !hasRole(user, "ADVISOR")) {
      return;
    }

    let current = true;
    void Promise.allSettled([
      fetchStudents(),
      fetchReferrals(),
      fetchConsultationRequests(),
      fetchAdvisorAlerts(),
      fetchObservationRecords(),
      fetchLearningIssues(),
    ]).then(() => {
      if (current) setInitialAdvisorReady(true);
    });
    return () => { current = false; };
  }, [
    appointmentDay,
    fetchAdvisorAlerts,
    fetchConsultationRequests,
    fetchLearningIssues,
    fetchObservationRecords,
    fetchReferrals,
    fetchStudents,
    loading,
    profileView,
    user,
  ]);

  useEffect(() => {
    if (redirectEmptyRoster) {
      router.replace("/advisor");
    }
  }, [redirectEmptyRoster, router]);

  useEffect(() => {
    if (!showObservationModal || !hasRole(user, "ADVISOR")) {
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void (async () => {
        setLoadingObservationStudents(true);
        try {
          const response = await api.get<{ students: ObservationStudentOption[] }>(
            "/api/advisor/observation-students",
            {
              params: { search: observationStudentQuery.trim() || undefined },
              signal: controller.signal,
            }
          );
          setObservationStudentOptions(response.data.students);
        } catch (error) {
          if (controller.signal.aborted) {
            return;
          }
          setObservationError(getApiErrorMessage(error, "ค้นหานักศึกษาไม่สำเร็จ กรุณาลองใหม่"));
        } finally {
          if (!controller.signal.aborted) {
            setLoadingObservationStudents(false);
          }
        }
      })();
    }, 280);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [observationStudentQuery, showObservationModal, user]);

  useEffect(() => {
    if (!selectedStudentId) {
      setHistoryItems([]);
      setHistoryFor(undefined);
      return;
    }

    void fetchStudentHistory(selectedStudentId);
    return () => historyRequest.current?.abort();
  }, [fetchStudentHistory, selectedStudentId]);

  useEffect(() => {
    if (activeView !== "advisees" || !studentQueryId) {
      return;
    }
    setSelectedStudentId(studentQueryId);
  }, [activeView, studentQueryId]);

  const navigateTo = (view: ActiveView, options?: { tab?: ConsultationTab }) => {
    setIsMobileMenuOpen(false);
    setDevelopmentCompose(0);
    if (view === "dashboard") {
      router.replace("/advisor");
    } else {
      const params = new URLSearchParams({ view });
      if (view === "consultations" && options?.tab) {
        params.set("tab", options.tab);
      }
      router.replace(`/advisor?${params.toString()}`);
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const setConsultationTab = (tab: ConsultationTab) => {
    router.replace(`/advisor?view=consultations&tab=${tab}`);
  };

  /** เปิดหน้ารายละเอียดนิสิตเต็มจอ (ผูกกับ ?student=) */
  const openAdviseeDetail = (studentId: string) => {
    setIsMobileMenuOpen(false);
    setSelectedStudentId(studentId);
    const params = new URLSearchParams({ view: "advisees", student: studentId });
    if (activeView in ADVISEE_BACK_LABEL && activeView !== "advisees") params.set("from", activeView);
    if (activeView === "consultations") params.set("tab", consultationTab);
    if (activeView === "learning" && learningIssueId) params.set("issue", learningIssueId);
    router.replace(`/advisor?${params.toString()}`);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  /** เปิดเรื่องปัญหาการเรียนหนึ่งเรื่อง หรือกลับไปรายการเมื่อเป็น null */
  const openLearningIssue = (issueId: string | null) => {
    const params = new URLSearchParams({ view: "learning" });
    if (issueId) params.set("issue", issueId);
    router.replace(`/advisor?${params.toString()}`);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  /** ออกจากรายละเอียดแล้วกลับหน้าที่เปิดมา โดยล้างพารามิเตอร์ของนิสิต */
  const closeAdviseeDetail = () => {
    setSelectedStudentId(null);
    if (adviseeOrigin === "learning") openLearningIssue(learningIssueId);
    else navigateTo(adviseeOrigin, { tab: consultationTab });
  };

  /** ส่งเข้าสแต็กกลางอย่างเดียว — ห้าม setToast คู่กัน เพราะ RoleToast จะ push ซ้ำอีกครั้ง */
  const showToast = (
    message: string,
    type: "success" | "info" | "error" | "warning" = "success"
  ) => {
    pushToast({ title: message, tone: type });
  };

  useEffect(() => {
    if (!serverError) {
      return;
    }
    pushToast({ title: serverError, tone: "error" });
    setServerError("");
  }, [pushToast, serverError]);

  // เรื่องที่ยังไม่มีผู้รับมีแต่ข้อความเตือนว่ารออยู่ จึงยังไม่มีข่าวใหม่ให้อ่าน
  const unreadReferralNews = useMemo(
    () => referralNews(advisorAlerts, new Set(referrals.flatMap(({ id, status }) => status === "PENDING" ? [] : [id]))), [advisorAlerts, referrals],
  );
  const studentNews = useMemo(() => {
    const names = new Map([...referrals.map(({ studentId, studentName }) => [studentId, studentName] as const), ...students.map(({ id, name }) => [id, name] as const)]);
    const advisees = new Set(students.map(({ id }) => id));
    return newsByStudent([
      ...[...unreadReferralNews.values()].flat(),
      ...advisorAlerts.filter((alert) => alert.status === "OPEN" && isConsultationNotice(alert) && advisees.has(alert.studentId ?? "")),
    ], (id) => names.get(id));
  }, [advisorAlerts, referrals, students, unreadReferralNews]);
  const stalledReferrals = useMemo(() => stalledReferralIds(advisorAlerts), [advisorAlerts]);
  /** เปิดดูเรื่องแล้วถือว่าอ่านข่าว ถ้าบันทึกไม่สำเร็จป้ายจะยังอยู่ */
  const readReferralNews = async (alertIds: string[]) => {
    await api.patch("/api/alerts/acknowledge", { alertIds }).catch(() => undefined);
    await fetchAdvisorAlerts();
  };

  const handleAlertAcknowledge = async (alertId: string) => {
    setUpdatingAlertId(alertId);
    setServerError("");
    try {
      await api.patch(`/api/alerts/${alertId}/acknowledge`);
      await Promise.all([fetchAdvisorAlerts(), fetchObservationRecords()]);
      showToast("รับเรื่องแล้ว");
    } catch (error) {
      setServerError(getApiErrorMessage(error, "รับเรื่องไม่สำเร็จ กรุณาลองใหม่"));
    } finally {
      setUpdatingAlertId(null);
    }
  };

  const openObservationModal = () => {
    setObservationError("");
    setObservationStudentId("");
    setObservationSelectedStudent(null);
    setObservationCategory("");
    setObservationDetails("");
    setObservationSeverity("MEDIUM");
    setObservationObservedAt(localDateInputValue());
    setObservationStudentQuery("");
    setShowObservationModal(true);
  };

  const handleSubmitObservation = async () => {
    if (!observationStudentId) {
      setObservationError("กรุณาเลือกนักศึกษาที่ต้องการแจ้ง");
      return;
    }
    if (!observationCategory.trim()) {
      setObservationError("กรุณาระบุประเภทข้อสังเกต");
      return;
    }
    if (!observationDetails.trim()) {
      setObservationError("กรุณาระบุรายละเอียดข้อสังเกต");
      return;
    }

    setSubmittingObservation(true);
    setObservationError("");
    setServerError("");

    try {
      await api.post("/api/advisor/observation-records", {
        studentId: observationStudentId,
        observedAt: observationObservedAt,
        category: observationCategory.trim(),
        details: observationDetails.trim(),
        severity: observationSeverity,
      });
      await fetchObservationRecords();
      setShowObservationModal(false);
      navigateTo("observations");
      showToast("ส่งข้อสังเกตให้อาจารย์ที่ปรึกษาแล้ว", "success");
    } catch (error) {
      setObservationError(getApiErrorMessage(error, "ส่งข้อสังเกตไม่สำเร็จ กรุณาลองใหม่"));
    } finally {
      setSubmittingObservation(false);
    }
  };

  const handleLogout = async () => {
    await logout();
    router.replace(UNAUTHENTICATED_PATH);
  };

  /** ทุกปุ่มบันทึกของที่ปรึกษาเปิดฟอร์มเดียวกัน ต่างกันเพียงเรื่องที่เลือกไว้ให้ */
  const openConversation = (student: { id: string; name: string }, origin?: ConversationOrigin) => {
    setConversation({ studentId: student.id, studentName: student.name, origin });
    setShowReferralModal(false);
    setIsMobileMenuOpen(false);
  };

  /** คืนคำขอปรึกษาล่าสุด ใช้ตัดสินว่านัดใหม่ได้หรือไม่ */
  const refreshAfterConversation = () => {
    setReviewsVersion((version) => version + 1);
    void Promise.all([
      fetchStudents(), fetchAdvisorAlerts(), fetchObservationRecords(),
      ...(conversation ? [fetchStudentHistory(conversation.studentId)] : []),
    ]);
    return fetchConsultationRequests();
  };

  const finishConversation = async (message: string, next?: AfterTalk) => {
    const student = students.find(({ id }) => id === conversation?.studentId);
    setConversation(null);
    const requests = refreshAfterConversation();
    if (student && (next === "REFER" || next === "APPOINTMENT")) {
      if (next === "REFER") openReferralModal(student);
      else openNewAppointment(student, await requests);
      setAfterTalkSaved(true);
      return;
    }
    pushToast({ title: message, tone: "success" });
  };

  const conversationStudent = students.find(({ id }) => id === conversation?.studentId);
  const conversationOrigin = conversation?.origin;
  const conversationAppointment = conversationOrigin?.kind === "consultation"
    ? recordedAppointment(consultationRequests.find(({ id }) => id === conversationOrigin.id), new Date(), formatThaiDateTime) : undefined;
  const contactStudent = students.find(({ id }) => id === contactStudentId);
  const contactSignal = openCrisisSignal(contactStudent?.wellnessSignals);
  const finishContact = (message: string, tone: "success" | "warning") => {
    if (contactStudentId) void fetchStudentHistory(contactStudentId);
    setContactStudentId(null);
    showToast(message, tone);
    void Promise.all([fetchStudents(), fetchAdvisorAlerts()]);
  };
  const referAfterContact = (student: AdvisorStudent) => {
    setContactStudentId(null);
    openReferralModal(student, incomingAlerts.find(
      (alert) => alert.studentId === student.id && alert.status !== "CLOSED" && isCrisisSignal(alert),
    )?.id);
  };

  const isReferralBlocked = (student: AdvisorStudent) =>
    referralTargetsForStudent(referrals, student.id, student.otherActiveReferrals).length === 0;

  const openReferralModal = (student: AdvisorStudent, alertId?: string) => {
    if (isReferralBlocked(student)) {
      showToast("ยังส่งเพิ่มไม่ได้ ทั้งสองหน่วยงานมีเรื่องของนักศึกษาคนนี้อยู่แล้ว", "warning");
      return;
    }

    setSelectedStudentId(student.id);
    setAfterTalkSaved(false);
    setReferralCloseIds(new Set(alertId ? [alertId] : []));
    setShowReferralModal(true);
    setIsMobileMenuOpen(false);
  };

  const referFromIncomingAlert = (studentId: string, alertId: string) => {
    const student = students.find((item) => item.id === studentId);
    if (!student) {
      showToast("ไม่พบนักศึกษาในที่ปรึกษาสำหรับรายการนี้", "error");
      return;
    }
    openReferralModal(student, alertId);
  };

  /** คืนข้อความให้ฟอร์มแสดงเมื่อส่งไม่สำเร็จ */
  const submitReferral = async (student: AdvisorStudent, input: ReferralInput): Promise<string | void> => {
    try {
      await api.post(`/api/advisor/students/${student.id}/referrals`, {
        ...input, closeAlertIds: referralMatters.filter(({ id }) => referralCloseIds.has(id)).map(({ id }) => id),
      });
    } catch (error) {
      // มีคนส่งไว้ก่อน หรือเรื่องที่เลือกเปลี่ยนไปแล้ว ต้องแสดงปลายทางล่าสุด
      if ((error as { response?: { status?: number } }).response?.status === 409) void Promise.all([fetchReferrals(), fetchStudents(), fetchAdvisorAlerts()]);
      return getApiErrorMessage(error, "ส่งต่อไม่สำเร็จ กรุณาลองใหม่");
    }
    setShowReferralModal(false);
    setReviewsVersion((version) => version + 1);
    showToast("ส่งต่อแล้ว ติดตามได้ที่เมนูเรื่องที่ฉันส่งไป", "success");
    void Promise.all([fetchReferrals(), fetchStudents(), fetchStudentHistory(student.id), fetchObservationRecords(), fetchAdvisorAlerts()]);
  };

  const closeConsultationActionModal = () => {
    if (isUpdatingConsultation) {
      return;
    }

    setConsultationAction(null);
    setScheduledAtLocal("");
    setScheduleLocationLocal("");
    setScheduleNoteLocal("");
    setCancelReason("");
    setCancelDetail("");
  };

  const applyConsultationStatusUpdate = async (
    requestId: string,
    status: ConsultationRequestStatus,
    payload?: {
      scheduledAt?: string;
      scheduleLocation?: string;
      reschedule?: true;
      advisorNote?: string;
      cancelReason?: string;
      cancelDetail?: string;
    }
  ) => {
    setIsUpdatingConsultation(true);
    setServerError("");
    setAppointmentError("");

    try {
      const response = await api.patch<{ request: AdvisorConsultationRequestItem }>(
        `/api/advisor/consultation-requests/${requestId}`,
        {
          status,
          scheduledAt: payload?.scheduledAt,
          scheduleLocation: payload?.scheduleLocation,
          reschedule: payload?.reschedule,
          advisorNote: payload?.advisorNote,
          cancelReason: payload?.cancelReason,
          cancelDetail: payload?.cancelDetail,
        }
      );

      setConsultationRequests((current) =>
        current.map((request) => (request.id === requestId ? response.data.request : request))
      );
      void fetchAdvisorAlerts();
      setConsultationAction(null);
      setScheduledAtLocal("");
        setCancelReason("");
      setCancelDetail("");
      // นัดจากหน้างานวันนี้แล้วอยู่หน้าเดิม ทำคนถัดไปต่อได้
      if (status === "SCHEDULED" && activeView === "consultations") setConsultationTab("scheduled");
      showToast(payload?.reschedule ? "เลื่อนนัดแล้ว ระบบแจ้งนักศึกษาให้แล้ว" : consultationStatusToastMessage(status));
    } catch (error) {
      if (status === "SCHEDULED") setAppointmentError(getApiErrorMessage(error, "นัดหมายไม่สำเร็จ กรุณาลองใหม่"));
      else setServerError(getApiErrorMessage(error, "บันทึกคำขอปรึกษาไม่สำเร็จ กรุณาลองใหม่"));
    } finally {
      setIsUpdatingConsultation(false);
    }
  };

  const handleConsultationAccept = async (requestId: string) => {
    await applyConsultationStatusUpdate(requestId, "ACCEPTED");
  };

  const openScheduleAppointment = (requestId: string) => {
    const request = consultationRequests.find((item) => item.id === requestId);
    const isReschedule = request?.status === "SCHEDULED";
    setConsultationAction({
      requestId,
      status: "SCHEDULE",
      isReschedule: isReschedule || undefined,
      studentName: request?.studentName,
      preferredChannel: request?.preferredChannel,
      preferredChannelLabel: request?.preferredChannelLabel,
    });
    setAppointmentError("");
    setScheduledAtLocal(
      isReschedule && request?.scheduledAt ? bangkokDatetimeInputValue(request.scheduledAt) : ""
    );
    setScheduleLocationLocal(isReschedule ? request?.scheduleLocation ?? "" : "");
    setScheduleNoteLocal(isReschedule ? request?.advisorNote ?? "" : "");
  };

  /** นัดนักศึกษาก่อนโดยไม่ต้องรอคำขอ ถ้ามีคำขอหรือนัดอยู่แล้วให้ใช้รายการเดิม */
  const openNewAppointment = (student: { id: string; name: string }, requests = consultationRequests) => {
    setAfterTalkSaved(false);
    const existing = requests.find(({ studentId, status }) => studentId === student.id && ["PENDING", "ACCEPTED", "SCHEDULED"].includes(status));
    if (existing) return openScheduleAppointment(existing.id);
    const awaiting = requests.find(({ studentId, status }) => studentId === student.id && status === "AWAITING_OUTCOME");
    if (awaiting) {
      showToast("บันทึกผลนัดที่ผ่านมาก่อน แล้วเลือกนัดพบต่อได้ในแบบเดียวกัน", "info");
      return openConversation(student, { kind: "consultation", id: awaiting.id });
    }
    setConsultationAction({ requestId: null, studentId: student.id, status: "SCHEDULE", studentName: student.name });
    setAppointmentError("");
    setScheduledAtLocal("");
    setScheduleLocationLocal("");
    setScheduleNoteLocal("");
    setMeetingChannel("IN_PERSON");
  };

  const createAppointment = async (studentId: string, scheduledAt: Date) => {
    setIsUpdatingConsultation(true);
    setAppointmentError("");
    try {
      const { data } = await api.post<{ message: string }>(`/api/advisor/students/${encodeURIComponent(studentId)}/appointments`, {
        scheduledAt: scheduledAt.toISOString(), scheduleLocation: scheduleLocationLocal.trim(), channel: meetingChannel,
        advisorNote: scheduleNoteLocal.trim() || undefined,
      });
      setConsultationAction(null);
      showToast(data.message, "success");
      void Promise.all([fetchConsultationRequests(), ...(selectedStudentId === studentId ? [fetchStudentHistory(studentId)] : [])]);
    } catch (error) {
      setAppointmentError(getApiErrorMessage(error, "นัดหมายไม่สำเร็จ กรุณาลองใหม่"));
    } finally {
      setIsUpdatingConsultation(false);
    }
  };

  const openConsultationConversation = (requestId: string) => {
    const request = consultationRequests.find((item) => item.id === requestId);
    if (request) openConversation({ id: request.studentId, name: request.studentName }, { kind: "consultation", id: requestId });
  };

  /** อาจารย์ต้องเลือกเหตุผลก่อนยกเลิก */
  const handleConsultationDirectCancelOpen = (requestId: string) => {
    const request = consultationRequests.find((item) => item.id === requestId);
    if (request?.status !== "PENDING" && request?.status !== "ACCEPTED" && request?.status !== "SCHEDULED" && request?.status !== "AWAITING_OUTCOME") {
      showToast("คำขอนี้ยกเลิกไม่ได้แล้ว", "warning");
      return;
    }
    setConsultationAction({
      requestId,
      status: "CANCELLED",
      hasAppointment: request.status === "SCHEDULED" || request.status === "AWAITING_OUTCOME",
      studentName: request.studentName,
    });
    setCancelReason("");
    setCancelDetail("");
  };

  const handleConsultationActionSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!consultationAction) {
      return;
    }

    if (consultationAction.status === "SCHEDULE") {
      if (!scheduledAtLocal) {
        setAppointmentError("กรุณาเลือกวันเวลานัดหมาย");
        return;
      }
      if (!scheduleLocationLocal.trim()) {
        setAppointmentError("กรุณาระบุสถานที่นัด");
        return;
      }

      const scheduledAt = new Date(`${scheduledAtLocal}+07:00`);
      if (Number.isNaN(scheduledAt.getTime())) {
        setAppointmentError("วันเวลานัดหมายไม่ถูกต้อง");
        return;
      }
      if (!isScheduleAtOnOrAfterNow(scheduledAt)) {
        setAppointmentError("เลือกวันเวลาตั้งแต่ตอนนี้เป็นต้นไป");
        return;
      }

      if (consultationAction.isReschedule && activeConsultationRequest) {
        const previousTimeInput = activeConsultationRequest.scheduledAt
          ? bangkokDatetimeInputValue(activeConsultationRequest.scheduledAt)
          : "";
        const sameTime =
          previousTimeInput !== "" &&
          previousTimeInput === bangkokDatetimeInputValue(scheduledAt.toISOString());
        const sameLocation =
          (activeConsultationRequest.scheduleLocation ?? "").trim() ===
          scheduleLocationLocal.trim();
        const sameNote =
          (activeConsultationRequest.advisorNote ?? "").trim() === scheduleNoteLocal.trim();
        if (sameTime && sameLocation && sameNote) {
          setAppointmentError("ยังไม่ได้เปลี่ยนวันเวลา สถานที่ หรือหมายเหตุ");
          return;
        }
      }

      if (!consultationAction.requestId) {
        if (consultationAction.studentId) await createAppointment(consultationAction.studentId, scheduledAt);
        return;
      }
      await applyConsultationStatusUpdate(consultationAction.requestId, "SCHEDULED", {
        reschedule: consultationAction.isReschedule ? true : undefined,
        scheduledAt: scheduledAt.toISOString(),
        scheduleLocation: scheduleLocationLocal.trim(),
        advisorNote: scheduleNoteLocal.trim() || undefined,
      });
      return;
    }

    if (consultationAction.status === "CANCELLED" && consultationAction.requestId) {
      if (!cancelReason.trim()) {
        showToast("กรุณาเลือกเหตุผลการยกเลิก", "warning");
        return;
      }
      if (
        cancelReason === ADVISOR_CANCEL_REASON_OTHER &&
        cancelDetail.trim().length < 3
      ) {
        showToast("กรุณาระบุรายละเอียดเมื่อเลือกอื่น ๆ", "warning");
        return;
      }
      await applyConsultationStatusUpdate(consultationAction.requestId, "CANCELLED", {
        cancelReason: cancelReason.trim(),
        cancelDetail:
          cancelReason === ADVISOR_CANCEL_REASON_OTHER
            ? cancelDetail.trim()
            : undefined,
      });
      return;
    }
  };

  if (loading) {
    return <PageLoader />;
  }

  if (!user || !hasRole(user, "ADVISOR")) {
    return null;
  }

  const openConsultationsPreferTab = (): ConsultationTab => {
    if (awaitingOutcomeCount) return "awaiting";
    if (pendingConsultationCount + acceptedConsultationCount > 0) return "pending";
    if (scheduledConsultationCount > 0) return "scheduled";
    return "pending";
  };

  const openReportChoice = () => {
    setIsMobileMenuOpen(false);
    setReporting("choice");
  };

  /** เปิดฟอร์มหรือหน้าที่ตรงกับเรื่อง อาจารย์จึงไม่ต้องจำว่าเรื่องแบบไหนอยู่เมนูไหน */
  const chooseReport = (choice: ReportChoice) => {
    setReporting(choice === "learning" ? "learning" : null);
    if (choice === "observation") openObservationModal();
    if (choice === "refer") navigateTo("advisees");
    if (choice === "consult") {
      navigateTo("development");
      setDevelopmentCompose(Date.now());
    }
  };

  // สีแดงที่เมนูคือจำนวนเรื่องที่อาจารย์ต้องทำเอง เรื่องที่รอทีมอื่นไม่นับ
  const learningActionCount = countLearningActions(learningIssues ?? [], new Date());

  const navSections = (
    <>
      <StaffSidebarSection title="งานหลัก">
        <StaffSidebarNavButton
          active={activeView === "dashboard"}
          icon={<LayoutDashboard size={20} />}
          label="งานวันนี้"
          onClick={() => navigateTo("dashboard")}
        />
        {hasAdvisees ? (
          <StaffSidebarNavButton
            active={activeView === "advisees"}
            icon={<Users size={20} />}
            label="นักศึกษาในที่ปรึกษา"
            onClick={() => navigateTo("advisees")}
          />
        ) : null}
        <StaffSidebarNavButton active={false} icon={<PenLine size={20} />} label="แจ้งเรื่องนักศึกษา" onClick={openReportChoice} />
      </StaffSidebarSection>

      <StaffSidebarSection title="งานที่ต้องตอบ">
        {/* คำขอปรึกษา = นิสิตขอคุยกับคุณ · เรื่องที่แจ้งเข้ามา = คนอื่นหรือระบบแจ้งเกี่ยวกับนิสิตในดูแล */}
        <StaffSidebarNavButton
          active={activeView === "consultations"}
          badge={actionableConsultationCount || undefined}
          icon={<ClipboardList size={20} />}
          label="คำขอปรึกษา"
          onClick={() => navigateTo("consultations", { tab: openConsultationsPreferTab() })}
        />
        <StaffSidebarNavButton
          active={activeView === "academic"}
          badge={pendingSignalsCount || undefined}
          icon={<AlertCircle size={20} />}
          label="เรื่องที่แจ้งเข้ามา"
          onClick={() => navigateTo("academic")}
        />
      </StaffSidebarSection>

      <StaffSidebarSection title="ติดตามเรื่อง">
        <StaffSidebarNavButton
          active={activeView === "development"}
          badge={waitingConsultations || undefined}
          icon={<MessagesSquare size={20} />}
          label={CONSULTATION_SIDES.TEACHER.title}
          onClick={() => navigateTo("development")}
        />
        <StaffSidebarNavButton
          active={activeView === "learning"}
          badge={learningActionCount || undefined}
          icon={<BookOpen size={20} />}
          label="ปัญหาการเรียน/ฝึก"
          onClick={() => navigateTo("learning")}
        />
        <StaffSidebarNavButton
          active={activeView === "referrals" || activeView === "observations"}
          icon={<Send size={20} />}
          label="เรื่องที่ฉันส่งไป"
          onClick={() => navigateTo("referrals")}
        />
      </StaffSidebarSection>
    </>
  );

  return (
    <div className="flex min-h-screen bg-[#F4F7FB] font-sans text-slate-800">
      {contactStudent && contactSignal ? (
        <CrisisContactDialog
          studentId={contactStudent.id}
          studentName={contactStudent.name}
          detail={crisisCountText(contactSignal, formatThaiDateTime)}
          lastDetectedAt={contactSignal.lastDetectedAt}
          escalate={{ label: "ต้องดูแลต่อ", hint: "เปิดฟอร์มส่งต่อให้ผู้เชี่ยวชาญ", onSelect: () => referAfterContact(contactStudent) }}
          onClose={() => setContactStudentId(null)}
          onSaved={(message) => finishContact(message, "success")}
          onStale={(message) => finishContact(message, "warning")}
        />
      ) : null}

      {conversation && conversationStudent ? (
        <ConversationRecordDialog
          studentId={conversation.studentId}
          studentName={conversation.studentName}
          origin={conversation.origin}
          appointment={conversationAppointment}
          matters={conversationMatters({
            studentId: conversation.studentId, alerts: advisorAlerts, consultations: consultationRequests,
            origin: conversation.origin, now: new Date(),
          })}
          talkedBefore={Boolean(conversationStudent.lastTalkedAt)}
          canRefer={!isReferralBlocked(conversationStudent)}
          highRisk={conversationStudent.riskLevel === "high"}
          onClose={() => setConversation(null)}
          onSaved={(message, next) => void finishConversation(message, next)}
          onStale={() => void refreshAfterConversation()}
        />
      ) : conversation?.origin ? (
        <ConversationReplyDialog
          studentName={conversation.studentName}
          origin={conversation.origin}
          appointment={conversationAppointment}
          onClose={() => setConversation(null)}
          onSaved={(message) => void finishConversation(message)}
        />
      ) : null}

      {reporting === "choice" ? <ReportChoiceDialog hasAdvisees={hasAdvisees} onChoose={chooseReport} onClose={() => setReporting(null)} /> : null}
      {reporting === "learning" ? (
        <LearningReportDialog
          isAdvisee={(studentId) => students.some(({ id }) => id === studentId)}
          onClose={() => setReporting(null)}
          onSaved={({ ids, issues, message }) => {
            setReporting(null);
            setLearningIssues(issues);
            showToast(message, "success");
            openLearningIssue(ids.length === 1 ? ids[0] : null);
          }}
        />
      ) : null}

      <StaffSidebar
        mobileOpen={isMobileMenuOpen}
        onMobileOpenChange={setIsMobileMenuOpen}
        onLogout={handleLogout}
      >
        {navSections}
      </StaffSidebar>

      <div className="flex min-w-0 flex-1 flex-col">
        <StaffTopBar mobileMenuOpen={isMobileMenuOpen} onOpenMenu={() => setIsMobileMenuOpen(true)} profile={{ active: profileView, onOpen: () => navigateTo("profile") }} />

        <main className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8">
          <div className="mx-auto max-w-7xl">
            {profileView ? <AccountProfileSettings /> : null}
            {initialAdvisorReady && activeView === "observations" && loadingObservationRecords && <LoadingStatus />}
            {initialAdvisorReady && activeView === "academic" && loadingAlerts && <LoadingStatus />}
            {!profileView && (!initialAdvisorReady || (loadingStudents && !hasAdvisees && activeView === "dashboard")) ? (
              <InlineLoader variant={activeView === "dashboard" ? "dashboard" : "table"} label="กำลังโหลดข้อมูลอาจารย์ที่ปรึกษา" />
            ) : (
              <>
                {activeView === "dashboard" && (
                  <DashboardView
                    students={students}
                    waitingConsultations={waitingConsultations}
                    incomingAlerts={incomingAlerts}
                    consultationRequests={consultationRequests}
                    learningIssues={learningIssues ?? NO_LEARNING_ISSUES}
                    onOpenLearningIssue={openLearningIssue}
                    upcomingAppointments={upcomingAppointments}
                    updatingAlertId={updatingAlertId}
                    news={studentNews}
                    onReadNews={(alertIds) => void readReferralNews(alertIds)}
                    onNavigate={navigateTo}
                    onReport={openReportChoice}
                    onScheduleConsultation={openScheduleAppointment}
                    onOpenStudent={openAdviseeDetail}
                    reviewsVersion={reviewsVersion}
                    onAcknowledgeAlert={(alertId) => void handleAlertAcknowledge(alertId)}
                    onRecordContact={setContactStudentId}
                    onRecordConversation={openConversation}
                    onReviewsChanged={() => {
                      void fetchReferrals();
                      void fetchAdvisorAlerts();
                    }}
                  />
                )}
                {activeView === "development" && (
                  <StaffConsultationView key={developmentCompose} startComposing={developmentCompose > 0} side="TEACHER" searchStudents={searchAnyStudent} onWaitingChange={setWaitingConsultations} />
                )}
                {activeView === "advisees" && showingAdviseeDetail && selectedStudent && (
                  <AdviseeDetailView
                    backLabel={adviseeBackLabel}
                    reviewsVersion={reviewsVersion}
                    formatAssessmentSummary={formatAssessmentSummary}
                    formatThaiDate={formatThaiDate}
                    formatThaiDateTime={formatThaiDateTime}
                    historyItems={historyFor === selectedStudent.id ? historyItems : []}
                    latestReferral={latestReferralByStudent.get(selectedStudent.id)}
                    referralDisabled={isReferralBlocked(selectedStudent)}
                    loadingHistory={loadingHistory || historyFor !== selectedStudent.id}
                    openAlerts={incomingAlerts.filter(
                      ({ studentId, status }) => studentId === selectedStudent.id && status !== "CLOSED"
                    )}
                    openConsultations={consultationRequests.filter(
                      ({ studentId, status }) => studentId === selectedStudent.id && !["CLOSED", "CANCELLED", "CANCEL_REQUESTED"].includes(status)
                    )}
                    openLearningIssues={(learningIssues ?? []).filter(
                      ({ student, resolvedAt }) => student.id === selectedStudent.id && !resolvedAt
                    )}
                    onOpenLearningIssue={openLearningIssue}
                    updatingAlertId={updatingAlertId}
                    onAcknowledgeAlert={(alertId) => void handleAlertAcknowledge(alertId)}
                    referralStatusMap={referralStatusMap}
                    riskMeta={riskMeta}
                    student={selectedStudent}
                    onBack={closeAdviseeDetail}
                    onOpenConsultation={({ status }) => navigateTo("consultations", {
                      tab: status === "AWAITING_OUTCOME" ? "awaiting" : status === "SCHEDULED" ? "scheduled" : "pending",
                    })}
                    onOpenReferral={() => openReferralModal(selectedStudent)}
                    onSchedule={() => openNewAppointment(selectedStudent)}
                    onOpenReferrals={() => navigateTo("referrals")}
                    onRecordContact={() => setContactStudentId(selectedStudent.id)}
                    onRecordConversation={(origin) => openConversation(selectedStudent, origin)}
                  />
                )}
                {activeView === "advisees" && showingAdviseeDetail && loadingStudents && !selectedStudent && (
                  <InlineLoader variant="form" label="กำลังโหลดข้อมูลนักศึกษา" />
                )}
                {activeView === "advisees" && showingAdviseeDetail && !selectedStudent && !loadingStudents && (
                  <div className="mx-auto max-w-lg rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm">
                    <p className="text-sm font-semibold text-slate-800">ไม่พบนักศึกษาในที่ปรึกษา</p>
                    <p className="mt-1 text-xs text-slate-600">รายนี้อาจถูกถอนหรือไม่มีสิทธิ์เข้าถึง</p>
                    <button
                      type="button"
                      onClick={closeAdviseeDetail}
                      className="mt-4 rounded-xl bg-blue-50 px-4 py-2 text-sm font-bold text-blue-700 hover:bg-blue-100"
                    >
                      {adviseeBackLabel}
                    </button>
                  </div>
                )}
                {activeView === "advisees" && !showingAdviseeDetail && (
                  <AdviseesView
                    filteredStudents={filteredStudents}
                    formatAssessmentSummary={formatAssessmentSummary}
                    latestReferralByStudent={latestReferralByStudent}
                    isReferralBlocked={isReferralBlocked}
                    referralStatusMap={referralStatusMap}
                    riskMeta={riskMeta}
                    searchTerm={searchQuery}
                    onOpenReferral={(student) => openReferralModal(student)}
                    onRecordConversation={(student) => openConversation(student)}
                    onOpenStudent={openAdviseeDetail}
                    onSearchTermChange={setSearchQuery}
                  />
                )}
                {activeView === "consultations" && (
                  <ConsultationRequestsView
                    activeTab={consultationTab}
                    consultationRequests={consultationRequests}
                    consultationStatusMap={consultationStatusMap}
                    formatThaiDateTime={formatThaiDateTime}
                    loadingConsultationRequests={loadingConsultationRequests}
                    onAcceptRequest={(requestId) => {
                      void handleConsultationAccept(requestId);
                    }}
                    onRecordConversation={openConsultationConversation}
                    onReferralCreated={() => {
                      void fetchReferrals();
                      void fetchConsultationRequests();
                      showToast("ส่งต่อแล้ว", "success");
                    }}
                    onDirectCancel={handleConsultationDirectCancelOpen}
                    onScheduleAppointment={openScheduleAppointment}
                    onTabChange={setConsultationTab}
                    studentLink={(studentId) =>
                      students.some(({ id }) => id === studentId) ? () => openAdviseeDetail(studentId) : undefined}
                  />
                )}
                {(activeView === "referrals" || activeView === "observations") && (
                  <SentMattersView
                    kind={activeView} counts={{ referrals: referrals.length, observations: observationRecords.length }} onKindChange={navigateTo}
                    action={<button type="button" onClick={openReportChoice} className={`${UI_BUTTON_PRIMARY} min-h-11`}>แจ้งเรื่องนักศึกษา</button>}
                  >
                    {activeView === "referrals" ? (
                        <ReferralHistoryView
                          news={unreadReferralNews}
                          stalled={stalledReferrals}
                          onRead={(alertIds) => void readReferralNews(alertIds)}
                          formatThaiDate={formatThaiDate}
                          formatThaiDateTime={formatThaiDateTime}
                          loadingReferrals={loadingReferrals}
                          referralStatusMap={referralStatusMap}
                          referralTargetMap={referralTargetMap}
                          referrals={referrals}
                        />
                    ) : (
                      <ObservationReportView
                        formatThaiDateTime={formatThaiDateTime}
                        records={observationRecords}
                        search={observationSearch}
                        statusBadgeMap={observationStatusBadgeMap}
                        statusLabelMap={observationStatusLabelMap}
                        onSearchChange={setObservationSearch}
                      />
                    )}
                  </SentMattersView>
                )}
                {activeView === "learning" && (
                  <LearningIssuesView
                    issues={learningIssues}
                    loadError={learningError}
                    openIssueId={learningIssueId}
                    onRetry={() => void fetchLearningIssues()}
                    onChanged={({ issues, message }) => {
                      setLearningIssues(issues);
                      if (message) showToast(message, "success");
                    }}
                    onOpenIssue={openLearningIssue}
                    studentLink={(studentId) =>
                      students.some(({ id }) => id === studentId) ? () => openAdviseeDetail(studentId) : undefined}
                  />
                )}
                {activeView === "academic" && (
                  <AcademicSignalsView
                    incomingAlerts={incomingAlerts}
                    formatThaiDateTime={formatThaiDateTime}
                    students={students}
                    studentsWithActiveReferral={studentsWithActiveReferral}
                    updatingAlertId={updatingAlertId}
                    onAcknowledgeAlert={(alertId) => void handleAlertAcknowledge(alertId)}
                    onRecordContact={setContactStudentId}
                    onRecordConversation={(student, alertId) => openConversation(student, { kind: "alert", id: alertId })}
                    onOpenAdvisee={(studentId) => {
                      if (!hasAdvisees) {
                        return;
                      }
                      openAdviseeDetail(studentId);
                    }}
                    onReferStudent={(studentId, alertId) => {
                      referFromIncomingAlert(studentId, alertId);
                    }}
                  />
                )}
              </>
            )}
          </div>
        </main>
      </div>

      {showReferralModal && selectedStudent ? (
        <ReferralDialog
          studentName={selectedStudent.name} studentCode={formatStudentIdDisplay(selectedStudent.studentId)}
          targets={REFERRAL_TARGETS} openTargets={referralTargets} defaultUrgent={selectedStudent.riskLevel === "high"}
          notice={afterTalkSaved ? "บันทึกการพูดคุยแล้ว" : undefined}
          onClose={() => setShowReferralModal(false)} onSubmit={(input) => submitReferral(selectedStudent, input)}
        >
          {referralMatters.length ? (
            <MatterChecklist
              legend="ส่งต่อแล้วให้ปิดเรื่องไหน" matters={referralMatters} selected={referralCloseIds}
              onToggle={(id) => setReferralCloseIds((current) => {
                const next = new Set(current);
                if (!next.delete(id)) next.add(id);
                return next;
              })}
            />
          ) : null}
        </ReferralDialog>
      ) : null}

      {consultationAction && (
        <StaffModalOverlay labelledBy="consultation-action-title" onEscape={isUpdatingConsultation ? undefined : closeConsultationActionModal}>
          <div className="relative shrink-0 border-b border-slate-100 bg-[#F4F7FB] p-5 pr-16">
            <div>
              <h3 id="consultation-action-title" className="text-lg font-bold text-slate-800">
                {consultationAction.status === "SCHEDULE"
                  ? consultationAction.isReschedule
                    ? "เลื่อนนัด"
                    : consultationAction.requestId ? "นัดหมาย" : "นัดพบนักศึกษา"
                  : consultationAction.hasAppointment ? "ยกเลิกนัดและคำขอปรึกษา" : "ยกเลิกคำขอปรึกษา"}
              </h3>
              {consultationAction.studentName && (
                <p className="mt-1 text-xs text-slate-600">นักศึกษา: {consultationAction.studentName}</p>
              )}
            </div>
            <button
              type="button"
              onClick={closeConsultationActionModal}
              disabled={isUpdatingConsultation}
              className={UI_DIALOG_CLOSE}
              aria-label="ปิดฟอร์มคำขอปรึกษา"
            >
              <X className="size-4" aria-hidden />
            </button>
          </div>

          <form onSubmit={handleConsultationActionSubmit} className="flex min-h-0 flex-1 flex-col">
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
              {consultationAction.status === "SCHEDULE" ? (
                <>
                  {afterTalkSaved && !consultationAction.requestId ? <InlineAlert tone="success">บันทึกแล้ว เลือกเวลานัดต่อได้เลย</InlineAlert> : null}
                  {consultationAction.isReschedule && activeConsultationRequest?.scheduledAt ? (
                    <p className="text-sm text-slate-600">
                      นัดเดิม:{" "}
                      <span className="font-semibold tabular-nums text-slate-800">
                        {formatThaiDateTime(activeConsultationRequest.scheduledAt)}
                      </span>
                    </p>
                  ) : null}
                  {consultationAction.requestId ? null : (
                    <fieldset>
                      <legend className="mb-2 text-xs font-bold text-slate-700">พบแบบไหน</legend>
                      <div className="grid grid-cols-3 gap-2">
                        {MEETING_CHANNELS.map(({ value, label }) => (
                          <label key={value} className="flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 px-2 py-3 sm:gap-2 sm:px-3 text-sm font-semibold text-slate-900 hover:bg-slate-50 has-[:checked]:border-[#0057A8] has-[:checked]:bg-blue-50">
                            <input type="radio" name="meeting-channel" checked={meetingChannel === value} onChange={() => setMeetingChannel(value)} disabled={isUpdatingConsultation} className="size-4 shrink-0 accent-[#0057A8]" />
                            {label}
                          </label>
                        ))}
                      </div>
                    </fieldset>
                  )}
                  {consultationAction.preferredChannelLabel || consultationAction.preferredChannel ? (
                    <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
                      นักศึกษาสะดวกแบบ:{" "}
                      <span className="font-semibold text-slate-800">
                        {consultationAction.preferredChannel === "IN_PERSON"
                          ? "ออนไซต์"
                          : consultationAction.preferredChannel === "ONLINE"
                            ? "ออนไลน์"
                            : consultationAction.preferredChannelLabel}
                      </span>
                      {" — "}คุณระบุห้องหรือลิงก์ที่สะดวกด้านล่าง
                    </p>
                  ) : null}
                  <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3">
                    <p className="text-xs font-bold text-slate-700">นัดที่มีอยู่แล้ว</p>
                    <p className="mt-1 text-[11px] leading-5 text-slate-600">
                      แต่ละนัดต้องห่างกันอย่างน้อย 1 ชั่วโมง
                    </p>
                    {scheduleBusySlots.length > 0 ? (
                      <ul className="mt-2 max-h-36 space-y-1.5 overflow-y-auto overscroll-contain">
                        {scheduleBusySlots.map((slot) => (
                          <li
                            key={`${slot.source}-${slot.requestId}-${slot.atMs}`}
                            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700"
                          >
                            <span className="font-semibold tabular-nums text-[#C24712]">
                              {slot.scheduledAtLabel}
                            </span>
                            <span className="mt-0.5 block text-slate-600">{slot.label}</span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="mt-2 text-xs text-slate-600">ยังไม่มีนัดอื่นในช่วงนี้</p>
                    )}
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="consultation-scheduled-at" className="text-xs font-bold text-slate-700">
                      วันเวลานัดหมาย
                    </label>
                    <input
                      id="consultation-scheduled-at"
                      type="datetime-local"
                      required
                      min={scheduleDatetimeInputMin()}
                      value={scheduledAtLocal}
                      onChange={(event) => setScheduledAtLocal(event.target.value)}
                      disabled={isUpdatingConsultation}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm outline-none transition focus:ring-2 focus:ring-blue-500 disabled:opacity-60"
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="consultation-schedule-location" className="text-xs font-bold text-slate-700">
                      {!consultationAction.requestId && meetingChannel === "PHONE" ? "จะโทรหาเบอร์ใด" : "สถานที่ / ลิงก์ที่คุณสะดวก"}
                    </label>
                    <input
                      id="consultation-schedule-location"
                      type="text"
                      required
                      maxLength={2048}
                      value={scheduleLocationLocal}
                      onChange={(event) => setScheduleLocationLocal(event.target.value)}
                      disabled={isUpdatingConsultation}
                      placeholder={scheduleLocationPlaceholder(
                        consultationAction.requestId ? consultationAction.preferredChannel || "IN_PERSON" : meetingChannel
                      )}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm outline-none transition focus:ring-2 focus:ring-blue-500 disabled:opacity-60"
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="consultation-schedule-note" className="text-xs font-bold text-slate-700">
                      หมายเหตุถึงนักศึกษา (ถ้ามี)
                    </label>
                    <textarea
                      id="consultation-schedule-note"
                      rows={3}
                      value={scheduleNoteLocal}
                      onChange={(event) => setScheduleNoteLocal(event.target.value)}
                      disabled={isUpdatingConsultation}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm outline-none transition focus:ring-2 focus:ring-blue-500 disabled:opacity-60"
                    />
                  </div>
                </>
              ) : (
                <div className="space-y-3">
                  <p className="text-xs text-slate-600">
                    คำขอนี้จะสิ้นสุดและนักศึกษาจะเห็นเหตุผลที่เลือก หากยังต้องการคุย นักศึกษาต้องส่งคำขอใหม่
                    {consultationAction.hasAppointment &&
                    activeConsultationRequest?.scheduledAt &&
                    Date.parse(activeConsultationRequest.scheduledAt) > Date.now()
                      ? " หากต้องการเปลี่ยนเวลา ให้ใช้ปุ่มเลื่อนนัด"
                      : ""}
                  </p>
                  <div className="space-y-1">
                    <label htmlFor="consultation-cancel-reason" className="text-xs font-bold text-slate-700">
                      เหตุผลการยกเลิก
                    </label>
                    <select
                      id="consultation-cancel-reason"
                      required
                      value={cancelReason}
                      onChange={(event) => setCancelReason(event.target.value)}
                      disabled={isUpdatingConsultation}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm outline-none transition focus:ring-2 focus:ring-blue-500 disabled:opacity-60"
                    >
                      <option value="">เลือกเหตุผล</option>
                      {ADVISOR_CANCEL_REASONS.map((reason) => (
                        <option key={reason} value={reason}>
                          {reason}
                        </option>
                      ))}
                    </select>
                  </div>
                  {cancelReason === ADVISOR_CANCEL_REASON_OTHER ? (
                    <div className="space-y-1">
                      <label htmlFor="consultation-cancel-detail" className="text-xs font-bold text-slate-700">
                        รายละเอียดเพิ่มเติม
                      </label>
                      <textarea
                        id="consultation-cancel-detail"
                        required
                        rows={3}
                        maxLength={500}
                        value={cancelDetail}
                        onChange={(event) => setCancelDetail(event.target.value)}
                        disabled={isUpdatingConsultation}
                        placeholder="ระบุเหตุผลสั้น ๆ..."
                        className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm outline-none transition focus:ring-2 focus:ring-blue-500 disabled:opacity-60"
                      />
                    </div>
                  ) : null}
                </div>
              )}
            </div>

            {consultationAction.status === "SCHEDULE" && appointmentError ? (
              <div className="shrink-0 px-5 pb-3"><InlineAlert>{appointmentError}</InlineAlert></div>
            ) : null}
            <div className="flex flex-col-reverse justify-center gap-2 border-t border-slate-100 bg-slate-50 p-5 sm:flex-row">
              <button
                type="button"
                onClick={closeConsultationActionModal}
                disabled={isUpdatingConsultation}
                className={`${UI_BUTTON_GHOST} w-full sm:w-auto`}
              >
                กลับ
              </button>
              <button type="submit" disabled={isUpdatingConsultation} className={`${UI_BUTTON_PRIMARY} w-full sm:w-auto`}>
                <ConfirmSubmitLabel busy={isUpdatingConsultation}>
                  {isUpdatingConsultation
                    ? "กำลังบันทึก..."
                    : consultationAction.status === "CANCELLED"
                      ? consultationAction.hasAppointment ? "ยืนยันยกเลิกนัด" : "ยืนยันยกเลิกคำขอ"
                      : consultationAction.isReschedule
                        ? "บันทึกเวลาใหม่"
                        : "บันทึกนัด"}
                </ConfirmSubmitLabel>
              </button>
            </div>
          </form>
        </StaffModalOverlay>
      )}

      {showObservationModal ? (
        <StaffModalOverlay labelledBy="observation-form-title" onEscape={submittingObservation ? undefined : () => setShowObservationModal(false)}>
          <div className="relative shrink-0 border-b border-slate-100 bg-white p-5 pr-16">
            <div>
              <h3 id="observation-form-title" className="text-lg font-bold text-slate-800">แจ้งข้อสังเกตแนวโน้ม</h3>
              <p className="mt-0.5 text-xs text-slate-600">
                สำหรับนักศึกษาที่คุณไม่ได้เป็นที่ปรึกษา ระบบจะแจ้งอาจารย์ที่ปรึกษาของนักศึกษา
              </p>
            </div>
            <button
              type="button"
              disabled={submittingObservation}
              onClick={() => setShowObservationModal(false)}
              className={UI_DIALOG_CLOSE}
              aria-label="ปิดฟอร์มบันทึกพฤติกรรม"
            >
              <X className="size-4" aria-hidden />
            </button>
          </div>
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
            <StudentSearchPicker
              query={observationStudentQuery}
              onQueryChange={setObservationStudentQuery}
              options={observationStudentOptions}
              selectedId={observationStudentId}
              selectedStudent={observationSelectedStudent}
              onSelect={(student) => {
                setObservationSelectedStudent(student);
                setObservationStudentId(student?.id || "");
                if (student) {
                  setObservationStudentQuery("");
                }
              }}
              isLoading={loadingObservationStudents}
              emptyMessage={
                observationStudentQuery.trim()
                  ? "ไม่พบนักศึกษาที่ค้นหา ถ้าเป็นนักศึกษาในความดูแลของคุณให้บันทึกจากหน้านักศึกษา"
                  : "พิมพ์ชื่อหรือรหัสนักศึกษาเพื่อค้นหา"
              }
            />
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-600">วันที่สังเกต</label>
              <input
                type="date"
                value={observationObservedAt}
                onChange={(event) => setObservationObservedAt(event.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div className="space-y-2">
              <label className="text-xs font-semibold text-slate-600">ประเภทข้อสังเกต</label>
              <div className="flex flex-wrap gap-2" role="group" aria-label="ประเภทข้อสังเกต">
                {observationQuickCategories.map((item) => {
                  const selected = observationCategory === item.label;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => setObservationCategory(item.label)}
                      className={selected ? UI_CHIP_ACTIVE : UI_CHIP_INACTIVE}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
              <input
                type="text"
                value={observationCategory}
                onChange={(event) => setObservationCategory(event.target.value)}
                placeholder="หรือพิมพ์หัวข้อเอง..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm outline-none focus:ring-2 focus:ring-blue-500"
              />
              <p className="text-xs text-slate-600">เรื่องขาดเรียน ขาดฝึก หรือผลการเรียน แจ้งที่เมนู &ldquo;ปัญหาการเรียน/ฝึก&rdquo;</p>
            </div>
            <div className="space-y-2">
              <label className="text-xs font-semibold text-slate-600">ความเร่งด่วน</label>
              <div className="flex flex-wrap gap-2" role="group" aria-label="ความเร่งด่วน">
                {(["LOW", "MEDIUM", "HIGH"] as ObservationSeverity[]).map((severity) => {
                  const selected = observationSeverity === severity;
                  const tone =
                    severity === "HIGH"
                      ? UI_CHOICE_CHIP_DANGER
                      : severity === "MEDIUM"
                        ? UI_CHOICE_CHIP_PRIMARY
                        : UI_CHOICE_CHIP_SUCCESS;
                  return (
                    <button
                      key={severity}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => setObservationSeverity(severity)}
                      className={`${UI_CHOICE_CHIP} ${
                        selected ? `${UI_CHOICE_CHIP_SELECTED} ${tone}` : UI_CHOICE_CHIP_UNSELECTED
                      }`}
                    >
                      {severity === "LOW" ? "ต่ำ" : severity === "MEDIUM" ? "ปานกลาง" : "เร่งด่วน"}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-600">รายละเอียด</label>
              <textarea
                rows={4}
                value={observationDetails}
                onChange={(event) => setObservationDetails(event.target.value)}
                placeholder="เช่น ในคาบเรียนสังเกตเห็นแนวโน้ม..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            {observationError ? <InlineAlert className="p-3">{observationError}</InlineAlert> : null}
          </div>
          <div className="flex flex-col-reverse gap-2 border-t border-slate-100 bg-slate-50 p-5 sm:flex-row sm:justify-center">
            <button
              type="button"
              disabled={submittingObservation}
              onClick={() => setShowObservationModal(false)}
              className="rounded-xl px-4 py-2 text-sm font-bold text-slate-600 hover:bg-slate-200 disabled:opacity-50"
            >
              ยกเลิก
            </button>
            <button
              type="button"
              disabled={submittingObservation}
              onClick={() => {
                void handleSubmitObservation();
              }}
              className={UI_BUTTON_PRIMARY}
            >
              {submittingObservation ? "กำลังส่ง..." : "ส่งถึงที่ปรึกษาของนักศึกษา"}
            </button>
          </div>
        </StaffModalOverlay>
      ) : null}
    </div>
  );
}

export default function AdvisorDashboardPage() {
  return (
    <Suspense fallback={<PageLoader />}>
      <AdvisorDashboardContent />
    </Suspense>
  );
}
