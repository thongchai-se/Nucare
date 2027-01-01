"use client";

import { InlineLoader, LoadingStatus, PageLoader } from "@/components/ui/page-loader";
import { useAppointmentDay } from "@/hooks/use-appointment-day";
import { useConsultationPolling } from "@/hooks/use-consultation-polling";
import type { PageExitRequest } from "@/hooks/use-page-exit-guard";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { z } from "zod";
import {
  ArrowRightLeft,
  LayoutDashboard,
  MessageSquare,
  Users,
} from "lucide-react";
import { CaseIntakeDialog } from "@/components/case-intake-dialog";
import { CrisisContactDialog } from "@/components/crisis-contact-dialog";
import { ScreeningFollowUpDialog } from "@/components/screening-review/screening-follow-up-dialog";
import { crisisCountText } from "@/lib/crisis-contact";
import { CloseCaseDialog } from "@/components/mental-health/close-case-dialog";
import { useAuth } from "@/context/auth.context";
import { formatAppointmentWhen, getAppointmentsByReferral } from "@/components/mental-health/case-appointments";
import { upcomingWeek } from "@/components/mental-health/case-progress";
import { CareEntryDialog } from "@/components/mental-health/care-entry-dialog";
import { CasesView } from "@/components/mental-health/cases-view";
import { EmergencyCaseDialog } from "@/components/mental-health/emergency-case-dialog";
import { DashboardView } from "@/components/mental-health/dashboard-view";
import { OpenConsultationWorkspace } from "@/components/open-consultation-workspace";
import roomLayout from "@/components/student/chat-room-layout.module.css";
import type {
  CrisisSignal,
  UrgentScreening,
  MentalHealthAlert,
  MentalHealthAppointment,
  MentalHealthAppointmentOutcome,
  MentalHealthCase,
  MentalHealthEmergencyCase,
} from "@/components/mental-health/types";
import { RoleToast } from "@/components/role-toast";
import { StaffSidebar } from "@/components/staff-sidebar";
import { StaffSidebarNavButton } from "@/components/staff-sidebar-nav-item";
import { AccountProfileSettings } from "@/components/account-profile-settings";
import { StaffSidebarSection } from "@/components/staff-sidebar-section";
import { StaffTopBar } from "@/components/staff-top-bar";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { InlineAlert } from "@/components/ui/inline-alert";
import { ConfirmSubmitLabel } from "@/components/ui/confirm-submit-label";
import { AppDialogHeader, AppDialogShell } from "@/components/ui/app-dialog-shell";
import api from "@/lib/axios";
import { getApiErrorMessage } from "@/lib/api-error";
import type { IntakeOrigin } from "@/lib/case-intake";
import { describeFollowUpDue, type CareLevel } from "@/lib/care-level";
import type { CareEntryKind } from "@/lib/care-entry-form";
import type { CareFollowUp } from "@/lib/care-entries";
import { formatQueueWait } from "@/lib/format-queue-wait";
import { stripSeedMarkers } from "@/lib/history-display";
import { getRoleHomePath, hasRole } from "@/lib/roles";
import { FilterSummaryChip } from "@/components/ui/filter-summary-chip";
import { ClosedCases, HospitalFollowUps, HospitalOutcomeDialog, TeamCases } from "@/components/mental-health/team-cases";
import type { HospitalFollowUp, TeamCase } from "@/components/mental-health/types";
import { resolvePreferredChannelLabel, scheduleLocationPlaceholder, type StudentRequestChannel } from "@/lib/student-dashboard";
import { UNAUTHENTICATED_PATH } from "@/lib/auth-routes";
import {
  UI_BUTTON_PRIMARY, UI_BUTTON_SECONDARY, UI_DIALOG_CANCEL, UI_DIALOG_PRIMARY,
} from "@/lib/ui-classes";
import { compareCaseQueue, RISK_BADGE_CLASS, RISK_LABELS } from "@/lib/risk-labels";

type CareSession = {
  id: string;
  sessionDate: string;
  summary: string;
  interventionPlan: string;
  providerName: string;
  createdAt: string;
};


type DashboardReferral = {
  id: string;
  status: "PENDING" | "ACCEPTED" | "CLOSED";
  reason: string;
  preferredChannel?: StudentRequestChannel | null;
  openedToTeamAt?: string | null;
  isUrgent: boolean;
  careLevel?: CareLevel | null;
  followUpDays?: number | null;
  followUpDueAt?: string | null;
  createdAt: string;
  updatedAt: string;
  advisorName: string;
  openedBySelf?: boolean;
  /** ผู้ที่จะเห็นข้อความฝากเมื่อปิดเคส */
  handoverTo: string[];
  acceptedByUserId?: string | null;
  currentOwnerName: string | null;
  currentOwnerAssignedAt: string | null;
  careSessionCount: number;
  latestCareSessionAt: string | null;
  recentCareSessions?: CareSession[];
  student: {
    id: string;
    studentId: string | null;
    name: string;
    year: string;
    riskLevel: "high" | "medium" | "normal" | "none";
    latestAssessment: {
      totalScore: number | null;
      instrument: string;
      assessedAt: string;
    } | null;
  };
};

type CaseTab = "mine" | "hospital" | "team" | "closed";
const CASE_TABS: { id: CaseTab; label: string }[] = [
  { id: "mine", label: "เคสของคุณ" }, { id: "hospital", label: "ติดตามโรงพยาบาล" }, { id: "team", label: "เคสของทีม" }, { id: "closed", label: "ปิดแล้ว" },
];

type ActiveView = "dashboard" | "queue" | "cases" | "consultation-room" | "profile";

const isMentalHealthView = (value: string | null): value is ActiveView =>
  value === "dashboard" ||
  value === "queue" ||
  value === "cases" ||
  value === "consultation-room" ||
  value === "profile";

type ActiveCase = {
  referralId: string;
  studentId: string;
  name: string;
  maskedStudentId: string;
  year: string;
  riskLevel: "high" | "medium" | "normal" | "none";
  advisorName: string;
  openedBySelf?: boolean;
  reason: string;
  preferredChannel?: StudentRequestChannel | null;
  openedToTeamAt?: string | null;
  isUrgent: boolean;
  status: "PENDING" | "ACCEPTED" | "CLOSED";
  acceptedByUserId: string | null;
  careLevel?: CareLevel | null;
  followUpDays?: number | null;
  followUpDueAt?: string | null;
  createdAt: string;
  lastUpdatedAt: string;
  currentOwnerName: string | null;
  currentOwnerAssignedAt: string | null;
  careSessionCount: number;
  latestCareSessionAt: string | null;
  recentCareSessions: CareSession[];
  latestAssessment: DashboardReferral["student"]["latestAssessment"];
};

const isFollowUpDue = (item: ActiveCase) => Boolean(describeFollowUpDue(item.followUpDueAt)?.due);

const sortWorkspaceCases = (items: ActiveCase[]) =>
  [...items].sort((left, right) => {
    // เคสที่ครบกำหนดติดตามขึ้นก่อน
    const dueDiff = Number(isFollowUpDue(right)) - Number(isFollowUpDue(left));
    if (dueDiff !== 0) return dueDiff;
    const riskRank = { high: 0, medium: 1, none: 2, normal: 3 };
    const riskDiff = riskRank[left.riskLevel] - riskRank[right.riskLevel];
    if (riskDiff !== 0) {
      return riskDiff;
    }
    // ใกล้ครบรอบก่อน เคสที่ไม่มีกำหนดอยู่ท้าย
    const dueAt = (item: ActiveCase) => item.followUpDueAt ? Date.parse(item.followUpDueAt) : Number.MAX_SAFE_INTEGER;
    return dueAt(left) - dueAt(right) || Date.parse(right.lastUpdatedAt) - Date.parse(left.lastUpdatedAt);
  });

const appointmentFormSchema = z.strictObject({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "กรุณาระบุวันที่นัด"),
  time: z.string().regex(/^\d{2}:\d{2}$/, "กรุณาระบุเวลานัด"),
  location: z.string().trim().min(1, "กรุณาระบุสถานที่หรือลิงก์นัด").max(2048, "สถานที่หรือลิงก์นัดต้องไม่เกิน 2,048 ตัวอักษร"),
  note: z.string().trim().max(1200, "หมายเหตุต้องไม่เกิน 1,200 ตัวอักษร"),
});

type AppointmentModalState = z.input<typeof appointmentFormSchema>;

type Notice = {
  tone: "success" | "error" | "info" | "warning";
  message: string;
  description?: string;
} | null;

const emptyAppointmentModalState = (date: string): AppointmentModalState => ({
  date,
  time: "",
  location: "",
  note: "",
});

const formatThaiDate = (value: string): string => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "-";
  }

  return new Intl.DateTimeFormat("th-TH", {
    dateStyle: "medium",
  }).format(date);
};

const formatThaiDateTime = (value: string): string => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "-";
  }

  return new Intl.DateTimeFormat("th-TH", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
};

const getRiskClasses = (riskLevel: ActiveCase["riskLevel"] | DashboardReferral["student"]["riskLevel"]) => {
  if (riskLevel === "high") {
    return {
      badge: RISK_BADGE_CLASS.high,
      chip: RISK_BADGE_CLASS.high,
      text: "text-red-800",
      label: RISK_LABELS.high,
    };
  }

  if (riskLevel === "medium") {
    return {
      badge: RISK_BADGE_CLASS.medium,
      chip: RISK_BADGE_CLASS.medium,
      text: "text-amber-900",
      label: RISK_LABELS.medium,
    };
  }

  if (riskLevel === "none") {
    return { badge: RISK_BADGE_CLASS.none, chip: RISK_BADGE_CLASS.none, text: "text-slate-700", label: RISK_LABELS.none };
  }

  return {
    badge: RISK_BADGE_CLASS.normal,
    chip: RISK_BADGE_CLASS.normal,
    text: "text-emerald-900",
    label: RISK_LABELS.normal,
  };
};

function MentalHealthDashboardContent() {
  const router = useRouter();
  const appointmentDay = useAppointmentDay();
  const searchParams = useSearchParams();
  const { user, loading, isAuthenticated, logout } = useAuth();
  const mainContentRef = useRef<HTMLElement | null>(null);
  const [closingReferralId, setClosingReferralId] = useState<string | null>(null);
  const [intakeOpen, setIntakeOpen] = useState(false);
  const [intakeStudent, setIntakeStudent] = useState<{ id: string; name: string; origin?: IntakeOrigin; reason?: string } | null>(null);
  const [crisisContact, setCrisisContact] = useState<CrisisSignal | null>(null);
  const [crisisSignals, setCrisisSignals] = useState<CrisisSignal[]>([]);
  const [urgentScreenings, setUrgentScreenings] = useState<UrgentScreening[]>([]);
  const [screeningContact, setScreeningContact] = useState<UrgentScreening | null>(null);
  const exitGuard = useRef<PageExitRequest | null>(null);

  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [referrals, setReferrals] = useState<DashboardReferral[]>([]);
  const [alerts, setAlerts] = useState<MentalHealthAlert[]>([]);
  const [emergencyCases, setEmergencyCases] = useState<MentalHealthEmergencyCase[]>([]);
  const [appointments, setAppointments] = useState<MentalHealthAppointment[]>([]);
  const [teamCases, setTeamCases] = useState<TeamCase[]>([]);
  const [hospitalFollowUps, setHospitalFollowUps] = useState<HospitalFollowUp[]>([]);
  const [hospitalTarget, setHospitalTarget] = useState<HospitalFollowUp | null>(null);
  const [savingAppointment, setSavingAppointment] = useState(false);
  const [busyAppointmentId, setBusyAppointmentId] = useState<string | null>(null);
  const [appointmentError, setAppointmentError] = useState("");
  const [initialDashboardReady, setInitialDashboardReady] = useState(false);
  const [loadingData, setLoadingData] = useState(false);
  const [dashboardError, setDashboardError] = useState(false);
  const [consultationQueue, setConsultationQueue] = useState<{ accountId: string; count: number } | null>(null);
  const [busyReferralId, setBusyReferralId] = useState<string | null>(null);
  const [busyEmergencyCaseId, setBusyEmergencyCaseId] = useState<string | null>(null);
  const [openEmergency, setOpenEmergency] = useState<{ id: string; closing?: boolean } | null>(null);
  const [emergencyError, setEmergencyError] = useState("");
  const [notice, setNotice] = useState<Notice>(null);
  const [careEntry, setCareEntry] = useState<{ item: MentalHealthCase; kind?: CareEntryKind; previous?: CareFollowUp } | null>(null);
  const [careRevision, setCareRevision] = useState(0);
  const [showAppointmentModal, setShowAppointmentModal] = useState(false);
  const [selectedCase, setSelectedCase] = useState<MentalHealthCase | null>(null);
  const dashboardRequest = useRef(0);
  const [movingAppointment, setMovingAppointment] = useState<MentalHealthAppointment | null>(null);
  const [appointmentForm, setAppointmentForm] = useState(() => emptyAppointmentModalState(appointmentDay));
  const [pendingConfirm, setPendingConfirm] = useState<
    | {
        kind: "referral-close" | "hospital-referral";
        referralId: string;
        title: string;
        description: string;
        confirmLabel: string;
      }
    | { kind: "take-over"; item: TeamCase; title: string; description: string; confirmLabel: string }
    | {
        kind: "appointment";
        appointmentId: string;
        status: "CANCELLED" | "NO_SHOW";
        title: string;
        description: string;
        confirmLabel: string;
      }
    | null
  >(null);

  useEffect(() => {
    if (!loading && !isAuthenticated) {
      router.replace(UNAUTHENTICATED_PATH);
      return;
    }

    if (!loading && user && !hasRole(user, "MENTAL_HEALTH")) {
      router.replace(getRoleHomePath(user.role));
    }
  }, [isAuthenticated, loading, router, user]);

  /** โหลดงานทั้งหมดใหม่ โดยใช้ผลของคำขอล่าสุดเท่านั้น โหมดเบื้องหลังไม่แตะข้อความแจ้งผลที่แสดงอยู่ */
  const loadDashboard = useCallback(async (background?: AbortSignal): Promise<boolean> => {
    const request = ++dashboardRequest.current;
    if (!background) setLoadingData(true);

    try {
      const response = await api.get<{
        referrals: DashboardReferral[];
        alerts: MentalHealthAlert[];
        emergencyCases?: MentalHealthEmergencyCase[];
        appointments?: MentalHealthAppointment[];
        teamCases?: TeamCase[];
        hospitalFollowUps?: HospitalFollowUp[];
        crisisSignals?: CrisisSignal[];
        urgentScreenings?: UrgentScreening[];
      }>("/api/mental-health/dashboard", { signal: background });
      if (request !== dashboardRequest.current || background?.aborted) return true;

      setReferrals(response.data.referrals);
      setAlerts(response.data.alerts);
      setEmergencyCases(response.data.emergencyCases ?? []);
      setTeamCases(response.data.teamCases ?? []);
      setHospitalFollowUps(response.data.hospitalFollowUps ?? []);
      setCrisisSignals(response.data.crisisSignals ?? []);
      setUrgentScreenings(response.data.urgentScreenings ?? []);
      setAppointments((response.data.appointments ?? []).map((item) => ({
        ...item,
        status: item.status ?? "SCHEDULED",
      })));
      setDashboardError(false);
      if (!background) setNotice(null);
      return true;
    } catch (error) {
      if (background || request !== dashboardRequest.current) return false;
      setDashboardError(true);
      setNotice({
        tone: "error",
        message: getApiErrorMessage(error, "โหลดข้อมูลไม่สำเร็จ กรุณาลองใหม่"),
      });
      return false;
    } finally {
      // คำขอที่ถูกแทนแล้วต้องไม่เปิดหน้าก่อนข้อมูลมา มิฉะนั้นจะเห็นเลข 0 ชั่วขณะ
      if (!background && request === dashboardRequest.current) {
        setLoadingData(false);
        setInitialDashboardReady(true);
      }
    }
  }, []);

  const requestedView = searchParams.get("view");
  const profileView = requestedView === "profile";

  useEffect(() => {
    if (!loading && !profileView && hasRole(user, "MENTAL_HEALTH")) {
      void loadDashboard();
    }
  }, [appointmentDay, loadDashboard, loading, profileView, user]);

  const pendingReferrals = useMemo(
    // ด่วนก่อน → เสี่ยงสูงก่อน → รอนานที่สุดก่อน
    () =>
      referrals
        .filter((item) => item.status === "PENDING")
        .sort((left, right) => compareCaseQueue({ ...left, riskLevel: left.student.riskLevel }, { ...right, riskLevel: right.student.riskLevel })),
    [referrals]
  );

  const mapReferralToCase = useCallback((referral: DashboardReferral): ActiveCase => {
    return {
      referralId: referral.id,
      studentId: referral.student.id,
      name: referral.student.name,
      maskedStudentId: referral.student.studentId || "-",
      year: referral.student.year,
      riskLevel: referral.student.riskLevel,
      advisorName: referral.advisorName,
      openedBySelf: referral.openedBySelf,
      reason: referral.reason,
      preferredChannel: referral.preferredChannel,
      openedToTeamAt: referral.openedToTeamAt,
      isUrgent: referral.isUrgent,
      status: referral.status,
      acceptedByUserId: referral.acceptedByUserId ?? null,
      careLevel: referral.careLevel,
      followUpDays: referral.followUpDays,
      followUpDueAt: referral.followUpDueAt,
      createdAt: referral.createdAt,
      lastUpdatedAt: referral.latestCareSessionAt || referral.updatedAt || referral.createdAt,
      currentOwnerName: referral.currentOwnerName,
      currentOwnerAssignedAt: referral.currentOwnerAssignedAt,
      careSessionCount: referral.careSessionCount,
      latestCareSessionAt: referral.latestCareSessionAt,
      recentCareSessions: referral.recentCareSessions ?? [],
      latestAssessment: referral.student.latestAssessment,
    };
  }, []);

  /** คิวส่งต่อที่ยังไม่รับเข้าดูแล */
  const queueCases = useMemo<ActiveCase[]>(
    () =>
      // คิวรอรับ: ด่วนก่อน → เสี่ยงสูงก่อน → รอนานที่สุดก่อน
      referrals
        .filter((item) => item.status === "PENDING")
        .map(mapReferralToCase)
        .sort(compareCaseQueue),
    [mapReferralToCase, referrals]
  );

  /** เคสที่รับไว้และกำลังดูแล — เฉพาะที่ตนเป็นผู้รับ */
  const activeCases = useMemo<ActiveCase[]>(
    () =>
      sortWorkspaceCases(
        referrals
          .filter(
            (item) =>
              item.status === "ACCEPTED" &&
              Boolean(user?.id) &&
              item.acceptedByUserId === user?.id
          )
          .map(mapReferralToCase)
      ),
    [mapReferralToCase, referrals, user?.id]
  );

  const scheduledAppointmentsByReferral = useMemo(
    () => getAppointmentsByReferral(activeCases, appointments),
    [activeCases, appointments]
  );
  const awaitingAppointmentsByReferral = useMemo(
    () => getAppointmentsByReferral(activeCases, appointments, "AWAITING_OUTCOME"),
    [activeCases, appointments]
  );

  const awaitingOutcomes = useMemo(
    () => appointments.filter(({ status }) => status === "AWAITING_OUTCOME"),
    [appointments]
  );

  const dueFollowUps = useMemo(() => activeCases.filter(isFollowUpDue), [activeCases]);
  // เคสที่ทั้งถึงกำหนดติดตามและรอบันทึกผลนัดนับเป็นงานเดียว
  const followUpTasks = useMemo(
    () => dueFollowUps.filter(({ referralId }) => !awaitingAppointmentsByReferral.has(referralId)),
    [awaitingAppointmentsByReferral, dueFollowUps]
  );
  // ไปถึงโรงพยาบาลแล้วเป็นงานเมื่อครบ 7 วัน ก่อนหน้านั้นดูได้ที่แท็บติดตามโรงพยาบาล
  const hospitalTasks = useMemo(() => hospitalFollowUps.filter(({ arrived, dueAt }) => !arrived || describeFollowUpDue(dueAt)?.due), [hospitalFollowUps]);
  const caseTaskCount = awaitingOutcomes.length + hospitalTasks.length + followUpTasks.length;
  const closedCases = useMemo(() => {
    const active = new Set(activeCases.map(({ studentId }) => studentId));
    const waiting = new Set(hospitalFollowUps.map(({ referralId }) => referralId));
    return referrals.filter(({ id, status, acceptedByUserId }) => status === "CLOSED" && acceptedByUserId === user?.id && !waiting.has(id))
      .map(({ id, updatedAt, student }) => ({
        referralId: id, studentId: student.id, name: student.name, maskedStudentId: student.studentId || "-", year: student.year,
        closedAt: updatedAt, reopened: active.has(student.id),
      }));
  }, [activeCases, hospitalFollowUps, referrals, user?.id]);

  const filterCaseList = useCallback(
    (items: ActiveCase[]) => {
      const normalized = searchQuery.trim().toLowerCase();
      if (!normalized) {
        return items;
      }

      return items.filter((item) =>
        [item.name, item.maskedStudentId, item.advisorName, item.currentOwnerName || "", item.reason, item.year]
          .join(" ")
          .toLowerCase()
          .includes(normalized)
      );
    },
    [searchQuery]
  );

  const filteredQueueCases = useMemo(() => filterCaseList(queueCases), [filterCaseList, queueCases]);
  const filteredActiveCases = useMemo(() => filterCaseList(activeCases), [activeCases, filterCaseList]);

  // พาลิงก์เมนูเดิมไปยังหน้าที่ทำรายการได้
  const activeView: ActiveView =
    requestedView === "referrals"
      ? "queue"
      : requestedView === "appointments"
        ? "cases"
        : isMentalHealthView(requestedView)
          ? requestedView
          : "dashboard";

  const queueAccountId = activeView !== "consultation-room" && user && hasRole(user, "MENTAL_HEALTH") ? user.id : null;
  const pollConsultationQueue = useCallback(async (signal: AbortSignal) => {
    if (!queueAccountId) return false;
    const { data } = await api.get<{ count: number }>("/api/mental-health/consultation-room/queue-status", { signal });
    if (signal.aborted) return false;
    setConsultationQueue((previous) => previous?.accountId === queueAccountId && previous.count === data.count
      ? previous
      : { accountId: queueAccountId, count: data.count });
    return true;
  }, [queueAccountId]);
  useConsultationPolling(pollConsultationQueue, queueAccountId ? 30_000 : null, true);
  const waitingConsultationCount = consultationQueue?.accountId === queueAccountId ? consultationQueue.count : 0;

  // ดึงคำขอด่วนและคิวใหม่เข้าหน้าหลักเองทุกนาที เว้นช่วงที่กำลังบันทึกรายการ
  const refreshesInBackground = activeView === "dashboard" && initialDashboardReady && !dashboardError
    && !loadingData && !busyReferralId && !busyEmergencyCaseId && !busyAppointmentId && !careEntry;
  useConsultationPolling(loadDashboard, refreshesInBackground ? 60_000 : null);

  const navigateTo = (view: ActiveView, referralId?: string, tab?: CaseTab) => {
    const navigate = () => {
      if (view === "consultation-room") setConsultationQueue(null);
      setIsMobileMenuOpen(false);
      setSearchQuery("");
      const params = new URLSearchParams();
      if (view !== "dashboard") params.set("view", view);
      if (referralId) params.set("referral", referralId);
      if (tab && tab !== "mine") params.set("tab", tab);
      const query = params.toString();
      router.replace(query ? `/mental-health?${query}` : "/mental-health");
      window.requestAnimationFrame(() => {
        mainContentRef.current?.scrollTo({ top: 0, behavior: "auto" });
      });
    };
    if (view !== "consultation-room" && exitGuard.current) exitGuard.current(navigate);
    else navigate();
  };

  const focusReferralId = searchParams.get("referral");
  const requestedTab = searchParams.get("tab");
  const caseTab: CaseTab = CASE_TABS.find(({ id }) => id === requestedTab)?.id ?? "mine";

  /** บอกขั้นต่อไปของเคส: รอรับ รอบันทึกผล วันนัดถัดไป หรือยังไม่มีนัด */
  const getCaseStatusLabel = useCallback(
    (item: MentalHealthCase): string => {
      if (item.status === "PENDING") return item.openedToTeamAt ? "เปิดให้ทีมรับแล้ว" : "รอรับเคส";
      if (awaitingAppointmentsByReferral.has(item.referralId)) return "รอบันทึกผลนัด";
      const next = scheduledAppointmentsByReferral.get(item.referralId);
      return next ? `นัด ${formatAppointmentWhen(next)}` : "ยังไม่มีนัดหมาย";
    },
    [awaitingAppointmentsByReferral, scheduledAppointmentsByReferral]
  );

  /** หาเคสที่ยังดูแลอยู่ของนัด รวมนัดเก่าที่ไม่มีรหัสส่งต่อ */
  const findAppointmentCase = (appointment: MentalHealthAppointment): ActiveCase | undefined =>
    activeCases.find((item) => appointment.referralId
      ? item.referralId === appointment.referralId
      : item.studentId === appointment.studentId);

  const openCareEntry = (item: MentalHealthCase, options: { kind?: CareEntryKind; previous?: CareFollowUp } = {}) => {
    if (item.status === "ACCEPTED") setCareEntry({ item, ...options });
  };

  const openAppointmentModal = (item: MentalHealthCase) => {
    if (item.status !== "ACCEPTED" || scheduledAppointmentsByReferral.has(item.referralId)) return;
    setSelectedCase(item);
    setAppointmentForm(emptyAppointmentModalState(appointmentDay));
    setAppointmentError("");
    setShowAppointmentModal(true);
  };

  /** เปิดฟอร์มเดิมพร้อมข้อมูลนัด เพื่อเลื่อนโดยไม่ต้องยกเลิกแล้วนัดใหม่ */
  const openRescheduleModal = (item: MentalHealthCase, appointment: MentalHealthAppointment) => {
    setSelectedCase(item);
    setMovingAppointment(appointment);
    setAppointmentForm({ date: appointment.date, time: appointment.time, location: appointment.location, note: appointment.note });
    setAppointmentError("");
    setShowAppointmentModal(true);
  };

  const closeAppointmentModal = () => {
    setShowAppointmentModal(false);
    setMovingAppointment(null);
    setSelectedCase(null);
  };

  const handleLogout = () => {
    const leave = async () => {
      await logout();
      router.replace(UNAUTHENTICATED_PATH);
    };
    if (exitGuard.current) {
      exitGuard.current(() => leave().catch(() => {
        setNotice({ tone: "error", message: "ออกจากระบบไม่สำเร็จ กรุณาลองใหม่" });
      }));
      return;
    }
    return leave();
  };

  const executeReferralStatusUpdate = async (
    referralId: string,
    status: DashboardReferral["status"],
    hospital = false,
    closing?: { closedReason: string; advisorMessage?: string },
  ) => {
    if (busyReferralId) {
      return;
    }

    setBusyReferralId(referralId);
    try {
      const response = hospital
        ? await api.post<{ message?: string; declineOnly?: boolean; returnedToQueue?: boolean }>(`/api/mental-health/referrals/${referralId}/hospital-referral`, {})
        : await api.patch<{
        message?: string;
        declineOnly?: boolean;
        returnedToQueue?: boolean;
      }>(`/api/mental-health/referrals/${referralId}/status`, { status, ...closing });
      await loadDashboard();
      if (hospital) {
        setNotice({ tone: "success", message: "ส่งต่อโรงพยาบาลแล้ว", description: "บันทึกผลได้ที่แท็บติดตามโรงพยาบาล" });
        return;
      }
      if (response.data?.returnedToQueue) {
        setNotice({
          tone: "info", message: "เคสยังอยู่ในคิว",
          description: "ไม่มีผู้เชี่ยวชาญคนอื่นรับได้ ระบบแจ้งทีมที่เกี่ยวข้องแล้ว",
        });
        return;
      }
      const declineOnly = Boolean(response.data?.declineOnly);
      // ปิดเคสอาจยกเลิกนัดไปด้วย จึงใช้ข้อความที่เซิร์ฟเวอร์นับจำนวนนัดมาให้
      const closedTitle = response.data?.message ?? "ปิดเคสแล้ว";
      const closedHasAdvisor = referrals.some((item) => item.id === referralId && item.handoverTo.length);
      setNotice({
        tone: "success",
        description:
          status === "ACCEPTED"
            ? "ขั้นต่อไป โทรหานักศึกษาแล้วนัดพบครั้งแรก"
            : status === "CLOSED"
              ? declineOnly
                ? "ผู้เชี่ยวชาญคนอื่นยังรับเคสนี้ได้"
                : closedHasAdvisor ? "นักศึกษากลับไปอยู่ในงานของที่ปรึกษาแล้ว" : undefined
              : undefined,
        message:
          status === "ACCEPTED"
            ? "รับเคสแล้ว"
            : status === "CLOSED"
              ? declineOnly
                ? "นำออกจากคิวของคุณแล้ว"
                : closedTitle
              : "บันทึกแล้ว",
      });
      if (status === "ACCEPTED") {
        navigateTo("cases", referralId);
      }
    } catch (error) {
      await loadDashboard();
      setNotice({
        tone: "error",
        message: getApiErrorMessage(error, "บันทึกสถานะเคสไม่สำเร็จ กรุณาลองใหม่"),
      });
    } finally {
      setBusyReferralId(null);
      setPendingConfirm(null);
      setClosingReferralId(null);
    }
  };

  /** ยืนยันรับช่วง โดยส่งผู้ดูแลที่เห็นบนหน้าจอไปตรวจว่าเคสยังไม่เปลี่ยนมือ */
  const executeTakeOver = async (item: TeamCase) => {
    if (busyReferralId) return;
    setBusyReferralId(item.referralId);
    try {
      await api.post(`/api/mental-health/referrals/${item.referralId}/take-over`, { currentOwnerId: item.ownerId });
      await loadDashboard();
      setNotice({ tone: "success", message: "รับช่วงเคสแล้ว", description: item.studentName });
      if (item.stage === "CARE") navigateTo("cases", item.referralId);
    } catch (error) {
      await loadDashboard();
      setNotice({ tone: "error", message: getApiErrorMessage(error, "รับช่วงเคสไม่สำเร็จ กรุณาลองใหม่") });
    } finally {
      setBusyReferralId(null);
      setPendingConfirm(null);
    }
  };

  const handleUpdateReferral = async (referralId: string, status: DashboardReferral["status"]) => {
    if (busyReferralId) {
      return;
    }

    if (status === "CLOSED") {
      const current = referrals.find((item) => item.id === referralId);
      if (current?.status !== "PENDING") {
        setClosingReferralId(referralId);
        return;
      }
      setPendingConfirm({
        kind: "referral-close",
        referralId,
        title: "ไม่รับเคสนี้",
        description: "ผู้เชี่ยวชาญคนอื่นในทีมยังรับได้ ถ้าไม่มีใครรับ เคสจะกลับเข้าคิวและแจ้งทีมให้ช่วยประสาน",
        confirmLabel: "ไม่รับเคสนี้",
      });
      return;
    }

    await executeReferralStatusUpdate(referralId, status);
  };

  const showEmergency = (id: string, closing = false) => {
    setEmergencyError("");
    setOpenEmergency({ id, closing });
  };

  /** รับเรื่องแล้วเปิดป๊อปอัปให้โทรต่อได้ทันที เบอร์ติดต่อมาหลังเป็นผู้รับเรื่องเท่านั้น */
  const acceptEmergency = async (id: string) => {
    if (busyEmergencyCaseId) return;
    setBusyEmergencyCaseId(id);
    try {
      await api.patch(`/api/mental-health/emergency-cases/${id}/status`, { status: "IN_PROGRESS" });
      if (await loadDashboard()) showEmergency(id);
      else setNotice({ tone: "warning", message: "รับเรื่องแล้ว", description: "แต่โหลดเบอร์ติดต่อไม่สำเร็จ กรุณาโหลดหน้าใหม่" });
    } catch (error) {
      setNotice({ tone: "error", message: getApiErrorMessage(error, "รับเรื่องไม่สำเร็จ กรุณาลองใหม่") });
      // อาจมีคนรับไปก่อน ต้องแสดงรายการล่าสุด
      await loadDashboard();
    } finally {
      setBusyEmergencyCaseId(null);
    }
  };

  const resolveEmergency = async (id: string) => {
    if (busyEmergencyCaseId) return;
    setBusyEmergencyCaseId(id);
    setEmergencyError("");
    try {
      await api.patch(`/api/mental-health/emergency-cases/${id}/status`, { status: "RESOLVED" });
      setOpenEmergency(null);
      await loadDashboard();
      setNotice({ tone: "success", message: "ปิดเรื่องขอความช่วยเหลือด่วนแล้ว" });
    } catch (error) {
      setEmergencyError(getApiErrorMessage(error, "ปิดเรื่องไม่สำเร็จ กรุณาลองใหม่"));
    } finally {
      setBusyEmergencyCaseId(null);
    }
  };

  const emergencyItem = openEmergency ? emergencyCases.find(({ id, detailRestricted }) => id === openEmergency.id && !detailRestricted) : undefined;
  const emergencyStudentCase = emergencyItem && activeCases.find(({ studentId }) => studentId === emergencyItem.student.id);

  const finishCrisisContact = (tone: "success" | "warning", message: string) => {
    setCrisisContact(null);
    void loadDashboard().then(() => setNotice({ tone, message }));
  };

  const closeIntake = () => {
    setIntakeOpen(false);
    setIntakeStudent(null);
  };

  const handleAcknowledgeAlert = async (alertId: string) => {
    try {
      await api.patch(`/api/alerts/${alertId}/acknowledge`);
      await loadDashboard();
      setNotice({
        tone: "success",
        message: "รับทราบการแจ้งเตือนแล้ว",
      });
    } catch (error) {
      setNotice({
        tone: "error",
        message: getApiErrorMessage(error, "รับทราบไม่สำเร็จ กรุณาลองใหม่"),
      });
    }
  };

  /** บันทึกผลนัดที่เลือกและปรับปุ่มของเคสจากสถานะที่เซิร์ฟเวอร์ยืนยัน */
  const executeAppointmentStatusUpdate = async (
    appointmentId: string,
    status: MentalHealthAppointmentOutcome,
    careTarget?: MentalHealthCase
  ) => {
    if (busyAppointmentId) return;
    setBusyAppointmentId(appointmentId);
    try {
      const { data } = await api.patch<{ appointment: MentalHealthAppointment }>(
        `/api/mental-health/appointments/${appointmentId}/status`,
        { status }
      );
      setAppointments((current) => current.map((item) => item.id === appointmentId ? data.appointment : item));
      setNotice({
        tone: "success",
        message:
          status === "COMPLETED"
            ? "บันทึกว่าพบตามนัดแล้ว"
            : status === "NO_SHOW"
              ? "บันทึกว่าไม่มาตามนัดแล้ว"
              : "ยกเลิกนัดหมายแล้ว",
      });
      if (status === "COMPLETED" && careTarget) openCareEntry(careTarget, { kind: "VISIT" });
    } catch (error) {
      await loadDashboard();
      setNotice({
        tone: "error",
        message: getApiErrorMessage(error, "บันทึกผลนัดไม่สำเร็จ กรุณาลองใหม่"),
      });
    } finally {
      setBusyAppointmentId(null);
      setPendingConfirm(null);
    }
  };

  /** บันทึกผลนัด โดยถามยืนยันก่อนเมื่อผลนั้นแจ้งนักศึกษาและแก้กลับไม่ได้ */
  const selectAppointmentOutcome = (
    appointment: MentalHealthAppointment,
    status: MentalHealthAppointmentOutcome,
  ) => {
    if (busyAppointmentId) return;
    if (status === "COMPLETED") {
      void executeAppointmentStatusUpdate(appointment.id, status, findAppointmentCase(appointment));
      return;
    }
    const cancelling = status === "CANCELLED";
    setPendingConfirm({
      kind: "appointment",
      appointmentId: appointment.id,
      status,
      title: cancelling ? "ยกเลิกนัดหมาย" : "บันทึกว่าไม่มาตามนัด",
      description: `นัดของ ${appointment.studentName} ${formatAppointmentWhen(appointment)} ระบบจะแจ้งนักศึกษา และแก้กลับไม่ได้`,
      confirmLabel: cancelling ? "ยืนยันยกเลิกนัด" : "ไม่มาตามนัด",
    });
  };

  const handleCreateAppointment = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (savingAppointment) return;
    const targetCase = activeCases.find((item) => item.referralId === selectedCase?.referralId);
    if (!targetCase || (!movingAppointment && scheduledAppointmentsByReferral.has(targetCase.referralId))) {
      setAppointmentError("สถานะเคสเปลี่ยนแล้ว กรุณาปิดฟอร์มและตรวจสอบนัดในเคส");
      return;
    }

    const parsed = appointmentFormSchema.safeParse(appointmentForm);
    if (!parsed.success) {
      setAppointmentError(parsed.error.issues[0]?.message ?? "กรุณาตรวจสอบข้อมูลนัดหมาย");
      return;
    }

    setAppointmentError("");
    setSavingAppointment(true);
    try {
      const details = { ...parsed.data, note: parsed.data.note || undefined };
      const { data } = movingAppointment
        ? await api.patch<{ appointment: MentalHealthAppointment }>(`/api/mental-health/appointments/${movingAppointment.id}/schedule`, details)
        : await api.post<{ appointment: MentalHealthAppointment }>("/api/mental-health/appointments", {
            referralId: targetCase.referralId, studentId: targetCase.studentId, ...details,
          });

      setAppointments((current) => [data.appointment, ...current.filter(({ id }) => id !== data.appointment.id)]);
      closeAppointmentModal();
      setNotice({
        tone: "success",
        message: movingAppointment ? "เลื่อนนัดแล้ว ระบบแจ้งนักศึกษาให้แล้ว" : "นัดหมายแล้ว ระบบแจ้งนักศึกษาให้แล้ว",
      });
    } catch (error) {
      setAppointmentError(getApiErrorMessage(error, movingAppointment ? "เลื่อนนัดไม่สำเร็จ" : "นัดหมายไม่สำเร็จ กรุณาลองใหม่"));
    } finally {
      setSavingAppointment(false);
    }
  };

  if (loading) {
    return <PageLoader />;
  }

  if (!user || !hasRole(user, "MENTAL_HEALTH")) {
    return null;
  }

  const navSections = (
    <>
      <StaffSidebarSection title="งานหลัก">
        <StaffSidebarNavButton
          active={activeView === "dashboard"}
          icon={<LayoutDashboard size={20} />}
          label="งานวันนี้"
          onClick={() => navigateTo("dashboard")}
        />
      </StaffSidebarSection>

      <StaffSidebarSection title="งานเคส">
        <StaffSidebarNavButton
          active={activeView === "queue"}
          badge={pendingReferrals.length || undefined}
          icon={<ArrowRightLeft size={20} />}
          label="คิวรอรับเคส"
          onClick={() => navigateTo("queue")}
        />
        <StaffSidebarNavButton
          active={activeView === "cases"}
          badge={caseTaskCount || undefined}
          icon={<Users size={20} />}
          label="เคสที่ดูแล"
          onClick={() => navigateTo("cases")}
        />
        <StaffSidebarNavButton
          active={activeView === "consultation-room"}
          icon={<MessageSquare size={20} />}
          badge={waitingConsultationCount || undefined}
          label="ห้องสนทนา"
          onClick={() => navigateTo("consultation-room")}
        />
      </StaffSidebarSection>
    </>
  );

  return (
    <div className="min-h-screen bg-[#F4F7FB] text-slate-800">
      <RoleToast
        description={notice?.description}
        open={Boolean(notice)}
        onClose={() => setNotice(null)}
        title={notice?.message ?? ""}
        tone={notice?.tone || "success"}
      />

      <ConfirmDialog
        open={Boolean(pendingConfirm)}
        loading={
          pendingConfirm?.kind === "referral-close" || pendingConfirm?.kind === "hospital-referral"
            ? busyReferralId === pendingConfirm.referralId
            : pendingConfirm?.kind === "take-over"
            ? busyReferralId === pendingConfirm.item.referralId
            : pendingConfirm?.kind === "appointment" && busyAppointmentId === pendingConfirm.appointmentId
        }
        tone={pendingConfirm?.kind === "take-over" ? "primary" : "danger"}
        title={pendingConfirm?.title || ""}
        description={pendingConfirm?.description || ""}
        confirmLabel={pendingConfirm?.confirmLabel || "ยืนยัน"}
        cancelLabel={pendingConfirm?.kind === "appointment" ? "กลับ" : "ยกเลิก"}
        focusCancel={pendingConfirm?.kind === "appointment"}
        onCancel={() => {
          if (!busyReferralId && !busyAppointmentId) {
            setPendingConfirm(null);
          }
        }}
        onConfirm={() => {
          if (!pendingConfirm) {
            return;
          }
          if ("referralId" in pendingConfirm) {
            void executeReferralStatusUpdate(pendingConfirm.referralId, "CLOSED", pendingConfirm.kind === "hospital-referral");
            return;
          }
          if (pendingConfirm.kind === "take-over") {
            void executeTakeOver(pendingConfirm.item);
            return;
          }
          void executeAppointmentStatusUpdate(pendingConfirm.appointmentId, pendingConfirm.status);
        }}
      />

      <div className="flex min-h-screen">
        <StaffSidebar
          brandHref="/"
          mobileOpen={isMobileMenuOpen}
          onMobileOpenChange={setIsMobileMenuOpen}
          onLogout={handleLogout}
        >
          {navSections}
        </StaffSidebar>

        <div className={`flex min-w-0 flex-1 flex-col ${roomLayout.canvas}`}>
          <StaffTopBar mobileMenuOpen={isMobileMenuOpen} onOpenMenu={() => setIsMobileMenuOpen(true)} profile={{ active: profileView, onOpen: () => navigateTo("profile") }} />

          <main
            ref={mainContentRef}
            className="flex-1 overflow-y-scroll p-4 sm:p-6 lg:p-8"
            style={{ scrollbarGutter: "stable" }}
          >
            <div className="mx-auto max-w-7xl">
              {profileView ? <AccountProfileSettings /> : null}
              {!profileView && waitingConsultationCount > 0 ? (
                <div className="ui-split-row mb-5 flex flex-col gap-3 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-900" role="status">
                    <MessageSquare className="size-4 shrink-0 text-[#0057a8]" aria-hidden="true" />
                    มีนักศึกษากำลังรอคุยกับผู้เชี่ยวชาญ
                  </div>
                  <button type="button" className={UI_BUTTON_SECONDARY} onClick={() => navigateTo("consultation-room")}>
                    ไปที่ห้องสนทนา
                  </button>
                </div>
              ) : null}
              {!profileView && dashboardError && !loadingData && activeView !== "consultation-room" ? (
                <div className="mb-6 flex flex-col items-center justify-center gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-6 py-10 text-center">
                  <p className="text-sm font-medium text-rose-800">โหลดข้อมูลไม่สำเร็จ กรุณาลองใหม่</p>
                  <button
                    type="button"
                    onClick={() => void loadDashboard()}
                    className="inline-flex items-center gap-2 rounded-full bg-rose-700 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-800"
                  >
                    ลองโหลดอีกครั้ง
                  </button>
                </div>
              ) : null}

              {activeView === "consultation-room" ? <OpenConsultationWorkspace key={user.id} audience="SPECIALIST" exitGuardRef={exitGuard} /> : null}

              {!profileView && activeView !== "consultation-room" && !initialDashboardReady && (
                <InlineLoader variant={activeView === "dashboard" ? "dashboard" : "table"} label="กำลังโหลดข้อมูลทีมสุขภาพจิต" />
              )}
              {initialDashboardReady && activeView === "dashboard" ? (
                <DashboardView
                  dueFollowUps={followUpTasks}
                  unattendedCaseCount={teamCases.filter(({ ownerAvailable }) => !ownerAvailable).length}
                  hospitalFollowUps={hospitalTasks}
                  onRecordHospital={setHospitalTarget}
                  alerts={alerts}
                  crisisSignals={crisisSignals}
                  urgentScreenings={urgentScreenings}
                  onRecordScreeningContact={setScreeningContact}
                  onOpenScreeningCase={({ student }) => setIntakeStudent({ id: student.id, name: student.name, origin: "SCREENING" })}
                  onRecordCrisisContact={setCrisisContact}
                  busyEmergencyCaseId={busyEmergencyCaseId}
                  emergencyCases={emergencyCases}
                  formatThaiDate={formatThaiDate}
                  formatThaiDateTime={formatThaiDateTime}
                  getAppointmentReferralId={(appointment) => findAppointmentCase(appointment)?.referralId}
                  getRiskClasses={getRiskClasses}
                  handleAcknowledgeAlert={handleAcknowledgeAlert}
                  onNoticesRead={() => void loadDashboard()}
                  navigateTo={navigateTo}
                  onAcceptEmergency={(id) => void acceptEmergency(id)}
                  onOpenEmergency={showEmergency}
                  pendingReferrals={pendingReferrals}
                  weekAppointments={upcomingWeek(appointments, appointmentDay)}
                  awaitingAppointments={awaitingOutcomes}
                  onUpdateAppointmentStatus={selectAppointmentOutcome}
                  today={appointmentDay}
                  updatingAppointment={Boolean(busyAppointmentId)}
                />
              ) : null}

              {initialDashboardReady && activeView === "queue" ? (
                <CasesView
                  busyReferralId={busyReferralId}
                  filteredActiveCases={filteredQueueCases}
                  formatQueueWait={formatQueueWait}
                  formatThaiDate={formatThaiDate}
                  formatThaiDateTime={formatThaiDateTime}
                  getCaseStatusLabel={getCaseStatusLabel}
                  getRiskClasses={getRiskClasses}
                  initialReferralId={focusReferralId}
                  mode="queue"
                  onAcceptCase={(referralId) => void handleUpdateReferral(referralId, "ACCEPTED")}
                  onCloseCase={(referralId) => void handleUpdateReferral(referralId, "CLOSED")}
                  onRecordCare={openCareEntry}
                  openAppointmentModal={openAppointmentModal}
                  onUpdateAppointmentStatus={selectAppointmentOutcome}
                  awaitingAppointmentsByReferral={awaitingAppointmentsByReferral}
                  today={appointmentDay}
                  scheduledAppointmentsByReferral={scheduledAppointmentsByReferral}
                  updatingAppointment={Boolean(busyAppointmentId)}
                  searchQuery={searchQuery}
                  setSearchQuery={setSearchQuery}
                />
              ) : null}

              {initialDashboardReady && activeView === "cases" ? (
                <CasesView
                  busyReferralId={busyReferralId}
                  filteredActiveCases={filteredActiveCases}
                  formatQueueWait={formatQueueWait}
                  formatThaiDate={formatThaiDate}
                  formatThaiDateTime={formatThaiDateTime}
                  getCaseStatusLabel={getCaseStatusLabel}
                  getRiskClasses={getRiskClasses}
                  initialReferralId={focusReferralId}
                  mode="cases"
                  action={<button type="button" className={`${UI_BUTTON_PRIMARY} shrink-0 whitespace-nowrap`} onClick={() => setIntakeOpen(true)}>เปิดเคสใหม่</button>}
                  tabs={
                    <div className="flex flex-wrap gap-2" role="tablist" aria-label="กลุ่มเคส">
                      {CASE_TABS.map(({ id, label }) => (
                        <FilterSummaryChip
                          key={id} label={label} selected={caseTab === id} onClick={() => navigateTo("cases", undefined, id)}
                          value={{ mine: activeCases, hospital: hospitalFollowUps, team: teamCases, closed: closedCases }[id].length}
                        />
                      ))}
                    </div>
                  }
                  content={caseTab === "hospital" ? (
                    <HospitalFollowUps items={hospitalFollowUps} formatThaiDate={formatThaiDate} onRecord={setHospitalTarget} />
                  ) : caseTab === "team" ? (
                    <TeamCases
                      items={teamCases}
                      busy={Boolean(busyReferralId)}
                      formatThaiDate={formatThaiDate}
                      onTakeOver={(item) => setPendingConfirm({
                        kind: "take-over",
                        item,
                        title: `รับช่วงดูแล ${item.studentName}`,
                        description: item.stage === "CARE"
                          ? "คุณจะเห็นประวัติและเป็นผู้ดูแลเคสนี้แทน นัดเดิมที่ยังไม่ถึงจะถูกยกเลิก และระบบจะแจ้งผู้เกี่ยวข้อง"
                          : "คุณจะเป็นผู้ติดตามผลจากโรงพยาบาลแทน และระบบจะแจ้งผู้เกี่ยวข้อง",
                        confirmLabel: "รับช่วงเคส",
                      })}
                    />
                  ) : caseTab === "closed" ? (
                    <ClosedCases items={closedCases} formatThaiDate={formatThaiDate} onReopen={({ studentId, name }) => setIntakeStudent({ id: studentId, name })} />
                  ) : null}
                  onReschedule={openRescheduleModal}
                  careRevision={careRevision}
                  onReferHospital={(referralId) => setPendingConfirm({
                    kind: "hospital-referral", referralId,
                    title: "ส่งต่อโรงพยาบาลและปิดเคส",
                    description: "ระบบจะปิดเคส ยกเลิกนัดที่ยังไม่ถึง และแจ้งอาจารย์ผู้ส่งต่อ คุณยังเป็นผู้ติดตามจนกว่าจะกดยุติ บันทึกผลได้ที่แท็บติดตามโรงพยาบาล",
                    confirmLabel: "บันทึกการส่งต่อ",
                  })}
                  onAcceptCase={(referralId) => void handleUpdateReferral(referralId, "ACCEPTED")}
                  onCloseCase={(referralId) => void handleUpdateReferral(referralId, "CLOSED")}
                  onRecordCare={openCareEntry}
                  openAppointmentModal={openAppointmentModal}
                  onUpdateAppointmentStatus={selectAppointmentOutcome}
                  awaitingAppointmentsByReferral={awaitingAppointmentsByReferral}
                  today={appointmentDay}
                  scheduledAppointmentsByReferral={scheduledAppointmentsByReferral}
                  updatingAppointment={Boolean(busyAppointmentId)}
                  searchQuery={searchQuery}
                  setSearchQuery={setSearchQuery}
                />
              ) : null}

              {initialDashboardReady && !profileView && loadingData && activeView !== "consultation-room" && <LoadingStatus />}
            </div>
          </main>
        </div>
      </div>

      {closingReferralId ? (
        <CloseCaseDialog
          studentName={referrals.find(({ id }) => id === closingReferralId)?.student.name}
          careLevel={referrals.find(({ id }) => id === closingReferralId)?.careLevel}
          busy={busyReferralId === closingReferralId}
          onClose={() => setClosingReferralId(null)}
          handoverTo={referrals.find(({ id }) => id === closingReferralId)?.handoverTo ?? []}
          onConfirm={(closedReason, advisorMessage) => void executeReferralStatusUpdate(
            closingReferralId, "CLOSED", false, { closedReason, ...(advisorMessage ? { advisorMessage } : {}) },
          )}
        />
      ) : null}

      {emergencyItem ? (
        <EmergencyCaseDialog
          key={emergencyItem.id} item={emergencyItem} openedAt={formatThaiDateTime(emergencyItem.openedAt)} initialConfirm={openEmergency?.closing}
          hasCase={Boolean(emergencyStudentCase)} busy={busyEmergencyCaseId === emergencyItem.id} error={emergencyError}
          onClose={() => setOpenEmergency(null)}
          onResolve={() => void resolveEmergency(emergencyItem.id)}
          onOpenCase={() => {
            setOpenEmergency(null);
            if (emergencyStudentCase) navigateTo("cases", emergencyStudentCase.referralId);
            else setIntakeStudent({
              id: emergencyItem.student.id, name: emergencyItem.student.name, origin: "EMERGENCY",
              reason: stripSeedMarkers(emergencyItem.summary) || emergencyItem.summary || undefined,
            });
          }}
        />
      ) : null}

      {crisisContact ? (
        <CrisisContactDialog
          studentId={crisisContact.student.id}
          studentName={crisisContact.student.name}
          detail={crisisCountText(crisisContact, formatThaiDateTime)}
          lastDetectedAt={crisisContact.lastDetectedAt}
          escalate={crisisContact.hasOpenCase ? undefined : {
            label: "เปิดเคส",
            hint: "รับดูแลต่อเอง ปิดเรื่องนี้แล้วติดตามในเคส",
            onSelect: () => {
              setIntakeStudent({ id: crisisContact.student.id, name: crisisContact.student.name, origin: "AI_CHAT" });
              setCrisisContact(null);
            },
          }}
          onClose={() => setCrisisContact(null)}
          onSaved={(message) => finishCrisisContact("success", message)}
          onStale={(message) => finishCrisisContact("warning", message)}
        />
      ) : null}

      {screeningContact ? (
        <ScreeningFollowUpDialog
          title="บันทึกการติดต่อ"
          basePath="/api/mental-health/screening-reviews"
          item={{ responseId: screeningContact.responseId, studentName: screeningContact.student.name }}
          onClose={() => setScreeningContact(null)}
          onSaved={(message) => {
            setScreeningContact(null);
            void loadDashboard().then(() => setNotice({ tone: "success", message }));
          }}
        />
      ) : null}

      {intakeOpen || intakeStudent ? (
        <CaseIntakeDialog
          source={{ kind: "specialist", studentId: intakeStudent?.id, origin: intakeStudent?.origin }}
          studentName={intakeStudent?.name}
          initialReason={intakeStudent?.reason}
          onClose={closeIntake}
          onCreated={({ referralId }) => {
            closeIntake();
            void loadDashboard().then((ok) => {
              if (!ok) return;
              navigateTo("cases", referralId);
              setNotice({ tone: "success", message: "เปิดเคสแล้ว" });
            });
          }}
        />
      ) : null}

      {hospitalTarget ? (
        <HospitalOutcomeDialog
          item={hospitalTarget}
          onClose={() => setHospitalTarget(null)}
          onSaved={() => {
            setHospitalTarget(null);
            void loadDashboard().then((ok) => {
              if (ok) setNotice({ tone: "success", message: "บันทึกการติดตามแล้ว" });
            });
          }}
        />
      ) : null}

      {careEntry ? (
        <CareEntryDialog
          key={careEntry.item.referralId} item={careEntry.item} today={appointmentDay} initialKind={careEntry.kind} previous={careEntry.previous}
          onClose={() => setCareEntry(null)}
          onSaved={async () => {
            setCareRevision((value) => value + 1);
            await loadDashboard();
            setNotice({ tone: "success", message: "บันทึกการดูแลแล้ว" });
          }}
        />
      ) : null}

      {showAppointmentModal && selectedCase ? (
        <AppDialogShell
          labelledBy="mh-appointment-title"
          onEscape={savingAppointment ? undefined : closeAppointmentModal}
          panelClassName="max-w-3xl"
        >
          <AppDialogHeader
            titleId="mh-appointment-title"
            title={movingAppointment ? "เลื่อนนัด" : "นัดหมาย"}
            subtitle={selectedCase.name}
            onClose={closeAppointmentModal}
            busy={savingAppointment}
          />

          <form onSubmit={handleCreateAppointment} className="flex min-h-0 flex-1 flex-col">
            <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-6">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1">
                  <label htmlFor="appointment-date" className="text-sm font-bold text-slate-700">วันที่</label>
                  <input id="appointment-date"
                    type="date"
                    min={appointmentDay}
                    value={appointmentForm.date}
                    onChange={(event) => setAppointmentForm((current) => ({ ...current, date: event.target.value }))}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm outline-none focus:ring-2 focus:ring-blue-500"
                    required
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="appointment-time" className="text-sm font-bold text-slate-700">เวลา</label>
                  <input id="appointment-time"
                    type="time"
                    value={appointmentForm.time}
                    onChange={(event) => setAppointmentForm((current) => ({ ...current, time: event.target.value }))}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm outline-none focus:ring-2 focus:ring-blue-500"
                    required
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label htmlFor="appointment-location" className="text-sm font-bold text-slate-700">สถานที่หรือลิงก์นัด</label>
                {selectedCase.preferredChannel ? (
                  <p className="text-sm text-slate-600">รูปแบบที่นักศึกษาขอ · {resolvePreferredChannelLabel(selectedCase.preferredChannel)}</p>
                ) : null}
                <input id="appointment-location"
                  type="text"
                  value={appointmentForm.location}
                  onChange={(event) => setAppointmentForm((current) => ({ ...current, location: event.target.value }))}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm outline-none focus:ring-2 focus:ring-blue-500"
                  placeholder={selectedCase.preferredChannel ? scheduleLocationPlaceholder(selectedCase.preferredChannel) : "เช่น ห้อง 9525 หรือลิงก์ประชุม HTTPS"}
                  required
                  maxLength={2048}
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="appointment-note" className="text-sm font-bold text-slate-700">ข้อความถึงนักศึกษา (ไม่บังคับ)</label>
                <textarea id="appointment-note"
                  rows={3}
                  maxLength={1200}
                  value={appointmentForm.note}
                  onChange={(event) => setAppointmentForm((current) => ({ ...current, note: event.target.value }))}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm outline-none focus:ring-2 focus:ring-blue-500"
                  placeholder="เช่น สิ่งที่ควรเตรียมมา"
                />
              </div>

            </div>

            {appointmentError ? (
              <div className="shrink-0 px-6 pb-3"><InlineAlert>{appointmentError}</InlineAlert></div>
            ) : null}
            <div className="flex flex-col-reverse justify-center gap-3 border-t border-slate-100 bg-slate-50 p-6 sm:flex-row">
              <button
                type="button"
                onClick={closeAppointmentModal}
                disabled={savingAppointment}
                className={UI_DIALOG_CANCEL}
              >
                ยกเลิก
              </button>
              <button
                type="submit"
                disabled={savingAppointment}
                className={UI_DIALOG_PRIMARY}
              >
                <ConfirmSubmitLabel busy={savingAppointment}>บันทึกนัด</ConfirmSubmitLabel>
              </button>
            </div>
          </form>
        </AppDialogShell>
      ) : null}
    </div>
  );
}

export default function MentalHealthDashboardPage() {
  return (
    <Suspense fallback={<PageLoader />}>
      <MentalHealthDashboardContent />
    </Suspense>
  );
}
