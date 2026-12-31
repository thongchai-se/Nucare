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
import { crisisCountText } from "@/lib/crisis-contact";
import { CloseCaseDialog } from "@/components/mental-health/close-case-dialog";
import { useAuth } from "@/context/auth.context";
import { formatAppointmentWhen, getAppointmentsByReferral } from "@/components/mental-health/case-appointments";
import { AppointmentRow, CasesView } from "@/components/mental-health/cases-view";
import { DashboardView } from "@/components/mental-health/dashboard-view";
import { OpenConsultationWorkspace } from "@/components/open-consultation-workspace";
import roomLayout from "@/components/student/chat-room-layout.module.css";
import type {
  CrisisSignal,
  MentalHealthAlert,
  MentalHealthAppointment,
  MentalHealthAppointmentOutcome,
  MentalHealthCase,
  MentalHealthEmergencyCase,
} from "@/components/mental-health/types";
import { RoleToast } from "@/components/role-toast";
import { resolveActionToastPresentation } from "@/lib/expandable-toast";
import { StaffSidebar } from "@/components/staff-sidebar";
import { StaffSidebarGuideLink, StaffSidebarNavButton } from "@/components/staff-sidebar-nav-item";
import { AccountProfileSettings } from "@/components/account-profile-settings";
import { StaffSidebarSection } from "@/components/staff-sidebar-section";
import { StaffTopBar } from "@/components/staff-top-bar";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { InlineAlert } from "@/components/ui/inline-alert";
import { ConfirmSubmitLabel } from "@/components/ui/confirm-submit-label";
import { AppDialogHeader, AppDialogShell } from "@/components/ui/app-dialog-shell";
import api from "@/lib/axios";
import { getApiErrorMessage } from "@/lib/api-error";
import { describeFollowUpDue, type CareLevel } from "@/lib/care-level";
import { CARE_ACTIVITY_LABELS, CARE_PROGRESS_LABELS, type CareActivityType, type CareProgress } from "@/lib/care-record";
import { useSiteSettings } from "@/context/site-settings.context";
import { formatMhCareNotePayload } from "@/lib/clinical-note-display";
import { formatQueueWait } from "@/lib/format-queue-wait";
import { getRoleHomePath, hasRole } from "@/lib/roles";
import { HospitalFollowUps, HospitalOutcomeDialog, TeamCases } from "@/components/mental-health/team-cases";
import type { HospitalFollowUp, TeamCase } from "@/components/mental-health/types";
import { resolvePreferredChannelLabel, scheduleLocationPlaceholder, type StudentRequestChannel } from "@/lib/student-dashboard";
import { UNAUTHENTICATED_PATH } from "@/lib/auth-routes";
import {
  UI_BUTTON_PRIMARY, UI_BUTTON_SECONDARY, UI_CHOICE_CHIP, UI_CHOICE_CHIP_PRIMARY, UI_CHOICE_CHIP_SELECTED, UI_CHOICE_CHIP_UNSELECTED,
  UI_DIALOG_CANCEL, UI_DIALOG_PRIMARY,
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
  hasAdvisor?: boolean;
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

type CareModalState = {
  sessionDate: string;
  activityType: CareActivityType;
  progress: CareProgress | "";
  subjective: string;
  objective: string;
  assessment: string;
  plan: string;
  confidentialNotes: string;
};

const appointmentFormSchema = z.strictObject({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "กรุณาระบุวันที่นัด"),
  time: z.string().regex(/^\d{2}:\d{2}$/, "กรุณาระบุเวลานัด"),
  location: z.string().trim().min(1, "กรุณาระบุสถานที่หรือลิงก์นัด").max(2048, "สถานที่หรือลิงก์นัดต้องไม่เกิน 2,048 ตัวอักษร"),
  note: z.string().trim().max(1200, "หมายเหตุต้องไม่เกิน 1,200 ตัวอักษร"),
});

type AppointmentModalState = z.input<typeof appointmentFormSchema>;

type Notice = {
  tone: "success" | "error" | "info";
  message: string;
  title?: string;
  description?: string;
} | null;

const emptyCareModalState = (sessionDate = ""): CareModalState => ({
  sessionDate,
  activityType: "COUNSELING",
  progress: "",
  subjective: "",
  objective: "",
  assessment: "",
  plan: "",
  confidentialNotes: "",
});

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
  const { settings } = useSiteSettings();
  const mainContentRef = useRef<HTMLElement | null>(null);
  const [closingReferralId, setClosingReferralId] = useState<string | null>(null);
  const [intakeOpen, setIntakeOpen] = useState(false);
  const [intakeStudent, setIntakeStudent] = useState<CrisisSignal["student"] | null>(null);
  const [crisisContact, setCrisisContact] = useState<CrisisSignal | null>(null);
  const [crisisSignals, setCrisisSignals] = useState<CrisisSignal[]>([]);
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
  const [notice, setNotice] = useState<Notice>(null);
  const [showCareModal, setShowCareModal] = useState(false);
  const [showAppointmentModal, setShowAppointmentModal] = useState(false);
  const [selectedCase, setSelectedCase] = useState<MentalHealthCase | null>(null);
  const [careForm, setCareForm] = useState<CareModalState>(() => emptyCareModalState());
  const [savingCare, setSavingCare] = useState(false);
  const [careError, setCareError] = useState("");
  const [confirmDiscardCare, setConfirmDiscardCare] = useState(false);
  const careSubmitting = useRef(false);
  const dashboardRequest = useRef(0);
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
        kind: "emergency";
        caseId: string;
        status: MentalHealthEmergencyCase["status"];
        title: string;
        description: string;
        confirmLabel: string;
        tone: "danger" | "primary";
      }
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
      }>("/api/mental-health/dashboard", { signal: background });
      if (request !== dashboardRequest.current || background?.aborted) return true;

      setReferrals(response.data.referrals);
      setAlerts(response.data.alerts);
      setEmergencyCases(response.data.emergencyCases ?? []);
      setTeamCases(response.data.teamCases ?? []);
      setHospitalFollowUps(response.data.hospitalFollowUps ?? []);
      setCrisisSignals(response.data.crisisSignals ?? []);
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
        message: getApiErrorMessage(error, "ไม่สามารถโหลดข้อมูลของทีมนักจิตได้"),
      });
      return false;
    } finally {
      if (!background) {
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
  const caseTaskCount = awaitingOutcomes.length + hospitalFollowUps.length +
    dueFollowUps.filter(({ referralId }) => !awaitingAppointmentsByReferral.has(referralId)).length;

  const todayAppointments = useMemo(
    () =>
      appointments
        .filter((item) => item.status === "SCHEDULED" && item.date === appointmentDay)
        .sort((left, right) => left.time.localeCompare(right.time)),
    [appointmentDay, appointments]
  );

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
    && !loadingData && !busyReferralId && !busyEmergencyCaseId && !busyAppointmentId && !savingCare;
  useConsultationPolling(loadDashboard, refreshesInBackground ? 60_000 : null);

  const navigateTo = (view: ActiveView, referralId?: string) => {
    const navigate = () => {
      if (view === "consultation-room") setConsultationQueue(null);
      setIsMobileMenuOpen(false);
      setSearchQuery("");
      const params = new URLSearchParams();
      if (view !== "dashboard") params.set("view", view);
      if (referralId) params.set("referral", referralId);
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

  const openCareModal = (item: MentalHealthCase) => {
    if (item.status !== "ACCEPTED") {
      setNotice({
        tone: "info",
        message: "รับเคสก่อน จึงจะบันทึกหลังพบได้",
      });
      return;
    }
    setSelectedCase(item);
    setCareForm(emptyCareModalState(appointmentDay));
    setCareError("");
    setShowCareModal(true);
  };

  const openAppointmentModal = (item: MentalHealthCase) => {
    if (item.status !== "ACCEPTED" || scheduledAppointmentsByReferral.has(item.referralId)) return;
    setSelectedCase(item);
    setAppointmentForm(emptyAppointmentModalState(appointmentDay));
    setAppointmentError("");
    setShowAppointmentModal(true);
  };

  const closeCareModal = () => {
    setConfirmDiscardCare(false);
    setShowCareModal(false);
    setSelectedCase(null);
    setCareForm(emptyCareModalState());
  };

  /** ปิดแบบบันทึก โดยถามก่อนหากมีข้อความที่ยังไม่บันทึก */
  const requestCloseCareModal = () => {
    if (savingCare) return;
    const { subjective, objective, assessment, plan, confidentialNotes } = careForm;
    if ([subjective, objective, assessment, plan, confidentialNotes].some((value) => value.trim())) {
      setConfirmDiscardCare(true);
      return;
    }
    closeCareModal();
  };

  const closeAppointmentModal = () => {
    setShowAppointmentModal(false);
    setSelectedCase(null);
  };

  const handleLogout = () => {
    const leave = async () => {
      await logout();
      router.replace(UNAUTHENTICATED_PATH);
    };
    if (exitGuard.current) {
      exitGuard.current(() => leave().catch(() => {
        setNotice({ tone: "error", title: "ออกจากระบบไม่สำเร็จ", message: "กรุณาลองอีกครั้ง" });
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
        const message = "ส่งต่อโรงพยาบาลแล้ว";
        setNotice({ tone: "success", title: message, message, description: "กลับมาบันทึกผลได้ที่เคสที่ดูแล" });
        return;
      }
      if (response.data?.returnedToQueue) {
        const message = "เคสยังอยู่ในคิว";
        setNotice({
          tone: "info", title: message, message,
          description: "ไม่มีผู้เชี่ยวชาญท่านอื่นรับได้ แจ้งทีมที่เกี่ยวข้องให้ช่วยประสานแล้ว",
        });
        return;
      }
      const declineOnly = Boolean(response.data?.declineOnly);
      // ปิดเคสอาจยกเลิกนัดไปด้วย จึงใช้ข้อความที่เซิร์ฟเวอร์นับจำนวนนัดมาให้
      const closedTitle = response.data?.message ?? "ปิดเคสแล้ว";
      const closedHasAdvisor = referrals.some((item) => item.id === referralId && item.hasAdvisor && !item.openedBySelf);
      setNotice({
        tone: "success",
        title:
          status === "ACCEPTED"
            ? "รับเคสสำเร็จ"
            : status === "CLOSED"
              ? declineOnly
                ? "นำออกจากคิวของคุณแล้ว"
                : closedTitle
              : "บันทึกแล้ว",
        description:
          status === "ACCEPTED"
            ? "นัดหมายครั้งแรกได้จากเคสนี้"
            : status === "CLOSED"
              ? declineOnly
                ? "รอผู้เชี่ยวชาญท่านอื่น"
                : closedHasAdvisor ? "ที่ปรึกษาได้รับการแจ้งแล้ว" : undefined
              : undefined,
        message:
          status === "ACCEPTED"
            ? "รับเคสสำเร็จ"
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
        message: getApiErrorMessage(error, "ไม่สามารถบันทึกสถานะเคสได้"),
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
      setNotice({ tone: "success", title: "รับช่วงเคสแล้ว", message: "รับช่วงเคสแล้ว", description: item.studentName });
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

  const executeEmergencyCaseUpdate = async (
    caseId: string,
    status: MentalHealthEmergencyCase["status"]
  ) => {
    if (busyEmergencyCaseId) {
      return;
    }

    setBusyEmergencyCaseId(caseId);
    try {
      await api.patch(`/api/mental-health/emergency-cases/${caseId}/status`, { status });
      await loadDashboard();
      setNotice({
        tone: "success",
        message: status === "RESOLVED" ? "ปิดเรื่องขอความช่วยเหลือด่วนแล้ว" : "รับเรื่องแล้ว",
      });
    } catch (error) {
      setNotice({
        tone: "error",
        message: getApiErrorMessage(error, "ไม่สามารถบันทึกคำขอช่วยเหลือด่วนได้"),
      });
    } finally {
      setBusyEmergencyCaseId(null);
      setPendingConfirm(null);
    }
  };

  const handleUpdateEmergencyCase = async (
    caseId: string,
    status: MentalHealthEmergencyCase["status"]
  ) => {
    if (busyEmergencyCaseId) {
      return;
    }

    const resolving = status === "RESOLVED";
    setPendingConfirm({
      kind: "emergency",
      caseId,
      status,
      title: resolving ? "ปิดเรื่องขอความช่วยเหลือด่วน" : "รับเรื่องขอความช่วยเหลือด่วน",
      description: resolving
        ? "ใช้เมื่อช่วยเหลือแล้ว เรื่องจะออกจากรายการและระบบจะแจ้งนักศึกษา"
        : "คุณจะเป็นผู้ดูแลเรื่องนี้ เห็นรายละเอียดและเบอร์ติดต่อ และระบบจะแจ้งนักศึกษา",
      confirmLabel: resolving ? "ปิดเรื่อง" : "รับเรื่อง",
      tone: resolving ? "danger" : "primary",
    });
  };

  const finishCrisisContact = (tone: "success" | "error", message: string) => {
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
        message: getApiErrorMessage(error, "ไม่สามารถรับทราบการแจ้งเตือนได้"),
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
      if (status === "COMPLETED" && careTarget) openCareModal(careTarget);
    } catch (error) {
      await loadDashboard();
      setNotice({
        tone: "error",
        message: getApiErrorMessage(error, "ไม่สามารถบันทึกสถานะนัดหมายได้"),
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

  const handleSubmitCareRecord = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedCase || careSubmitting.current) {
      return;
    }

    // กันกดส่งซ้ำก่อนปุ่มถูกปิด ซึ่งจะได้บันทึกซ้ำสองรายการ
    careSubmitting.current = true;
    setCareError("");
    setSavingCare(true);
    try {
      const note = formatMhCareNotePayload({
        subjective: careForm.subjective,
        objective: careForm.objective,
        assessment: careForm.assessment,
        plan: careForm.plan,
      });
      await api.post("/api/mental-health/care-records", {
        studentId: selectedCase.studentId,
        referralId: selectedCase.referralId,
        sessionDate: careForm.sessionDate,
        activityType: careForm.activityType,
        progress: careForm.progress || undefined,
        summary: note.summary,
        interventionPlan: note.interventionPlan,
        confidentialNotes: careForm.confidentialNotes.trim() || undefined,
      });

      closeCareModal();
      await loadDashboard();
      setNotice({
        tone: "success",
        message: "บันทึกหลังพบแล้ว",
      });
    } catch (error) {
      setCareError(getApiErrorMessage(error, "บันทึกไม่สำเร็จ ข้อความยังอยู่ครบ กรุณาลองอีกครั้ง"));
    } finally {
      careSubmitting.current = false;
      setSavingCare(false);
    }
  };

  const handleCreateAppointment = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (savingAppointment) return;
    const targetCase = activeCases.find((item) => item.referralId === selectedCase?.referralId);
    if (!targetCase || scheduledAppointmentsByReferral.has(targetCase.referralId)) {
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
      const { data } = await api.post<{ appointment: MentalHealthAppointment }>("/api/mental-health/appointments", {
        referralId: targetCase.referralId,
        studentId: targetCase.studentId,
        ...parsed.data,
        note: parsed.data.note || undefined,
      });

      setAppointments((current) => [data.appointment, ...current]);
      closeAppointmentModal();
      setNotice({
        tone: "success",
        message: "นัดหมายแล้ว",
      });
    } catch (error) {
      setAppointmentError(getApiErrorMessage(error, "ไม่สามารถนัดหมายได้"));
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
          label="หน้าหลัก"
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
        <StaffSidebarGuideLink url={settings.mentalHealthGuideUrl} />
      </StaffSidebarSection>
    </>
  );

  const noticeToast = notice
    ? resolveActionToastPresentation({
        message: notice.message,
        title: notice.title,
        description: notice.description,
        tone: notice.tone,
        errorTitle: "ทำไม่สำเร็จ",
      })
    : null;

  return (
    <div className="min-h-screen bg-[#F4F7FB] text-slate-800">
      <RoleToast
        description={noticeToast?.description}
        open={Boolean(notice)}
        onClose={() => setNotice(null)}
        title={noticeToast?.title || ""}
        tone={notice?.tone || "success"}
      />

      <ConfirmDialog
        open={Boolean(pendingConfirm)}
        loading={
          pendingConfirm?.kind === "referral-close" || pendingConfirm?.kind === "hospital-referral"
            ? busyReferralId === pendingConfirm.referralId
            : pendingConfirm?.kind === "take-over"
            ? busyReferralId === pendingConfirm.item.referralId
            : pendingConfirm?.kind === "emergency"
              ? busyEmergencyCaseId === pendingConfirm.caseId
              : pendingConfirm?.kind === "appointment" && busyAppointmentId === pendingConfirm.appointmentId
        }
        tone={pendingConfirm?.kind === "emergency" ? pendingConfirm.tone : pendingConfirm?.kind === "take-over" ? "primary" : "danger"}
        title={pendingConfirm?.title || ""}
        description={pendingConfirm?.description || ""}
        confirmLabel={pendingConfirm?.confirmLabel || "ยืนยัน"}
        cancelLabel={pendingConfirm?.kind === "appointment" ? "กลับ" : "ยกเลิก"}
        focusCancel={pendingConfirm?.kind === "appointment"}
        onCancel={() => {
          if (!busyReferralId && !busyEmergencyCaseId && !busyAppointmentId) {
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
          if (pendingConfirm.kind === "appointment") {
            void executeAppointmentStatusUpdate(pendingConfirm.appointmentId, pendingConfirm.status);
            return;
          }
          void executeEmergencyCaseUpdate(pendingConfirm.caseId, pendingConfirm.status);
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
                  activeCases={activeCases}
                  dueFollowUpCount={dueFollowUps.length}
                  unattendedCaseCount={teamCases.filter(({ ownerAvailable }) => !ownerAvailable).length}
                  hospitalFollowUpCount={hospitalFollowUps.length}
                  alerts={alerts}
                  crisisSignals={crisisSignals}
                  onRecordCrisisContact={setCrisisContact}
                  busyEmergencyCaseId={busyEmergencyCaseId}
                  emergencyCases={emergencyCases}
                  formatThaiDateTime={formatThaiDateTime}
                  getAppointmentReferralId={(appointment) => findAppointmentCase(appointment)?.referralId}
                  getCaseStatusLabel={getCaseStatusLabel}
                  getRiskClasses={getRiskClasses}
                  handleAcknowledgeAlert={handleAcknowledgeAlert}
                  navigateTo={navigateTo}
                  onUpdateEmergencyCase={handleUpdateEmergencyCase}
                  pendingReferrals={pendingReferrals}
                  todayAppointments={todayAppointments}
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
                  openCareModal={openCareModal}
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
                  action={<button type="button" className={`${UI_BUTTON_PRIMARY} shrink-0 whitespace-nowrap`} onClick={() => setIntakeOpen(true)}>เปิดเคส</button>}
                  footer={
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
                  }
                  banner={awaitingOutcomes.length > 0 || hospitalFollowUps.length > 0 ? (
                    <div className="space-y-4">
                    {awaitingOutcomes.length > 0 ? (
                    <section aria-labelledby="mh-awaiting-title" className="rounded-2xl border border-slate-200 bg-white">
                      <h2 id="mh-awaiting-title" className="border-b border-slate-200 px-4 py-3 text-sm font-bold text-slate-900">
                        นัดที่รอบันทึกผล ({awaitingOutcomes.length})
                      </h2>
                      <ul className="max-h-96 divide-y divide-slate-100 overflow-y-auto">
                        {awaitingOutcomes.map((appointment) => (
                          <li key={appointment.id} className="p-4">
                            <AppointmentRow
                              title={appointment.studentName}
                              appointment={appointment}
                              today={appointmentDay}
                              disabled={Boolean(busyAppointmentId)}
                              onSelect={selectAppointmentOutcome}
                            />
                          </li>
                        ))}
                      </ul>
                    </section>
                    ) : null}
                    <HospitalFollowUps items={hospitalFollowUps} formatThaiDate={formatThaiDate} onRecord={setHospitalTarget} />
                    </div>
                  ) : null}
                  onFollowUpSaved={async () => {
                    await loadDashboard();
                    setNotice({ tone: "success", message: "บันทึกการติดตามแล้ว" });
                  }}
                  onReferHospital={(referralId) => setPendingConfirm({
                    kind: "hospital-referral", referralId,
                    title: "ส่งต่อโรงพยาบาลและปิดเคส",
                    description: "ระบบจะปิดเคส ยกเลิกนัดที่ยังไม่ถึง และแจ้งอาจารย์ผู้ส่งต่อ คุณกลับมาบันทึกผลได้ที่เคสที่ดูแล",
                    confirmLabel: "บันทึกการส่งต่อ",
                  })}
                  onAcceptCase={(referralId) => void handleUpdateReferral(referralId, "ACCEPTED")}
                  onCloseCase={(referralId) => void handleUpdateReferral(referralId, "CLOSED")}
                  openCareModal={openCareModal}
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
          advisorName={referrals.find(({ id, hasAdvisor, openedBySelf }) => id === closingReferralId && hasAdvisor && !openedBySelf)?.advisorName}
          onConfirm={(closedReason, advisorMessage) => void executeReferralStatusUpdate(
            closingReferralId, "CLOSED", false, { closedReason, ...(advisorMessage ? { advisorMessage } : {}) },
          )}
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
              setIntakeStudent(crisisContact.student);
              setCrisisContact(null);
            },
          }}
          onClose={() => setCrisisContact(null)}
          onSaved={(message) => finishCrisisContact("success", message)}
          onStale={(message) => finishCrisisContact("error", message)}
        />
      ) : null}

      {intakeOpen || intakeStudent ? (
        <CaseIntakeDialog
          source={{ kind: "specialist", studentId: intakeStudent?.id }}
          studentName={intakeStudent?.name}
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
              if (ok) setNotice({ tone: "success", message: "บันทึกผลจากโรงพยาบาลแล้ว" });
            });
          }}
        />
      ) : null}

      {showCareModal && selectedCase ? (
        <AppDialogShell labelledBy="mh-care-title" onEscape={savingCare || confirmDiscardCare ? undefined : requestCloseCareModal} panelClassName="max-w-3xl">
          <AppDialogHeader
            titleId="mh-care-title"
            title="บันทึกหลังพบ"
            subtitle={selectedCase.name}
            onClose={requestCloseCareModal}
            busy={savingCare}
          />

          <form onSubmit={handleSubmitCareRecord} className="flex min-h-0 flex-1 flex-col">
            <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-6">
              <div className="grid gap-5 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor="care-sessionDate" className="text-sm font-bold text-slate-700">วันที่พบ</label>
                <input
                  id="care-sessionDate"
                  type="date"
                  max={appointmentDay}
                  value={careForm.sessionDate}
                  onChange={(event) => setCareForm((current) => ({ ...current, sessionDate: event.target.value }))}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm outline-none focus:ring-2 focus:ring-blue-500"
                  required
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="care-activity" className="text-sm font-bold text-slate-700">รูปแบบ</label>
                <select
                  id="care-activity"
                  value={careForm.activityType}
                  onChange={(event) => setCareForm((current) => ({ ...current, activityType: event.target.value as CareActivityType }))}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm outline-none focus:ring-2 focus:ring-blue-500"
                >
                  {Object.entries(CARE_ACTIVITY_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </div>
              </div>

              <div className="space-y-1">
                <label htmlFor="care-subjective" className="text-sm font-bold text-slate-700">นักศึกษาเล่าอะไร</label>
                <textarea
                  id="care-subjective"
                  rows={3}
                  value={careForm.subjective}
                  onChange={(event) => setCareForm((current) => ({ ...current, subjective: event.target.value }))}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm outline-none focus:ring-2 focus:ring-blue-500"
                  placeholder="ความรู้สึก อาการ หรือสิ่งที่กังวล..."
                  required
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="care-objective" className="text-sm font-bold text-slate-700">สิ่งที่คุณสังเกต</label>
                <textarea
                  id="care-objective"
                  rows={3}
                  value={careForm.objective}
                  onChange={(event) => setCareForm((current) => ({ ...current, objective: event.target.value }))}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm outline-none focus:ring-2 focus:ring-blue-500"
                  placeholder="สีหน้า ท่าทาง การพูดคุย..."
                  required
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="care-assessment" className="text-sm font-bold text-slate-700">สรุปของคุณ</label>
                <textarea
                  id="care-assessment"
                  rows={3}
                  value={careForm.assessment}
                  onChange={(event) => setCareForm((current) => ({ ...current, assessment: event.target.value }))}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm outline-none focus:ring-2 focus:ring-blue-500"
                  placeholder="ประเด็นหลักและความเสี่ยง..."
                  required
                />
              </div>

              <fieldset>
                <legend className="text-sm font-bold text-slate-700">อาการเทียบกับครั้งก่อน (ไม่บังคับ)</legend>
                <div className="mt-1.5 flex flex-wrap gap-2">
                  {(Object.keys(CARE_PROGRESS_LABELS) as CareProgress[]).map((value) => (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={careForm.progress === value}
                      onClick={() => setCareForm((current) => ({ ...current, progress: current.progress === value ? "" : value }))}
                      className={`${UI_CHOICE_CHIP} ${careForm.progress === value ? `${UI_CHOICE_CHIP_SELECTED} ${UI_CHOICE_CHIP_PRIMARY}` : UI_CHOICE_CHIP_UNSELECTED}`}
                    >
                      {CARE_PROGRESS_LABELS[value]}
                    </button>
                  ))}
                </div>
              </fieldset>

              <div className="space-y-1">
                <label htmlFor="care-plan" className="text-sm font-bold text-slate-700">แผนต่อไป</label>
                <textarea
                  id="care-plan"
                  rows={3}
                  value={careForm.plan}
                  onChange={(event) => setCareForm((current) => ({ ...current, plan: event.target.value }))}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm outline-none focus:ring-2 focus:ring-blue-500"
                  placeholder="นัดครั้งถัดไป หรือสิ่งที่แนะนำ..."
                  required
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="care-confidentialNotes" className="text-sm font-bold text-slate-700">บันทึกลับ (ไม่บังคับ)</label>
                <textarea
                  id="care-confidentialNotes"
                  rows={2}
                  value={careForm.confidentialNotes}
                  onChange={(event) => setCareForm((current) => ({ ...current, confidentialNotes: event.target.value }))}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm outline-none focus:ring-2 focus:ring-blue-500"
                  placeholder="เห็นเฉพาะผู้เชี่ยวชาญที่ดูแลเคสนี้"
                />
              </div>
            </div>

            {careError ? <div className="shrink-0 px-6 pb-3"><InlineAlert>{careError}</InlineAlert></div> : null}
            <div className="flex flex-col-reverse justify-center gap-3 border-t border-slate-100 bg-slate-50 p-6 sm:flex-row">
              <button
                type="button"
                onClick={requestCloseCareModal}
                disabled={savingCare}
                className={UI_DIALOG_CANCEL}
              >
                ยกเลิก
              </button>
              <button type="submit" disabled={savingCare} className={UI_DIALOG_PRIMARY}>
                <ConfirmSubmitLabel busy={savingCare}>บันทึก</ConfirmSubmitLabel>
              </button>
            </div>
          </form>
        </AppDialogShell>
      ) : null}

      <ConfirmDialog
        open={showCareModal && confirmDiscardCare}
        title="ทิ้งข้อความที่เขียนไว้?"
        description="ข้อความในแบบนี้ยังไม่ได้บันทึก หากออกตอนนี้จะหายไป"
        confirmLabel="ทิ้งข้อความ"
        cancelLabel="เขียนต่อ"
        focusCancel
        onCancel={() => setConfirmDiscardCare(false)}
        onConfirm={closeCareModal}
      />

      {showAppointmentModal && selectedCase ? (
        <AppDialogShell
          labelledBy="mh-appointment-title"
          onEscape={savingAppointment ? undefined : closeAppointmentModal}
          panelClassName="max-w-3xl"
        >
          <AppDialogHeader
            titleId="mh-appointment-title"
            title="นัดหมาย"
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
