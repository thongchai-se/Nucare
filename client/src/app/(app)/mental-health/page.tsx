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
import { useAuth } from "@/context/auth.context";
import { getScheduledAppointmentsByReferral } from "@/components/mental-health/case-appointments";
import { AppointmentOutcomeActions, CasesView } from "@/components/mental-health/cases-view";
import { DashboardView } from "@/components/mental-health/dashboard-view";
import { OpenConsultationWorkspace } from "@/components/open-consultation-workspace";
import type {
  MentalHealthAppointment,
  MentalHealthAppointmentOutcome,
  MentalHealthCase,
} from "@/components/mental-health/types";
import { STATUS_BADGE_COMPACT } from "@/lib/status-badge";
import { RoleToast } from "@/components/role-toast";
import { resolveActionToastPresentation } from "@/lib/expandable-toast";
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
import { formatMhCareNotePayload } from "@/lib/clinical-note-display";
import { formatQueueWait } from "@/lib/format-queue-wait";
import { getRoleHomePath, hasRole } from "@/lib/roles";
import { scheduleDateInputMin } from "@/lib/schedule-datetime";
import { resolvePreferredChannelLabel, scheduleLocationPlaceholder, type StudentRequestChannel } from "@/lib/student-dashboard";
import { UNAUTHENTICATED_PATH } from "@/lib/auth-routes";
import {
  UI_BUTTON_SECONDARY,
  UI_STATUS_PENDING,
} from "@/lib/ui-classes";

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
  createdAt: string;
  updatedAt: string;
  advisorName: string;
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
    riskLevel: "high" | "medium" | "normal";
    latestAssessment: {
      totalScore: number | null;
      instrument: string;
      assessedAt: string;
    } | null;
  };
};

type DashboardAlert = {
  id: string;
  type: string;
  priority: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
  title: string;
  message: string;
  status: "OPEN" | "ACKNOWLEDGED" | "CLOSED";
  createdAt: string;
};

type DashboardEmergencyCase = {
  id: string;
  summary: string | null;
  detailRestricted: boolean;
  status: "OPEN" | "IN_PROGRESS" | "RESOLVED";
  openedAt: string;
  student: {
    id: string;
    name: string;
    studentId: string | null;
    year: string;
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
  riskLevel: "high" | "medium" | "normal";
  advisorName: string;
  reason: string;
  preferredChannel?: StudentRequestChannel | null;
  openedToTeamAt?: string | null;
  isUrgent: boolean;
  status: "PENDING" | "ACCEPTED" | "CLOSED";
  acceptedByUserId: string | null;
  createdAt: string;
  lastUpdatedAt: string;
  currentOwnerName: string | null;
  currentOwnerAssignedAt: string | null;
  careSessionCount: number;
  latestCareSessionAt: string | null;
  recentCareSessions: CareSession[];
  latestAssessment: DashboardReferral["student"]["latestAssessment"];
};

const sortWorkspaceCases = (items: ActiveCase[]) =>
  [...items].sort((left, right) => {
    const riskRank = { high: 0, medium: 1, normal: 2 };
    const riskDiff = riskRank[left.riskLevel] - riskRank[right.riskLevel];
    if (riskDiff !== 0) {
      return riskDiff;
    }
    return new Date(right.lastUpdatedAt).getTime() - new Date(left.lastUpdatedAt).getTime();
  });

type CareModalState = {
  sessionDate: string;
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

const emptyCareModalState = (): CareModalState => ({
  sessionDate: new Date().toISOString().slice(0, 10),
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

const formatTime = (value: string): string => (value ? `${value} น.` : "-");


const getRiskClasses = (riskLevel: ActiveCase["riskLevel"] | DashboardReferral["student"]["riskLevel"]) => {
  if (riskLevel === "high") {
    return {
      badge: "bg-red-700 text-white",
      chip: "bg-red-700 text-white",
      text: "text-red-800",
      label: "เสี่ยงสูง",
    };
  }

  if (riskLevel === "medium") {
    return {
      badge: "bg-amber-700 text-white",
      chip: "bg-amber-700 text-white",
      text: "text-amber-900",
      label: "เสี่ยงปานกลาง",
    };
  }

  return {
    badge: "bg-emerald-700 text-white",
    chip: "bg-emerald-700 text-white",
    text: "text-emerald-900",
    label: "ปกติ",
  };
};

const formatLatestAssessment = (assessment: ActiveCase["latestAssessment"]): string => {
  if (!assessment) {
    return "ยังไม่มีข้อมูล";
  }

  return assessment.totalScore === null
    ? assessment.instrument
    : `${assessment.instrument} คะแนน ${assessment.totalScore}`;
};

function MentalHealthDashboardContent() {
  const router = useRouter();
  const appointmentDay = useAppointmentDay();
  const searchParams = useSearchParams();
  const { user, loading, isAuthenticated, logout } = useAuth();
  const mainContentRef = useRef<HTMLElement | null>(null);
  const exitGuard = useRef<PageExitRequest | null>(null);

  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [referrals, setReferrals] = useState<DashboardReferral[]>([]);
  const [alerts, setAlerts] = useState<DashboardAlert[]>([]);
  const [emergencyCases, setEmergencyCases] = useState<DashboardEmergencyCase[]>([]);
  const [appointments, setAppointments] = useState<MentalHealthAppointment[]>([]);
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
  const [careForm, setCareForm] = useState<CareModalState>(emptyCareModalState);
  const [appointmentForm, setAppointmentForm] = useState(() => emptyAppointmentModalState(appointmentDay));
  const [pendingConfirm, setPendingConfirm] = useState<
    | {
        kind: "referral-close" | "hospital-referral";
        referralId: string;
        title: string;
        description: string;
        confirmLabel: string;
      }
    | {
        kind: "emergency";
        caseId: string;
        status: DashboardEmergencyCase["status"];
        title: string;
        description: string;
        confirmLabel: string;
        tone: "danger" | "primary";
      }
    | {
        kind: "appointment-cancel";
        appointmentId: string;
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

  const loadDashboard = useCallback(async () => {
    setLoadingData(true);

    try {
      const response = await api.get<{
        referrals: DashboardReferral[];
        alerts: DashboardAlert[];
        emergencyCases?: DashboardEmergencyCase[];
        appointments?: MentalHealthAppointment[];
      }>("/api/mental-health/dashboard");

      setReferrals(response.data.referrals);
      setAlerts(response.data.alerts);
      setEmergencyCases(response.data.emergencyCases ?? []);
      setAppointments((response.data.appointments ?? []).map((item) => ({
        ...item,
        status: item.status ?? "SCHEDULED",
      })));
      setDashboardError(false);
      setNotice(null);
    } catch (error) {
      setDashboardError(true);
      setNotice({
        tone: "error",
        message: getApiErrorMessage(error, "ไม่สามารถโหลดข้อมูลของทีมนักจิตได้"),
      });
    } finally {
      setLoadingData(false);
      setInitialDashboardReady(true);
    }
  }, []);

  const viewParam = searchParams.get("view");
  const requestedView = viewParam === "profile" && hasRole(user, "ADMIN") ? null : viewParam;
  const profileView = requestedView === "profile";

  useEffect(() => {
    if (!loading && !profileView && hasRole(user, "MENTAL_HEALTH")) {
      void loadDashboard();
    }
  }, [appointmentDay, loadDashboard, loading, profileView, user]);

  const pendingReferrals = useMemo(
    () => referrals.filter((item) => item.status === "PENDING"),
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
      reason: referral.reason,
      preferredChannel: referral.preferredChannel,
      openedToTeamAt: referral.openedToTeamAt,
      isUrgent: referral.isUrgent,
      status: referral.status,
      acceptedByUserId: referral.acceptedByUserId ?? null,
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
      sortWorkspaceCases(
        referrals.filter((item) => item.status === "PENDING").map(mapReferralToCase)
      ),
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
    () => getScheduledAppointmentsByReferral(activeCases, appointments),
    [activeCases, appointments]
  );

  const awaitingOutcomes = useMemo(
    () => appointments.filter(({ status }) => status === "AWAITING_OUTCOME"),
    [appointments]
  );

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

  const getCaseStatusLabel = useCallback(
    (item: MentalHealthCase): string => {
      if (item.status === "PENDING") {
        return item.openedToTeamAt ? "เปิดให้ทีมรับแล้ว" : "รอรับเคส";
      }

      if (item.riskLevel === "high" || item.isUrgent) {
        return "ติดตามใกล้ชิด";
      }

      if (scheduledAppointmentsByReferral.has(item.referralId)) {
        return "มีนัดหมายแล้ว";
      }

      return "กำลังดูแล";
    },
    [scheduledAppointmentsByReferral]
  );

  const getNextAppointmentLabel = useCallback(
    (referralId: string): string => {
      const nextAppointment = scheduledAppointmentsByReferral.get(referralId);
      if (nextAppointment) {
        return `${formatThaiDate(nextAppointment.date)} • ${formatTime(nextAppointment.time)}`;
      }

      return "ยังไม่มีนัดหมาย";
    },
    [scheduledAppointmentsByReferral]
  );

  const openCareModal = (item: MentalHealthCase) => {
    if (item.status !== "ACCEPTED") {
      setNotice({
        tone: "info",
        message: "รับเคสก่อน จึงจะบันทึกผลการปรึกษาได้",
      });
      return;
    }
    setSelectedCase(item);
    setCareForm({
      ...emptyCareModalState(),
      sessionDate: new Date().toISOString().slice(0, 10),
    });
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
    setShowCareModal(false);
    setSelectedCase(null);
    setCareForm(emptyCareModalState());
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
  ) => {
    if (busyReferralId) {
      return;
    }

    setBusyReferralId(referralId);
    try {
      const response = hospital
        ? await api.post<{ message?: string; declineOnly?: boolean }>(`/api/mental-health/referrals/${referralId}/hospital-referral`, {})
        : await api.patch<{
        message?: string;
        declineOnly?: boolean;
      }>(`/api/mental-health/referrals/${referralId}/status`, { status });
      await loadDashboard();
      if (hospital) {
        const message = "บันทึกการส่งต่อโรงพยาบาลและปิดเคสแล้ว";
        setNotice({ tone: "success", title: message, message });
        return;
      }
      const declineOnly = Boolean(response.data?.declineOnly);
      setNotice({
        tone: "success",
        title:
          status === "ACCEPTED"
            ? "รับเคสสำเร็จ"
            : status === "CLOSED"
              ? declineOnly
                ? "ซ่อนคิวแล้ว"
                : "ปฏิเสธคิวสำเร็จ"
              : "บันทึกแล้ว",
        description:
          status === "ACCEPTED"
            ? "จัดการนัดหมายได้ในเคสที่ดูแล"
            : status === "CLOSED"
              ? declineOnly
                ? "รอผู้เชี่ยวชาญท่านอื่น"
                : "ที่ปรึกษาได้รับการแจ้งแล้ว"
              : undefined,
        message:
          status === "ACCEPTED"
            ? "รับเคสสำเร็จ"
            : status === "CLOSED"
              ? declineOnly
                ? "ซ่อนคิวแล้ว"
                : "ปฏิเสธคิวสำเร็จ"
              : "บันทึกแล้ว",
      });
      if (status === "ACCEPTED") {
        navigateTo("cases");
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
    }
  };

  const handleUpdateReferral = async (referralId: string, status: DashboardReferral["status"]) => {
    if (busyReferralId) {
      return;
    }

    if (status === "CLOSED") {
      const current = referrals.find((item) => item.id === referralId);
      const isQueueReject = current?.status === "PENDING";
      setPendingConfirm({
        kind: "referral-close",
        referralId,
        title: isQueueReject ? "ปฏิเสธคิว" : "ปิดเคส",
        description: isQueueReject
          ? "เมื่อปฏิเสธ คิวนี้จะถูกซ่อนจากคุณและให้ผู้เชี่ยวชาญคนอื่นในทีมรับได้"
          : "ปิดเคสนี้หรือไม่? จะออกจากรายการกำลังดูแล และไม่สามารถย้อนกลับได้",
        confirmLabel: isQueueReject ? "ปฏิเสธคิว" : "ปิดเคส",
      });
      return;
    }

    await executeReferralStatusUpdate(referralId, status);
  };

  const executeEmergencyCaseUpdate = async (
    caseId: string,
    status: DashboardEmergencyCase["status"]
  ) => {
    if (busyEmergencyCaseId) {
      return;
    }

    setBusyEmergencyCaseId(caseId);
    try {
      await api.patch(`/api/mental-health/emergency-cases/${caseId}/status`, { status });
      setNotice({
        tone: "success",
        message:
          status === "IN_PROGRESS"
            ? "รับดำเนินการเคสช่วยเหลือด่วนแล้ว"
            : status === "RESOLVED"
              ? "ปิดเคสช่วยเหลือด่วนแล้ว"
              : "บันทึกสถานะเคสช่วยเหลือด่วนแล้ว",
      });
      await loadDashboard();
    } catch (error) {
      setNotice({
        tone: "error",
        message: getApiErrorMessage(error, "ไม่สามารถบันทึกเคสช่วยเหลือด่วนได้"),
      });
    } finally {
      setBusyEmergencyCaseId(null);
      setPendingConfirm(null);
    }
  };

  const handleUpdateEmergencyCase = async (
    caseId: string,
    status: DashboardEmergencyCase["status"]
  ) => {
    if (busyEmergencyCaseId) {
      return;
    }

    setPendingConfirm({
      kind: "emergency",
      caseId,
      status,
      title:
        status === "IN_PROGRESS"
          ? "รับดำเนินการ"
          : status === "RESOLVED"
            ? "ปิดเคสช่วยเหลือด่วน"
            : "ยืนยันการดำเนินการ",
      description:
        status === "IN_PROGRESS"
          ? "รับดำเนินการเคสช่วยเหลือด่วนนี้หรือไม่?"
          : status === "RESOLVED"
            ? "ปิดเคสช่วยเหลือด่วนนี้หรือไม่?"
            : "ดำเนินการกับเคสนี้หรือไม่?",
      confirmLabel:
        status === "IN_PROGRESS" ? "รับดำเนินการ" : status === "RESOLVED" ? "ปิดเคส" : "ยืนยัน",
      tone: status === "RESOLVED" ? "danger" : "primary",
    });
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

  const selectAppointmentOutcome = (
    appointment: MentalHealthAppointment | undefined,
    status: MentalHealthAppointmentOutcome,
    item?: MentalHealthCase
  ) => {
    if (!appointment || busyAppointmentId) return;
    if (status === "CANCELLED") {
      setPendingConfirm({
        kind: "appointment-cancel",
        appointmentId: appointment.id,
        title: "ยกเลิกนัดหมาย",
        description: `ต้องการยกเลิกนัดของ ${appointment.studentName} หรือไม่? ระบบจะแจ้งให้นิสิตทราบ`,
        confirmLabel: "ยืนยันยกเลิกนัด",
      });
      return;
    }
    void executeAppointmentStatusUpdate(appointment.id, status, item);
  };

  const handleUpdateAppointmentStatus = (item: MentalHealthCase, status: MentalHealthAppointmentOutcome) => {
    selectAppointmentOutcome(scheduledAppointmentsByReferral.get(item.referralId), status, item);
  };

  const handleSubmitCareRecord = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedCase) {
      return;
    }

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
        summary: note.summary,
        interventionPlan: note.interventionPlan,
        confidentialNotes: careForm.confidentialNotes.trim() || undefined,
      });

      closeCareModal();
      await loadDashboard();
      setNotice({
        tone: "success",
        title: "บันทึกผลสำเร็จ",
        description: "บันทึกการดูแลของนิสิตแล้ว",
        message: "บันทึกผลสำเร็จ",
      });
    } catch (error) {
      setNotice({
        tone: "error",
        message: getApiErrorMessage(error, "ไม่สามารถบันทึกข้อมูลการดูแลได้"),
      });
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
          badge={awaitingOutcomes.length || undefined}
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
            : pendingConfirm?.kind === "emergency"
              ? busyEmergencyCaseId === pendingConfirm.caseId
              : pendingConfirm?.kind === "appointment-cancel" && busyAppointmentId === pendingConfirm.appointmentId
        }
        tone={pendingConfirm?.kind === "emergency" ? pendingConfirm.tone : "danger"}
        title={pendingConfirm?.title || ""}
        description={pendingConfirm?.description || ""}
        confirmLabel={pendingConfirm?.confirmLabel || "ยืนยัน"}
        cancelLabel={pendingConfirm?.kind === "appointment-cancel" ? "กลับ" : "ยกเลิก"}
        focusCancel={pendingConfirm?.kind === "appointment-cancel"}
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
          if (pendingConfirm.kind === "appointment-cancel") {
            void executeAppointmentStatusUpdate(pendingConfirm.appointmentId, "CANCELLED");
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
          profile={{ active: profileView, onOpen: () => navigateTo("profile") }}
        >
          {navSections}
        </StaffSidebar>

        <div className="flex min-w-0 flex-1 flex-col">
          <StaffTopBar mobileMenuOpen={isMobileMenuOpen} onOpenMenu={() => setIsMobileMenuOpen(true)} />

          <main
            ref={mainContentRef}
            className="flex-1 overflow-y-scroll p-4 sm:p-6 lg:p-8"
            style={{ scrollbarGutter: "stable" }}
          >
            <div className="mx-auto max-w-7xl">
              {profileView ? <AccountProfileSettings /> : null}
              {!profileView && waitingConsultationCount > 0 ? (
                <div className="mb-5 flex flex-col gap-3 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-900" role="status">
                    <MessageSquare className="size-4 shrink-0 text-[#0057a8]" aria-hidden="true" />
                    มีนิสิตกำลังรอคุยกับผู้เชี่ยวชาญ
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
                  alerts={alerts}
                  busyEmergencyCaseId={busyEmergencyCaseId}
                  emergencyCases={emergencyCases}
                  formatLatestAssessment={formatLatestAssessment}
                  formatThaiDateTime={formatThaiDateTime}
                  getCaseStatusLabel={getCaseStatusLabel}
                  getNextAppointmentLabel={getNextAppointmentLabel}
                  getRiskClasses={getRiskClasses}
                  handleAcknowledgeAlert={handleAcknowledgeAlert}
                  navigateTo={navigateTo}
                  onUpdateEmergencyCase={handleUpdateEmergencyCase}
                  pendingReferrals={pendingReferrals}
                  todayAppointments={todayAppointments}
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
                  getNextAppointmentLabel={getNextAppointmentLabel}
                  getRiskClasses={getRiskClasses}
                  initialReferralId={focusReferralId}
                  mode="queue"
                  onAcceptCase={(referralId) => void handleUpdateReferral(referralId, "ACCEPTED")}
                  onCloseCase={(referralId) => void handleUpdateReferral(referralId, "CLOSED")}
                  openCareModal={openCareModal}
                  openAppointmentModal={openAppointmentModal}
                  onUpdateAppointmentStatus={handleUpdateAppointmentStatus}
                  scheduledAppointmentsByReferral={scheduledAppointmentsByReferral}
                  updatingAppointment={Boolean(busyAppointmentId)}
                  searchQuery={searchQuery}
                  setSearchQuery={setSearchQuery}
                />
              ) : null}

              {initialDashboardReady && activeView === "cases" && awaitingOutcomes.length > 0 ? (
                <section aria-label="นัดรอบันทึกผล" className="mb-5 rounded-2xl border border-slate-200 bg-white">
                  <ul className="max-h-96 divide-y divide-slate-100 overflow-y-auto">
                    {awaitingOutcomes.map((appointment) => (
                      <li key={appointment.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <strong className="text-sm text-slate-900">{appointment.studentName}</strong>
                            <span className={`${STATUS_BADGE_COMPACT} ${UI_STATUS_PENDING}`}>รอบันทึกผล</span>
                          </div>
                          <p className="mt-1 break-words text-sm text-slate-600">
                            {formatThaiDate(appointment.date)} · {formatTime(appointment.time)} · {appointment.location}
                          </p>
                        </div>
                        <div className="flex flex-wrap gap-2" role="group" aria-label={`บันทึกผลนัดของ ${appointment.studentName}`}>
                          <AppointmentOutcomeActions
                            disabled={Boolean(busyAppointmentId)}
                            onSelect={(status) => selectAppointmentOutcome(
                              appointment, status, activeCases.find((item) => item.referralId === appointment.referralId)
                            )}
                          />
                        </div>
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}

              {initialDashboardReady && activeView === "cases" ? (
                <CasesView
                  busyReferralId={busyReferralId}
                  filteredActiveCases={filteredActiveCases}
                  formatQueueWait={formatQueueWait}
                  formatThaiDate={formatThaiDate}
                  formatThaiDateTime={formatThaiDateTime}
                  getCaseStatusLabel={getCaseStatusLabel}
                  getNextAppointmentLabel={getNextAppointmentLabel}
                  getRiskClasses={getRiskClasses}
                  initialReferralId={focusReferralId}
                  mode="cases"
                  onReferHospital={(referralId) => setPendingConfirm({
                    kind: "hospital-referral", referralId,
                    title: "ส่งต่อโรงพยาบาลและปิดเคส",
                    description: "ระบบจะปิดเคสและยกเลิกนัดที่ยังไม่ถึงของเคสนี้",
                    confirmLabel: "บันทึกการส่งต่อ",
                  })}
                  onAcceptCase={(referralId) => void handleUpdateReferral(referralId, "ACCEPTED")}
                  onCloseCase={(referralId) => void handleUpdateReferral(referralId, "CLOSED")}
                  openCareModal={openCareModal}
                  openAppointmentModal={openAppointmentModal}
                  onUpdateAppointmentStatus={handleUpdateAppointmentStatus}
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

      {showCareModal && selectedCase ? (
        <AppDialogShell labelledBy="mh-care-title" onEscape={closeCareModal} panelClassName="max-w-3xl">
          <AppDialogHeader
            titleId="mh-care-title"
            title="บันทึกหลังพบ"
            subtitle={selectedCase.name}
            onClose={closeCareModal}
          />

          <form onSubmit={handleSubmitCareRecord} className="flex min-h-0 flex-1 flex-col">
            <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-6">
              <div className="space-y-1">
                <label className="text-sm font-bold text-slate-700">วันที่พบ</label>
                <input
                  type="date"
                  max={scheduleDateInputMin()}
                  value={careForm.sessionDate}
                  onChange={(event) => setCareForm((current) => ({ ...current, sessionDate: event.target.value }))}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm outline-none focus:ring-2 focus:ring-blue-500"
                  required
                />
              </div>

              <div className="space-y-1">
                <label className="text-sm font-bold text-slate-700">นิสิตเล่าอะไร</label>
                <textarea
                  rows={3}
                  value={careForm.subjective}
                  onChange={(event) => setCareForm((current) => ({ ...current, subjective: event.target.value }))}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm outline-none focus:ring-2 focus:ring-blue-500"
                  placeholder="ความรู้สึก อาการ หรือสิ่งที่กังวล..."
                  required
                />
              </div>

              <div className="space-y-1">
                <label className="text-sm font-bold text-slate-700">สิ่งที่สังเกต</label>
                <textarea
                  rows={3}
                  value={careForm.objective}
                  onChange={(event) => setCareForm((current) => ({ ...current, objective: event.target.value }))}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm outline-none focus:ring-2 focus:ring-blue-500"
                  placeholder="สีหน้า ท่าทาง การพูดคุย..."
                  required
                />
              </div>

              <div className="space-y-1">
                <label className="text-sm font-bold text-slate-700">สรุปของคุณ</label>
                <textarea
                  rows={3}
                  value={careForm.assessment}
                  onChange={(event) => setCareForm((current) => ({ ...current, assessment: event.target.value }))}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm outline-none focus:ring-2 focus:ring-blue-500"
                  placeholder="ประเด็นหลักและความเสี่ยง..."
                  required
                />
              </div>

              <div className="space-y-1">
                <label className="text-sm font-bold text-slate-700">แผนต่อไป</label>
                <textarea
                  rows={3}
                  value={careForm.plan}
                  onChange={(event) => setCareForm((current) => ({ ...current, plan: event.target.value }))}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm outline-none focus:ring-2 focus:ring-blue-500"
                  placeholder="นัดครั้งถัดไป หรือสิ่งที่แนะนำ..."
                  required
                />
              </div>

              <div className="space-y-1">
                <label className="text-sm font-bold text-slate-700">บันทึกภายใน (ไม่บังคับ)</label>
                <textarea
                  rows={2}
                  value={careForm.confidentialNotes}
                  onChange={(event) => setCareForm((current) => ({ ...current, confidentialNotes: event.target.value }))}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm outline-none focus:ring-2 focus:ring-blue-500"
                  placeholder="ข้อความที่เห็นได้เฉพาะคุณ"
                />
              </div>
            </div>

            <div className="flex flex-col-reverse justify-center gap-3 border-t border-slate-100 bg-slate-50 p-6 sm:flex-row">
              <button
                type="button"
                onClick={closeCareModal}
                className="w-full rounded-xl px-6 py-2.5 text-sm font-bold text-slate-500 transition-colors hover:bg-slate-200 sm:w-auto"
              >
                ยกเลิก
              </button>
              <button type="submit" className="flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-6 py-2.5 text-sm font-bold text-white shadow-md transition-colors hover:bg-blue-700 sm:w-auto">
                <ConfirmSubmitLabel>บันทึก</ConfirmSubmitLabel>
              </button>
            </div>
          </form>
        </AppDialogShell>
      ) : null}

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
                  <label htmlFor="appointment-date" className="text-xs font-bold text-slate-500">วันที่</label>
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
                  <label htmlFor="appointment-time" className="text-xs font-bold text-slate-500">เวลา</label>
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
                <label htmlFor="appointment-location" className="text-xs font-bold text-slate-500">สถานที่หรือลิงก์นัด</label>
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
                <label htmlFor="appointment-note" className="text-xs font-bold text-slate-500">หมายเหตุ</label>
                <textarea id="appointment-note"
                  rows={3}
                  maxLength={1200}
                  value={appointmentForm.note}
                  onChange={(event) => setAppointmentForm((current) => ({ ...current, note: event.target.value }))}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm outline-none focus:ring-2 focus:ring-blue-500"
                  placeholder="ข้อความสั้นถึงนิสิต (ถ้ามี)"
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
                className="w-full rounded-xl px-6 py-2.5 text-sm font-bold text-slate-500 transition-colors hover:bg-slate-200 sm:w-auto"
              >
                ปิด
              </button>
              <button
                type="submit"
                disabled={savingAppointment}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-6 py-2.5 text-sm font-bold text-white shadow-md transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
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
