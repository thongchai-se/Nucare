"use client";

import { InlineLoader, LoadingStatus, PageLoader } from "@/components/ui/page-loader";
import { AnimatedCheckbox } from "@/components/ui/animated-checkbox";
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Activity,
  BellPlus,
  ClipboardCheck,
  ClipboardList,
  LayoutDashboard,
  Images,
  Megaphone,
  MessagesSquare,
  Send,
  SquarePen,
  Users,
  X,
} from "lucide-react";
import { useAuth } from "@/context/auth.context";
import { RoleToast } from "@/components/role-toast";
import { InlineAlert } from "@/components/ui/inline-alert";
import { StaffModalOverlay } from "@/components/ui/staff-modal-overlay";
import { resolveActionToastPresentation, SHORT_TOAST_DURATION_MS } from "@/lib/expandable-toast";
import { StaffSidebar } from "@/components/staff-sidebar";
import { StaffSidebarNavButton } from "@/components/staff-sidebar-nav-item";
import { AccountProfileSettings } from "@/components/account-profile-settings";
import { StaffSidebarSection } from "@/components/staff-sidebar-section";
import { StaffTopBar } from "@/components/staff-top-bar";
import api from "@/lib/axios";
import { buildReminderMessage, filteredReminderRecipients, formatRoundName, getReminderDeliveryFeedback, type ReminderDelivery } from "@/lib/student-development-reminder";
import { getApiErrorMessage } from "@/lib/api-error";
import type { CareLevel } from "@/lib/care-level";
import {
  UI_DIALOG_CANCEL,
  UI_DIALOG_CLOSE,
  UI_DIALOG_PRIMARY,
} from "@/lib/ui-classes";
import { useWaitingConsultations } from "@/hooks/use-waiting-consultations";
import { CONSULTATION_SIDES } from "@/lib/staff-consultation";
import { getRoleHomePath, hasRole } from "@/lib/roles";
import { UNAUTHENTICATED_PATH } from "@/lib/auth-routes";
import { StaffConsultationView } from "@/components/staff-consultation/staff-consultation-view";
import type { SearchStudents } from "@/components/staff-consultation/new-consultation-dialog";
import { CaseDialog, type CaseStatusExtras } from "@/components/student-development/case-dialog";
import { CaseStagesView } from "@/components/student-development/case-stages-view";
import { PendingCases } from "@/components/student-development/pending-cases";
import { parseCaseStage, type CaseStage } from "@/lib/case-stages";
import { DashboardView } from "@/components/student-development/dashboard-view";
import { StudentCareView } from "@/components/student-development/student-care-view";
import { EvaluationWorkspace } from "@/components/service-evaluation/evaluation-workspace";
import { PublicityView } from "@/components/student-development/publicity-view";
import type { ScreeningReviewItem } from "@/components/screening-review/screening-review-queue";
import { needsContactFirst } from "@/lib/screening-follow-up";
import { TrackingView } from "@/components/student-development/tracking-view";
import { WellnessView } from "@/components/student-development/wellness-view";
import type {
  ActiveView,
  PendingStudent,
  RiskGroup,
  RiskInsightCard,
  ScreeningMeta,
  ScreeningStats,
  WelfareCaseOrigin,
  WelfareReferralStatus,
  WelfareTask,
} from "@/components/student-development/types";
import { RISK_GROUPS } from "@/components/student-development/types";

const SurveyManagementView = dynamic(
  () => import("@/components/student-development/survey-management-view").then((module) => module.SurveyManagementView),
  { loading: () => <InlineLoader variant="table" label="กำลังโหลดแบบสอบถาม" /> },
);
const AnnouncementSettings = dynamic(
  () => import("@/components/student-development/announcement-settings").then((module) => module.AnnouncementSettings),
  { loading: () => <InlineLoader variant="form" label="กำลังโหลดประกาศ" /> },
);

/** ค้นนักศึกษาที่ใช้งานอยู่ทุกคน เพื่อเริ่มเรื่องกับอาจารย์ */
const searchCareStudents: SearchStudents = async (search, signal) => {
  const { data } = await api.get<{ students: { id: string; name: string; studentCode: string | null }[] }>(
    "/api/student-development/care-students", { params: { search }, signal },
  );
  return data.students.map(({ id, name, studentCode }) => ({ id, name, studentId: studentCode }));
};

type ToastState = {
  show: boolean;
  message: string;
  tone: "success" | "info" | "error";
};

type StudentDevelopmentDashboardResponse = {
  screeningStats: ScreeningStats;
  screeningMeta?: ScreeningMeta;
  pendingStudents: Array<{
    id: string;
    studentCode: string;
    name: string;
    year: string;
    section: string;
    advisorName: string | null;
    pendingWaveIds: string[];
    latestReminderAt: string | null;
    status: string;
  }>;
  riskInsights: Array<{
    id: string;
    title: string;
    tone: "normal" | "attention" | "critical";
    count: number;
    description: string;
  }>;
  supportCases: Array<{
    id: string;
    status: "PENDING" | "ACCEPTED" | "CLOSED";
    isUrgent: boolean;
    reason: string;
    origin: WelfareCaseOrigin;
    createdAt: string;
    updatedAt: string;
    acceptedByUserId?: string | null;
    acceptedByName?: string | null;
    holder?: { name: string; mine: boolean } | null;
    staffNote?: string | null;
    closedReason?: string | null;
    careLevel?: CareLevel | null;
    followUpDays?: number | null;
    followUpDueAt?: string | null;
    advisorName: string;
    /** true = เคสนี้ไม่ใช่ของผู้ใช้ จึงได้เฉพาะข้อมูลขั้นต่ำ */
    detailRedacted?: boolean;
    student: {
      id: string;
      name: string;
      studentCode: string;
      year?: string;
      section?: string;
      email?: string | null;
      phone?: string | null;
      guardianPhone?: string | null;
      riskLevel?: "high" | "medium" | "normal" | "none";
      latestAssessment?: {
        totalScore: number;
        instrument: string;
        assessedAt: string;
      } | null;
    };
  }>;
};

const isStudentDevelopmentView = (value: string | null): value is ActiveView =>
  value === "dashboard" ||
  value === "tracking" ||
  value === "wellness" ||
  value === "monitor" ||
  value === "teachers" ||
  value === "care" ||
  value === "publicity" ||
  value === "announcements" ||
  value === "surveys" ||
  value === "evaluations" ||
  value === "profile";

const emptyScreeningStats: ScreeningStats = {
  totalTarget: 0,
  completed: 0,
  pending: 0,
  percentage: 0,
  notAssigned: 0,
  normalRiskCount: 0,
  mediumRiskCount: 0,
  highRiskCount: 0,
  unscreenedRiskCount: 0,
};

const emptyPendingStudent: PendingStudent = {
  id: "",
  studentCode: "",
  name: "",
  year: "",
  section: "",
  advisorName: null,
  pendingWaveIds: [],
  latestReminderAt: null,
  lastActive: "",
  status: "",
};

const formatThaiDateTime = (value: string | null | undefined): string => {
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

function StudentDevelopmentDashboardContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [careSearch, setCareSearch] = useState("");
  const { user, isAuthenticated, loading, logout } = useAuth();

  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [showReminderModal, setShowReminderModal] = useState(false);
  const [selectedReminderTarget, setSelectedReminderTarget] = useState<PendingStudent>(emptyPendingStudent);
  const [reminderRoundId, setReminderRoundId] = useState<string | null>(null);
  /** รายชื่อตามตัวกรองตอนกดส่ง null = ทุกคนที่ค้าง */
  const [reminderRecipientIds, setReminderRecipientIds] = useState<string[] | null>(null);
  const [reminderMessage, setReminderMessage] = useState("");
  const [searchKeyword, setSearchKeyword] = useState("");
  const [yearFilter, setYearFilter] = useState<"ALL" | string>("ALL");
  const [roundFilter, setRoundFilter] = useState<string | null>(null);
  const [initialDashboardReady, setInitialDashboardReady] = useState(false);
  const [loadingData, setLoadingData] = useState(false);
  const [serverError, setServerError] = useState("");
  const [isSendingReminder, setIsSendingReminder] = useState(false);
  const [isUpdatingWelfare, setIsUpdatingWelfare] = useState(false);
  const [dashboardData, setDashboardData] = useState<StudentDevelopmentDashboardResponse>({
    screeningStats: emptyScreeningStats,
    screeningMeta: { hasOpenSurveyWave: false, openWaves: [] },
    pendingStudents: [],
    riskInsights: [],
    supportCases: [],
  });
  const [contactFirst, setContactFirst] = useState<ScreeningReviewItem[] | null>(null);
  const [reviewsFailed, setReviewsFailed] = useState(false);
  const [toast, setToast] = useState<ToastState>({ show: false, message: "", tone: "success" });
  const [sendViaAppNotification, setSendViaAppNotification] = useState(true);
  const [sendViaEmail, setSendViaEmail] = useState(false);

  useEffect(() => {
    if (!loading && !isAuthenticated) {
      router.replace(UNAUTHENTICATED_PATH);
    }
  }, [isAuthenticated, loading, router]);

  useEffect(() => {
    if (loading || !user) {
      return;
    }

    if (!hasRole(user, "STUDENT_DEVELOPMENT")) {
      router.replace(getRoleHomePath(user.role));
    }
  }, [loading, router, user]);

  const loadDashboard = useCallback(async () => {
    setLoadingData(true);
    setServerError("");

    try {
      const response = await api.get<StudentDevelopmentDashboardResponse>("/api/student-development/dashboard");
      setDashboardData(response.data);
    } catch (error) {
      setServerError(getApiErrorMessage(error, "โหลดแดชบอร์ดไม่สำเร็จ กรุณาลองใหม่"));
    } finally {
      setLoadingData(false);
      setInitialDashboardReady(true);
    }
  }, []);

  const [waitingConsultations, setWaitingConsultations] = useWaitingConsultations(
    "STUDENT_DEVELOPMENT", !loading && hasRole(user, "STUDENT_DEVELOPMENT"),
  );

  const requestedView = searchParams.get("view");
  // ที่อยู่ของเมนูเดิมยังใช้ได้ พาเข้าหน้าติดตามเคสขั้นที่ตรงกัน
  const activeView: ActiveView = requestedView === "reviews" || requestedView === "welfare"
    ? "monitor" : isStudentDevelopmentView(requestedView) ? requestedView : "dashboard";
  const caseStage = parseCaseStage({ view: requestedView, stage: searchParams.get("stage"), status: searchParams.get("status") });
  const [openCaseId, setOpenCaseId] = useState<string | null>(null);
  const [caseRevision, setCaseRevision] = useState(0);
  const requestedRisk = RISK_GROUPS.find((group) => group === searchParams.get("risk")) ?? null;
  const evaluationView = activeView === "evaluations";
  const profileView = activeView === "profile";
  const loadReviews = useCallback(async () => {
    try {
      const { data } = await api.get<{ items: ScreeningReviewItem[] }>("/api/student-development/screening-reviews", {
        params: { status: "OPEN" },
      });
      setContactFirst(data.items.filter(needsContactFirst));
      setReviewsFailed(false);
    } catch {
      setReviewsFailed(true);
    }
  }, []);

  // ตัวเลขบนเมนูต้องมีทุกหน้า และโหลดใหม่เมื่อกลับมาหน้าหลัก
  const onDashboard = activeView === "dashboard";
  useEffect(() => {
    if (!loading && hasRole(user, "STUDENT_DEVELOPMENT")) void loadReviews();
  }, [onDashboard, loadReviews, loading, user]);

  const needsDashboard = activeView === "dashboard" || activeView === "tracking" ||
    activeView === "wellness" || activeView === "monitor";

  useEffect(() => {
    if (!loading && needsDashboard && hasRole(user, "STUDENT_DEVELOPMENT")) {
      void loadDashboard();
    }
  }, [loadDashboard, loading, needsDashboard, user]);

  const screeningStats = dashboardData.screeningStats;
  const screeningMeta = dashboardData.screeningMeta ?? {
    hasOpenSurveyWave: false,
    openWaves: [],
  };
  const reminderRound = screeningMeta.openWaves.find(({ id }) => id === reminderRoundId);

  const pendingStudents = useMemo<PendingStudent[]>(
    () =>
      dashboardData.pendingStudents.map((student) => ({
        ...student,
        lastActive: student.latestReminderAt
          ? `แจ้งเตือนล่าสุด ${formatThaiDateTime(student.latestReminderAt)}`
          : "ยังไม่เคยแจ้งเตือน",
      })),
    [dashboardData.pendingStudents]
  );

  const riskInsightCards = useMemo<RiskInsightCard[]>(
    () =>
      dashboardData.riskInsights.map((insight, index) => ({
        id: String(index + 1),
        name: insight.title,
        date: "อ้างอิงจากผลประเมินล่าสุด",
        registered: insight.count,
        status:
          insight.tone === "critical"
            ? "กลุ่มเสี่ยงสูง"
            : insight.tone === "attention"
              ? "กลุ่มเสี่ยงปานกลาง"
              : "กลุ่มปกติ",
        focus: insight.description,
      })),
    [dashboardData.riskInsights]
  );

  const welfareTasks = useMemo<WelfareTask[]>(
    () =>
      dashboardData.supportCases.map((caseItem) => ({
        id: caseItem.id,
        title: `${caseItem.student.name} (${caseItem.student.studentCode})`,
        studentName: caseItem.student.name,
        studentCode: caseItem.student.studentCode,
        year: caseItem.student.year || "-",
        owner: caseItem.advisorName,
        referralStatus: caseItem.status,
        status:
          caseItem.status === "PENDING"
            ? "รอรับเคส"
            : caseItem.status === "ACCEPTED"
              ? "กำลังดูแล"
              : "ปิดเคสแล้ว",
        updatedAt: `อัปเดต ${formatThaiDateTime(caseItem.updatedAt)}`,
        updatedAtRaw: caseItem.updatedAt,
        createdAt: caseItem.createdAt,
        origin: caseItem.origin,
        // เคสของคนอื่น เซิร์ฟเวอร์ส่งป้ายแทนเหตุผล ไม่ต้องแสดงซ้ำทุกแถว ส่วนเคสรอรับส่งเรื่องจริงมา
        note: caseItem.detailRedacted && caseItem.status !== "PENDING" ? "" : caseItem.reason,
        studentUserId: caseItem.student.id,
        isUrgent: caseItem.isUrgent,
        acceptedByUserId: caseItem.acceptedByUserId ?? null,
        acceptedByName: caseItem.acceptedByName ?? null,
        holder: caseItem.holder ?? null,
        staffNote: caseItem.staffNote ?? null,
        closedReason: caseItem.closedReason ?? null,
        careLevel: caseItem.careLevel,
        followUpDays: caseItem.followUpDays,
        followUpDueAt: caseItem.followUpDueAt,
        phone: caseItem.student.phone ?? null,
        guardianPhone: caseItem.student.guardianPhone ?? null,
        email: caseItem.student.email ?? null,
      })),
    [dashboardData.supportCases]
  );

  const yearOptions = useMemo(() => {
    const years = pendingStudents.map((student) => student.year).filter((year) => year && year !== "-");
    return Array.from(new Set(years)).sort((left, right) => Number(left) - Number(right) || left.localeCompare(right));
  }, [pendingStudents]);

  const filteredPendingStudents = useMemo(() => {
    const keyword = searchKeyword.trim().toLowerCase();

    return pendingStudents.filter((student) => {
      const matchesYear = yearFilter === "ALL" || student.year === yearFilter;
      const matchesRound = !roundFilter || student.pendingWaveIds.includes(roundFilter);
      if (!matchesYear || !matchesRound) {
        return false;
      }

      if (!keyword) {
        return true;
      }

      return [
        student.studentCode,
        student.name,
        student.year,
        student.section,
        student.advisorName || "",
        student.status,
        student.lastActive,
      ]
        .join(" ")
        .toLowerCase()
        .includes(keyword);
    });
  }, [pendingStudents, roundFilter, searchKeyword, yearFilter]);

  /** เตือนรายคน หรือทุกคนที่ค้าง โดยเลือกเฉพาะคนที่ค้างแบบใดแบบหนึ่งได้ */
  const openReminderModal = (
    student: PendingStudent | null, roundId: string | null = null, recipientIds: string[] | null = null,
  ) => {
    setSelectedReminderTarget(student ?? emptyPendingStudent);
    setReminderRecipientIds(student ? null : recipientIds);
    setReminderRoundId(student ? null : roundId);

    const { openWaves } = screeningMeta;
    const missing = openWaves.filter(({ id }) =>
      student ? student.pendingWaveIds.includes(id) : openWaves.length === 1 || id === roundId);
    setReminderMessage(buildReminderMessage(missing.map(formatRoundName)));
    setShowReminderModal(true);
  };

  const navigateTo = (view: ActiveView) => {
    setIsMobileMenuOpen(false);
    setCareSearch("");
    router.replace(view === "dashboard" ? "/student-development" : `/student-development?view=${view}`);
  };

  // เปิดรายละเอียดจากหน้าสรุปด้วย push เพื่อให้ปุ่มย้อนกลับพากลับมาหน้าเดิม
  const openRiskGroup = (risk: RiskGroup) => {
    setCareSearch("");
    router.push(`/student-development?view=care&risk=${risk}`);
  };
  const openStage = (stage: CaseStage) => router.replace(`/student-development?view=monitor&stage=${stage}`);
  const openTeamCases = () => router.push("/student-development?view=monitor&stage=active");
  // ชื่อนักศึกษาไม่ใส่ใน URL
  const findStudent = (name: string) => {
    setCareSearch(name);
    router.push("/student-development?view=care");
  };

  const handleLogout = async () => {
    await logout();
    router.replace(UNAUTHENTICATED_PATH);
  };

  const handleReminderSubmit = async () => {
    if (!reminderMessage.trim()) {
      return;
    }

    const hasSpecificTarget = Boolean(selectedReminderTarget.id);

    setIsSendingReminder(true);
    setServerError("");

    try {
      if (!sendViaAppNotification && !sendViaEmail) {
        setToast({
          show: true,
          message: "เลือกอย่างน้อยหนึ่งช่องทางแจ้งเตือน",
          tone: "info",
        });
        return;
      }

      const response = await api.post<ReminderDelivery>(
        "/api/student-development/screening-reminders",
        {
          message: reminderMessage.trim(),
          studentUserIds: hasSpecificTarget ? [selectedReminderTarget.id] : reminderRecipientIds ?? undefined,
          waveId: reminderRoundId ?? undefined,
          sendInApp: sendViaAppNotification,
          sendEmail: sendViaEmail,
        }
      );

      setShowReminderModal(false);
      setSelectedReminderTarget(emptyPendingStudent);
      setToast({
        show: true,
        ...getReminderDeliveryFeedback(response.data),
      });
      await loadDashboard();
    } catch (error) {
      const message = getApiErrorMessage(error, "ไม่สามารถส่งแจ้งเตือนได้");
      setServerError(message);
      setToast({
        show: true,
        message,
        tone: "error",
      });
    } finally {
      setIsSendingReminder(false);
    }
  };

  const handleUpdateWelfareStatus = async (
    referralId: string,
    status: WelfareReferralStatus,
    extras?: CaseStatusExtras
  ): Promise<boolean> => {
    if (isUpdatingWelfare) {
      return false;
    }

    setIsUpdatingWelfare(true);
    setServerError("");

    try {
      await api.patch(`/api/student-development/referrals/${referralId}/status`, {
        status,
        ...(extras?.staffNote ? { staffNote: extras.staffNote } : {}),
        ...(extras?.closedReason ? { closedReason: extras.closedReason } : {}),
        ...(extras?.advisorMessage ? { advisorMessage: extras.advisorMessage } : {}),
      });
      await loadDashboard();
      setCaseRevision((value) => value + 1);
      setToast({
        show: true,
        message:
          status === "ACCEPTED"
            ? "รับเคสแล้ว"
            : status === "CLOSED"
              ? "ปิดเคสแล้ว"
              : "บันทึกสถานะเคสแล้ว",
        tone: "success",
      });
      return true;
    } catch (error) {
      const message = getApiErrorMessage(error, "ไม่สามารถบันทึกสถานะเคสได้");
      setServerError(message);
      setToast({
        show: true,
        message,
        tone: "error",
      });
      return false;
    } finally {
      setIsUpdatingWelfare(false);
    }
  };

  /** รับช่วงเคสส่งต่อจากเพื่อนร่วมทีม */
  const handleClaimWelfare = async (referralId: string, staffNote?: string) => {
    if (isUpdatingWelfare) {
      return;
    }

    setIsUpdatingWelfare(true);
    setServerError("");

    try {
      await api.post(`/api/student-development/referrals/${referralId}/claim`, staffNote ? { staffNote } : {});
      await loadDashboard();
      setCaseRevision((value) => value + 1);
      setToast({
        show: true,
        message: "รับช่วงเคสแล้ว",
        tone: "success",
      });
    } catch (error) {
      const message = getApiErrorMessage(error, "ไม่สามารถรับช่วงเคสได้");
      setServerError(message);
      setToast({
        show: true,
        message,
        tone: "error",
      });
    } finally {
      setIsUpdatingWelfare(false);
    }
  };

  const openedCase = welfareTasks.find((task) => task.id === openCaseId) ?? null;
  const openCase = (caseId: string) => {
    if (!welfareTasks.some((task) => task.id === caseId)) return false;
    setOpenCaseId(caseId);
    return true;
  };
  /** รับแล้วเปิดเคสต่อทันที จะได้เห็นเหตุผล เบอร์ติดต่อ และปุ่มบันทึก */
  const acceptCase = async (caseId: string) => {
    if (await handleUpdateWelfareStatus(caseId, "ACCEPTED")) setOpenCaseId(caseId);
  };

  if (loading) {
    return <PageLoader label="กำลังตรวจสอบบัญชี" />;
  }

  if (!user || !hasRole(user, "STUDENT_DEVELOPMENT")) return null;

  const navSections = (
    <>
      <StaffSidebarSection title="งานประจำวัน">
        <StaffSidebarNavButton
          active={activeView === "dashboard"}
          icon={<LayoutDashboard size={20} />}
          label="งานวันนี้"
          onClick={() => navigateTo("dashboard")}
        />
        <StaffSidebarNavButton
          active={activeView === "care"}
          icon={<BellPlus size={20} />}
          label="รายชื่อนักศึกษา"
          onClick={() => navigateTo("care")}
        />
        <StaffSidebarNavButton
          active={activeView === "tracking"}
          icon={<Users size={20} />}
          label="ติดตามการทำแบบประเมิน"
          onClick={() => navigateTo("tracking")}
        />
        <StaffSidebarNavButton
          active={activeView === "teachers"}
          badge={waitingConsultations || undefined}
          icon={<MessagesSquare size={20} />}
          label={CONSULTATION_SIDES.STUDENT_DEVELOPMENT.title}
          onClick={() => navigateTo("teachers")}
        />
      </StaffSidebarSection>

      <StaffSidebarSection title="ผลคัดกรองและเคส">
        <StaffSidebarNavButton
          active={activeView === "monitor"}
          badge={contactFirst?.length || undefined}
          icon={<Activity size={20} />}
          label="ติดตามเคส"
          onClick={() => navigateTo("monitor")}
        />
        <StaffSidebarNavButton
          active={activeView === "wellness"}
          icon={<ClipboardCheck size={20} />}
          label="สรุปกลุ่มเสี่ยง"
          onClick={() => navigateTo("wellness")}
        />
      </StaffSidebarSection>

      <StaffSidebarSection title="แบบสอบถามและสื่อ">
        <StaffSidebarNavButton
          active={activeView === "surveys"}
          icon={<SquarePen size={20} />}
          label="แบบสอบถาม"
          onClick={() => navigateTo("surveys")}
        />
        <StaffSidebarNavButton active={evaluationView} icon={<ClipboardList size={20} />}
          label="แบบประเมินความพึงพอใจ" onClick={() => navigateTo("evaluations")} />
        <StaffSidebarNavButton
          active={activeView === "publicity"}
          icon={<Images size={20} />}
          label="สื่อประชาสัมพันธ์"
          onClick={() => navigateTo("publicity")}
        />
        <StaffSidebarNavButton
          active={activeView === "announcements"}
          icon={<Megaphone size={20} />}
          label="ป๊อปอัปประกาศ"
          onClick={() => navigateTo("announcements")}
        />
      </StaffSidebarSection>

    </>
  );

  const actionToast = resolveActionToastPresentation({
    message: toast.message,
    tone: toast.tone,
  });

  return (
    <div className="flex min-h-screen bg-[#F4F7FB] font-sans text-slate-800">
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
          <div className="mx-auto max-w-7xl pb-10">
            {serverError && needsDashboard ? <InlineAlert className="mb-6 rounded-2xl">{serverError}</InlineAlert> : null}
            {profileView ? <AccountProfileSettings /> : null}
            {activeView === "care" ? (
              <StudentCareView
                key={careSearch}
                risk={requestedRisk}
                initialSearch={careSearch}
                onRiskChange={(risk) => router.replace(`/student-development?view=care${risk ? `&risk=${risk}` : ""}`)}
              />
            ) : null}
            {needsDashboard && !initialDashboardReady && (
              <InlineLoader variant={activeView === "dashboard" ? "dashboard-panels" : "table"} label="กำลังโหลดข้อมูลงานพัฒนานักศึกษา" />
            )}

            {initialDashboardReady && activeView === "dashboard" && (
              <DashboardView
                currentUserId={user.id}
                waitingConsultations={waitingConsultations}
                onOpenConsultations={() => navigateTo("teachers")}
                openRounds={screeningMeta.openWaves}
                welfareTasks={welfareTasks}
                contactFirst={contactFirst}
                reviewsFailed={reviewsFailed}
                onReviewsChanged={() => void loadReviews()}
                onOpenReminder={openReminderModal}
                onOpenCase={openCase}
                onOpenTeamCases={openTeamCases}
                onFindStudent={findStudent}
                onOpenTracking={() => navigateTo("tracking")}
              />
            )}
            {initialDashboardReady && activeView === "tracking" && (
              <TrackingView
                filteredPendingStudents={filteredPendingStudents}
                openRounds={screeningMeta.openWaves}
                roundFilter={roundFilter}
                onRoundFilterChange={setRoundFilter}
                searchKeyword={searchKeyword}
                yearFilter={yearFilter}
                yearOptions={yearOptions}
                onOpenReminder={(student, roundId) => openReminderModal(
                  student, roundId, filteredReminderRecipients(filteredPendingStudents, { year: yearFilter, keyword: searchKeyword }),
                )}
                onSearchKeywordChange={setSearchKeyword}
                onYearFilterChange={setYearFilter}
              />
            )}
            {initialDashboardReady && activeView === "wellness" && <WellnessView wellnessActivities={riskInsightCards} unscreenedCount={screeningStats.unscreenedRiskCount} onSelectGroup={openRiskGroup} />}
            {initialDashboardReady && activeView === "monitor" && (
              <CaseStagesView
                stage={caseStage}
                contactCount={contactFirst?.length ?? 0}
                pendingCount={welfareTasks.filter((task) => task.referralStatus === "PENDING").length}
                revision={caseRevision}
                onStageChange={openStage}
                onReviewsChanged={() => void loadReviews()}
                onCaseOpened={() => {
                  setToast({ show: true, message: "เปิดเคสแล้ว", tone: "success" });
                  void loadReviews();
                  void loadDashboard();
                  setCaseRevision((value) => value + 1);
                }}
                onOpenCase={openCase}
              >
                <PendingCases tasks={welfareTasks} busy={isUpdatingWelfare} onAccept={(id) => void acceptCase(id)} onOpen={openCase} />
              </CaseStagesView>
            )}
            {activeView === "teachers" && (
              <StaffConsultationView side="STUDENT_DEVELOPMENT" searchStudents={searchCareStudents} onWaitingChange={setWaitingConsultations} />
            )}
            {activeView === "publicity" && <PublicityView />}
            {activeView === "surveys" && <SurveyManagementView />}
            {activeView === "announcements" && <AnnouncementSettings />}
            {evaluationView && <EvaluationWorkspace canManage />}
          </div>
        </main>
      </div>

      {openedCase ? (
        <CaseDialog
          key={openedCase.id}
          task={openedCase}
          currentUserId={user.id}
          busy={isUpdatingWelfare}
          onClose={() => setOpenCaseId(null)}
          onUpdateStatus={handleUpdateWelfareStatus}
          onClaim={handleClaimWelfare}
          onFollowUpSaved={async () => {
            await loadDashboard();
            setCaseRevision((value) => value + 1);
            setToast({ show: true, message: "บันทึกการติดตามแล้ว", tone: "success" });
          }}
        />
      ) : null}

      {loadingData && needsDashboard && initialDashboardReady && <LoadingStatus />}

      <RoleToast
        description={actionToast.description}
        duration={toast.tone === "success" ? SHORT_TOAST_DURATION_MS : undefined}
        open={toast.show}
        onClose={() => setToast((current) => ({ ...current, show: false }))}
        title={actionToast.title}
        tone={toast.tone}
      />

      {showReminderModal ? (
        <StaffModalOverlay
          panelClassName="max-w-xl"
          labelledBy="reminder-title"
          onEscape={() => setShowReminderModal(false)}
        >
          <div className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-sky-50 to-white" />
          <button
            type="button"
            onClick={() => setShowReminderModal(false)}
            className={UI_DIALOG_CLOSE}
            aria-label="ปิด"
          >
            <X className="h-4 w-4" strokeWidth={2} />
          </button>

          <div className="relative px-6 pb-2 pt-8 sm:px-8 sm:pt-9">
            <div className="flex flex-col items-center text-center">
              <div
                className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#0057A8] text-white shadow-[0_10px_20px_-8px_rgba(0,87,168,0.4)]"
                aria-hidden
              >
                <Megaphone className="h-5 w-5" strokeWidth={2.25} />
              </div>
              <h2 id="reminder-title" className="mt-4 text-lg font-bold text-slate-900 sm:text-xl">ส่งแจ้งเตือนนักศึกษา</h2>
              <p className="mt-2 text-sm text-slate-600">
                {selectedReminderTarget.id
                  ? `ผู้รับ: ${selectedReminderTarget.name}`
                  : reminderRecipientIds
                    ? `ผู้รับ: ${reminderRecipientIds.length} คนตามที่กรองไว้${reminderRound ? ` ที่ยังไม่ทำ “${formatRoundName(reminderRound)}”` : ""}`
                  : reminderRound
                    ? `ผู้รับ: ${reminderRound.pending} คนที่ยังไม่ทำ “${formatRoundName(reminderRound)}”`
                    : `ผู้รับ: นักศึกษาที่ค้างประเมินทั้งหมด ${screeningStats.pending} คน`}
              </p>
            </div>
          </div>

          <div className="relative min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-4 sm:px-8">
            <div>
              <p className="text-xs font-semibold text-slate-600">ช่องทาง</p>
              <div className="mt-3 flex flex-col gap-3 sm:flex-row">
                <label className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-medium text-slate-700">
                  <AnimatedCheckbox
                    checked={sendViaAppNotification}
                    onChange={(event) => setSendViaAppNotification(event.target.checked)}
                  />
                  แจ้งเตือนในแอป
                </label>
                <label className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-medium text-slate-700">
                  <AnimatedCheckbox
                    checked={sendViaEmail}
                    onChange={(event) => setSendViaEmail(event.target.checked)}
                  />
                  อีเมลมหาวิทยาลัย
                </label>
              </div>
            </div>

            <div>
              <p className="text-xs font-semibold text-slate-600">ข้อความ</p>
              <textarea
                rows={5}
                value={reminderMessage}
                onChange={(event) => setReminderMessage(event.target.value)}
                className="mt-3 w-full rounded-xl border border-slate-200 bg-white p-4 text-sm leading-6 text-slate-700 outline-none transition focus:border-[#0057A8]/40 focus:ring-4 focus:ring-[#0057A8]/10"
              />
            </div>
          </div>

          <div className="relative flex flex-col-reverse gap-2.5 px-6 pb-6 pt-2 sm:flex-row sm:justify-center sm:px-8 sm:pb-7">
            <button
              type="button"
              onClick={() => setShowReminderModal(false)}
              className={`${UI_DIALOG_CANCEL} sm:min-w-[7rem]`}
            >
              ยกเลิก
            </button>
            <button
              type="button"
              disabled={isSendingReminder || (!sendViaAppNotification && !sendViaEmail)}
              onClick={() => void handleReminderSubmit()}
              className={UI_DIALOG_PRIMARY}
            >
              <Send className="h-4 w-4" />
              ยืนยันการส่งข้อความ
            </button>
          </div>
        </StaffModalOverlay>
      ) : null}
    </div>
  );
}

export default function StudentDevelopmentDashboardPage() {
  return (
    <Suspense fallback={<PageLoader />}>
      <StudentDevelopmentDashboardContent />
    </Suspense>
  );
}
