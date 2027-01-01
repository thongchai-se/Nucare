"use client";

import { useAppointmentDay } from "@/hooks/use-appointment-day";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ADVISOR_APPOINTMENT_TOPIC } from "@/lib/student-dashboard";
import { ConsultationTeacherCardRow } from "@/components/consultation-teacher-card";
import { AppDialogShell } from "@/components/ui/app-dialog-shell";
import { ConsultationImageChoice } from "@/components/student/consultation-image-choice";
import { StudentDevelopmentRequest } from "@/components/student/student-development-request";
import { StudentTaskHeader } from "@/components/student/student-task-header";
import { STUDENT_CHAT_PORTRAITS } from "@/components/student-chat/types";
import { useSearchParams } from "next/navigation";
import { isAxiosError } from "axios";
import { z } from "zod";
import {
  CircleEllipsis,
  ClipboardList,
  HeartHandshake,
  RefreshCw,
  Search,
  Send,
  X,
} from "lucide-react";
import { getNameInitials } from "@/lib/name-prefix";
import { useSiteSettings } from "@/context/site-settings.context";
import { RoleToast, type RoleToastTone } from "@/components/role-toast";
import { StudentPageShell } from "@/components/student-page-shell";
import { InlineAlert } from "@/components/ui/inline-alert";
import { ListPaginationFooter } from "@/components/ui/list-pagination-footer";
import { InlineLoader, SkeletonBlock, SkeletonRegion } from "@/components/ui/page-loader";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { PromptDialog } from "@/components/ui/prompt-dialog";
import { useListPagination } from "@/hooks/use-list-pagination";
import api from "@/lib/axios";
import { promptForHealthConsent } from "@/lib/student-privacy";
import { studentConsultationPath } from "@/lib/open-consultation";
import { STATUS_BADGE_COMPACT } from "@/lib/status-badge";
import {
  UI_STATUS_ACTIVE,
  UI_STATUS_DONE,
  UI_STATUS_CANCEL,
  UI_STATUS_NEUTRAL,
  UI_STATUS_SCHEDULED,
  UI_DIALOG_CLOSE,
} from "@/lib/ui-classes";
import styles from "./advisor.module.css";
import type { StudentStaffMeeting } from "@/lib/appointment-calendar";
import { StudentAppointmentsCalendar } from "@/components/student/student-appointments-calendar";
import {
  STUDENT_CANCEL_REASONS,
  consultationClosedBadgeClassName,
  consultationClosedStatusLabel,
  presentCloseNoteForStudent,
} from "@/lib/consultation-close";
import {
  STUDENT_LIST_PREVIEW_LIMIT,
  counselingRequestText,
  getAppointmentMeetingUrl,
  hasOpenStudentConsultation,
  resolveAppointmentLocation,
  sanitizeStudentFacingNote,
  type StudentMentalHealthAppointmentPreview,
} from "@/lib/student-consultation-inbox";
import {
  type ConsultationTeachersResponse,
  type StudentCareTeamMember,
  type StudentConsultationRequest,
  type StudentCounselingRequest,
  type StudentSpecialist,
  canStudentCancelConsultation,
  consultationStatusMeta,
  defaultConsultationTopics,
  defaultPreferredChannels,
  formatThaiDateTime,
  getApiErrorMessage,
  normalizePreferredChannelOptions,
  resolvePreferredChannelLabel,
} from "@/lib/student-dashboard";

type SpecialistHistoryItem = {
  id: string;
  providerName: string;
  updatedAt: string;
  scheduledAt: string;
  status: "AWAITING_OUTCOME" | "COMPLETED" | "NO_SHOW" | "CANCELLED";
};

const specialistStatusMeta = {
  AWAITING_OUTCOME: consultationStatusMeta.AWAITING_OUTCOME,
  COMPLETED: { label: "พบแล้ว", className: UI_STATUS_DONE },
  NO_SHOW: { label: "ไม่มาตามนัด", className: UI_STATUS_NEUTRAL },
  CANCELLED: { label: "ยกเลิก", className: UI_STATUS_CANCEL },
} satisfies Record<SpecialistHistoryItem["status"], { label: string; className: string }>;

type StudentToastState = {
  description: string;
  open: boolean;
  title: string;
  tone: RoleToastTone;
};

const appointmentChannelSchema = z.enum(["ONLINE", "IN_PERSON"]);

const advisorRequestFormSchema = z.strictObject({
  teacherId: z.string().trim().min(1),
  teacherKind: z.enum(["ADVISOR", "INSTRUCTOR"]),
  topic: z.string().trim().min(1),
  preferredChannel: appointmentChannelSchema,
  note: z.string().trim().max(1200).optional(),
});

const specialistRequestFormSchema = z.strictObject({
  specialistId: z.string().trim().min(1).max(100),
  preferredChannel: appointmentChannelSchema,
  note: z.string().trim().max(2000).optional(),
});

type ConsultationChannel = "advisor" | "instructor" | "specialist";
type ConsultationDialog = { channel: ConsultationChannel; directoryOnly: boolean };

const consultationPathways = {
  advisor: {
    chooseLabel: "อาจารย์ที่ปรึกษา",
    directoryLabel: "ดูรายชื่ออาจารย์ที่ปรึกษา",
    emptyLabel: "ยังไม่มีรายชื่ออาจารย์ที่ปรึกษาของคุณในระบบ",
    description: "เรื่องเรียน ฝึกงาน และการใช้ชีวิตในคณะ",
    image: "/student-advisor/appointment-advisor.webp",
  },
  specialist: {
    chooseLabel: "ผู้เชี่ยวชาญ",
    directoryLabel: "ดูรายชื่อผู้เชี่ยวชาญ",
    emptyLabel: "ยังไม่มีผู้เชี่ยวชาญเปิดรับคำขอในระบบ",
    description: "เรื่องความเครียด ความรู้สึก และความสัมพันธ์",
    image: "/student-advisor/appointment-specialist.webp",
  },
} as const;

const aiPersonas = [
  { id: "peer-male", name: "พี่ต้น", description: "คุยสั้น ๆ แบบเพื่อนที่ใจเย็น" },
  { id: "peer-female", name: "พี่เมย์", description: "ค่อย ๆ ฟังและชวนเล่าต่อ" },
] as const;

const advisorPath = "/student/advisor";

const overviewChoices = [
  {
    title: "แชทข้อความกับ AI",
    description: "พิมพ์คุยกับพี่ต้นหรือพี่เมย์",
    image: STUDENT_CHAT_PORTRAITS["peer-male"],
    imagePosition: "center 18%",
    href: `${advisorPath}?choose=ai`,
  },
  {
    title: "แชทข้อความกับผู้เชี่ยวชาญ",
    description: "เข้าคิวแชทแบบระบุหรือไม่ระบุตัวตน",
    image: "/student-advisor/mode-identified.webp",
    href: studentConsultationPath,
  },
  {
    title: "ขอนัดหมาย",
    description: "พบตัวหรือคอลออนไลน์ตามวันเวลาที่นัด",
    image: "/student-advisor/consultation-room.webp",
    imagePosition: "center 60%",
    href: `${advisorPath}?choose=appointment`,
  },
] as const;

function ConsultationProviderOption({
  channel,
  providers,
  directoryOnly,
  onChoose,
}: {
  channel: Exclude<ConsultationChannel, "instructor">;
  providers: readonly StudentSpecialist[];
  directoryOnly: boolean;
  onChoose: (providerId: string | undefined, trigger: HTMLButtonElement) => void;
}) {
  const pathway = consultationPathways[channel];
  const unavailable = providers.length === 0;

  return (
    <ConsultationImageChoice
      title={directoryOnly ? pathway.directoryLabel : pathway.chooseLabel}
      description={unavailable ? pathway.emptyLabel : pathway.description}
      image={pathway.image}
      disabled={unavailable}
      onClick={(event) => onChoose(providers.length === 1 ? providers[0].id : undefined, event.currentTarget)}
    />
  );
}

function StudentAdvisorContent() {
  const appointmentDay = useAppointmentDay();
  const { settings: { studentAiChatEnabled } } = useSiteSettings();
  const searchParams = useSearchParams();
  const teacherFromQuery = searchParams.get("teacher")?.trim() || "";
  const choice = searchParams.get("choose");
  const showingAppointmentOptions = choice === "appointment" || Boolean(teacherFromQuery);
  const showingAiOptions = choice === "ai" && !showingAppointmentOptions;
  const showingOverview = !showingAiOptions && !showingAppointmentOptions;
  const [loadingData, setLoadingData] = useState(true);
  const [refreshingStatus, setRefreshingStatus] = useState(false);
  const [serverError, setServerError] = useState("");
  const [toast, setToast] = useState<StudentToastState>({
    open: false,
    tone: "success",
    title: "",
    description: "",
  });
  const [careTeam, setCareTeam] = useState<StudentCareTeamMember[]>([]);
  const [consultationRequests, setConsultationRequests] = useState<StudentConsultationRequest[]>([]);
  const [openAdvisorConsultation, setOpenAdvisorConsultation] = useState<Pick<StudentConsultationRequest, "id" | "status"> | null>(null);
  const [specialistHistory, setSpecialistHistory] = useState<SpecialistHistoryItem[]>([]);
  const [mentalHealthAppointments, setMentalHealthAppointments] = useState<
    StudentMentalHealthAppointmentPreview[]
  >([]);
  const [staffMeetings, setStaffMeetings] = useState<StudentStaffMeeting[]>([]);
  const [escalationHours, setEscalationHours] = useState<number | null>(null);
  const [specialists, setSpecialists] = useState<StudentSpecialist[]>([]);
  const [loadingProviders, setLoadingProviders] = useState(true);
  const [providerError, setProviderError] = useState("");
  const [specialistRequest, setSpecialistRequest] = useState<StudentCounselingRequest | null>(null);
  const [pendingSpecialistCancelId, setPendingSpecialistCancelId] = useState<string | null>(null);
  const [cancellingSpecialistRequest, setCancellingSpecialistRequest] = useState(false);
  const [pendingAppointment, setPendingAppointment] = useState<StudentMentalHealthAppointmentPreview | null>(null);
  const [cancellingSpecialistAppointment, setCancellingSpecialistAppointment] = useState(false);
  const [consultationTopics, setConsultationTopics] = useState(defaultConsultationTopics);
  const [preferredChannels, setPreferredChannels] = useState(defaultPreferredChannels);
  const [selectedProviderId, setSelectedProviderId] = useState("");
  const [providerSearch, setProviderSearch] = useState("");
  const [instructors, setInstructors] = useState<StudentSpecialist[]>([]);
  const [instructorSearchState, setInstructorSearchState] = useState<"loading" | "ready" | "error">("loading");
  const [instructorSearchRetry, setInstructorSearchRetry] = useState(0);
  const [selectedConsultationTopic, setSelectedConsultationTopic] = useState(defaultConsultationTopics[0]);
  const [preferredConsultationChannel, setPreferredConsultationChannel] = useState("");
  const [consultationNote, setConsultationNote] = useState("");
  const [consultationDialog, setConsultationDialog] = useState<ConsultationDialog | null>(null);
  const consultationTrigger = useRef<HTMLButtonElement | null>(null);
  const [isSubmittingConsultation, setIsSubmittingConsultation] = useState(false);
  const [consultationError, setConsultationError] = useState("");
  const [didAutoOpenTeacher, setDidAutoOpenTeacher] = useState(false);
  const [cancellingRequestId, setCancellingRequestId] = useState<string | null>(null);
  const [pendingCancelRequestId, setPendingCancelRequestId] = useState<string | null>(null);

  const loadAdvisorPage = useCallback(async (showLoader: boolean) => {
    if (showLoader) {
      setLoadingData(true);
      setServerError("");
    }
    try {
      const { data } = await api.get<{
        openAdvisorConsultation?: Pick<StudentConsultationRequest, "id" | "status"> | null;
        openCounselingReferral?: StudentCounselingRequest | null;
        consultationRequests?: StudentConsultationRequest[];
        mentalHealthAppointmentHistory?: SpecialistHistoryItem[];
        mentalHealthAppointments?: StudentMentalHealthAppointmentPreview[];
        staffMeetings?: StudentStaffMeeting[];
      }>("/api/student/dashboard");

      setOpenAdvisorConsultation(data.openAdvisorConsultation ?? null);
      setSpecialistRequest(data.openCounselingReferral ?? null);
      setConsultationRequests(data.consultationRequests ?? []);
      setSpecialistHistory(data.mentalHealthAppointmentHistory ?? []);
      setMentalHealthAppointments(data.mentalHealthAppointments ?? []);
      setStaffMeetings(data.staffMeetings ?? []);
      return true;
    } catch (error) {
      setServerError(getApiErrorMessage(error, "ไม่สามารถโหลดข้อมูลที่ปรึกษาได้"));
      return false;
    } finally {
      if (showLoader) setLoadingData(false);
    }
  }, []);

  /** โหลดสถานะล่าสุดโดยคงข้อมูลบนหน้า และแจ้งผลทันทีหลังโหลดเสร็จ */
  const handleRefreshStatus = async () => {
    if (refreshingStatus) return;
    setRefreshingStatus(true);
    setServerError("");
    const loaded = await loadAdvisorPage(false);
    setRefreshingStatus(false);
    setToast({
      open: true,
      tone: loaded ? "success" : "error",
      title: loaded ? "อัปเดตสถานะแล้ว" : "อัปเดตสถานะไม่สำเร็จ",
      description: loaded ? "" : "กรุณาลองใหม่",
    });
  };

  useEffect(() => {
    if (showingAiOptions) return;
    void loadAdvisorPage(true);
  }, [appointmentDay, loadAdvisorPage, showingAiOptions]);

  const hasOpenConsultation = hasOpenStudentConsultation(openAdvisorConsultation ? [openAdvisorConsultation, ...consultationRequests] : consultationRequests);
  const consultationBlocked = hasOpenConsultation || Boolean(specialistRequest);
  // นัดที่อาจารย์เป็นคนเริ่มไม่กั้นการขอพบผู้เชี่ยวชาญ
  const specialistBlocked = Boolean(specialistRequest) || hasOpenStudentConsultation(consultationRequests.filter(({ topic }) => topic !== ADVISOR_APPOINTMENT_TOPIC));
  const specialistAccepted = specialistRequest?.status === "ACCEPTED";
  const specialistName = specialistRequest?.provider?.name;

  const loadProviders = useCallback(async (signal?: AbortSignal) => {
    setLoadingProviders(true);
    setProviderError("");
    try {
      const { data } = await api.get<ConsultationTeachersResponse>("/api/student/consultation-teachers", { signal });
      setCareTeam((data.teachers ?? []).filter((teacher) => teacher.isAssignedAdvisor));
      setSpecialists(data.specialists ?? []);
      setEscalationHours(data.specialistRequestEscalationHours);
      setConsultationTopics(data.topics?.length ? data.topics : defaultConsultationTopics);
      setPreferredChannels(normalizePreferredChannelOptions(data.preferredChannels));
    } catch (error) {
      if (!signal?.aborted) setProviderError(getApiErrorMessage(error, "โหลดรายชื่อผู้ให้คำปรึกษาไม่สำเร็จ"));
    } finally {
      if (!signal?.aborted) setLoadingProviders(false);
    }
  }, []);

  useEffect(() => {
    if (!showingAppointmentOptions) {
      setConsultationDialog(null);
      return;
    }
    const controller = new AbortController();
    void loadProviders(controller.signal);
    return () => controller.abort();
  }, [loadProviders, showingAppointmentOptions]);

  const openConsultationRequestModal = useCallback((channel: ConsultationChannel, providerId = "", trigger?: HTMLButtonElement) => {
    consultationTrigger.current = trigger ?? null;
    setSelectedProviderId(providerId);
    setProviderSearch("");
    setSelectedConsultationTopic(consultationTopics[0]);
    setPreferredConsultationChannel("");
    setConsultationNote("");
    setConsultationError("");
    if (channel === "instructor") setInstructorSearchState("loading");
    setConsultationDialog({ channel, directoryOnly: channel === "specialist" ? specialistBlocked : consultationBlocked });
    setServerError("");
  }, [consultationBlocked, specialistBlocked, consultationTopics]);

  useEffect(() => {
    if (loadingData || loadingProviders || providerError || didAutoOpenTeacher || !teacherFromQuery) return;
    // ใช้ลิงก์เปิดเพียงครั้งเดียว เพื่อให้ปิดฟอร์มได้แม้ query เดิมยังอยู่
    setDidAutoOpenTeacher(true);
    if (!careTeam.some((teacher) => teacher.id === teacherFromQuery)) {
      setServerError("อาจารย์คนนี้ไม่ได้อยู่ในรายชื่อที่ปรึกษาของคุณ");
      return;
    }
    if (consultationBlocked) {
      setServerError("กรุณาจบหรือยกเลิกคำขอปรึกษาเดิมก่อนส่งคำขอใหม่");
      return;
    }
    openConsultationRequestModal("advisor", teacherFromQuery);
  }, [careTeam, consultationBlocked, didAutoOpenTeacher, loadingData, loadingProviders, openConsultationRequestModal, providerError, teacherFromQuery]);

  const isSpecialistRequest = consultationDialog?.channel === "specialist";
  const isInstructorRequest = consultationDialog?.channel === "instructor";
  const providerLabel = isSpecialistRequest ? "ผู้เชี่ยวชาญ" : isInstructorRequest ? "อาจารย์ผู้สอน" : "อาจารย์ที่ปรึกษา";
  const requestBlocked = isSpecialistRequest ? specialistBlocked : consultationBlocked;
  const directoryOnly = Boolean(consultationDialog?.directoryOnly) || requestBlocked;
  const searchLabel = `ค้นหา${providerLabel}`;
  const consultationNoteLimit = isSpecialistRequest ? 2000 : 1200;
  useEffect(() => {
    if (!isInstructorRequest) return;
    const controller = new AbortController();
    setInstructorSearchState("loading");
    const timer = window.setTimeout(() => {
      void api.get<{ instructors: StudentSpecialist[] }>("/api/student/consultation-teachers", {
        params: { group: "instructors", search: providerSearch.trim() }, signal: controller.signal, timeout: 15_000,
      }).then(({ data }) => {
        if (controller.signal.aborted) return;
        setInstructors(data.instructors);
        setInstructorSearchState("ready");
      }).catch(() => { if (!controller.signal.aborted) setInstructorSearchState("error"); });
    }, 250);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [isInstructorRequest, providerSearch, instructorSearchRetry]);

  const visibleConsultationProviders = useMemo(() => {
    const roster = isSpecialistRequest || isInstructorRequest
      ? (isInstructorRequest ? instructors : specialists).map((specialist) => ({
          ...specialist,
          image: specialist.image ?? null,
          employeeId: null,
          initials: getNameInitials(specialist.name),
          roleLabels: [isInstructorRequest ? "อาจารย์ผู้สอน" : "ผู้เชี่ยวชาญด้านสุขภาพจิต"],
          isAssignedAdvisor: false,
        }))
      : careTeam;
    const query = providerSearch.trim().toLocaleLowerCase("th");
    return query && !isInstructorRequest
      ? roster.filter((provider) =>
          provider.name.toLocaleLowerCase("th").includes(query) ||
          provider.employeeId?.toLowerCase().includes(query)
        )
      : roster;
  }, [careTeam, instructors, isInstructorRequest, isSpecialistRequest, providerSearch, specialists]);
  const selectedProvider = isInstructorRequest && instructorSearchState !== "ready"
    ? undefined : visibleConsultationProviders.find(({ id }) => id === selectedProviderId);

  const pendingCancellation = consultationRequests.find(({ id }) => id === pendingCancelRequestId);
  const cancellingAppointment = pendingCancellation?.status === "SCHEDULED";
  /** ประวัติแยกจากคิวต้องตอบ — เรียงอัปเดตล่าสุด O(n log n) */
  const historyRequests = useMemo(() => {
    return [...consultationRequests, ...specialistHistory]
      .sort(
        (left, right) => new Date(right.updatedAt).getTime() - new Date(left.updatedAt).getTime()
      );
  }, [consultationRequests, specialistHistory]);
  const historyPagination = useListPagination(historyRequests, historyRequests.length, {
    fixedRowsPerPage: STUDENT_LIST_PREVIEW_LIMIT,
  });
  const visibleHistory = historyPagination.pageItems;

  const showRequestToast = (title: string, description = "") => setToast({ open: true, tone: "success", title, description });

  const handleSubmitConsultationRequest = async () => {
    if (isSubmittingConsultation || !consultationDialog || consultationDialog.directoryOnly || !selectedProvider) return;
    if (requestBlocked) {
      setConsultationError("กรุณาจบหรือยกเลิกคำขอปรึกษาเดิมก่อนส่งคำขอใหม่");
      return;
    }

    const note = consultationNote.trim() || undefined;
    const request = isSpecialistRequest
      ? specialistRequestFormSchema.safeParse({ specialistId: selectedProvider.id, preferredChannel: preferredConsultationChannel, note })
      : advisorRequestFormSchema.safeParse({
          teacherId: selectedProvider.id,
          teacherKind: isInstructorRequest ? "INSTRUCTOR" : "ADVISOR",
          topic: selectedConsultationTopic,
          preferredChannel: preferredConsultationChannel,
          note,
        });
    if (!request.success) {
      setConsultationError("กรุณาตรวจสอบข้อมูลคำขอปรึกษา");
      return;
    }

    setIsSubmittingConsultation(true);
    setConsultationError("");

    try {
      if ("specialistId" in request.data) {
        const { data } = await api.post<{ referral: StudentCounselingRequest }>("/api/student/counseling-requests", request.data);
        setSpecialistRequest(data.referral);
      } else {
        const { data } = await api.post<{ request: StudentConsultationRequest }>("/api/student/consultation-requests", request.data);
        setConsultationRequests((current) => [data.request, ...current.filter((item) => item.id !== data.request.id)]);
      }
      setConsultationDialog(null);
      setToast({ open: true, tone: "success", title: "ส่งคำขอปรึกษาแล้ว", description: selectedProvider.name });
    } catch (error) {
      if (promptForHealthConsent(error, () => void handleSubmitConsultationRequest())) return;
      setConsultationError(getApiErrorMessage(error, "ส่งคำขอปรึกษาไม่สำเร็จ"));
      if (isAxiosError(error) && error.response?.status === 409) void loadAdvisorPage(false);
    } finally {
      setIsSubmittingConsultation(false);
    }
  };

  const executeCancelConsultationRequest = async (requestId: string, reason: string) => {
    if (cancellingRequestId) {
      return;
    }

    setCancellingRequestId(requestId);
    setServerError("");
    try {
      const response = await api.post<{ request: StudentConsultationRequest }>(
        `/api/student/consultation-requests/${requestId}/cancel`,
        { reason }
      );
      setConsultationRequests((current) =>
        current.map((item) => (item.id === response.data.request.id ? response.data.request : item))
      );
      if (response.data.request.status === "CANCELLED") {
        setOpenAdvisorConsultation((current) => current?.id === requestId ? null : current);
      }
      setToast({
        open: true,
        tone: "success",
        title: cancellingAppointment ? "ยกเลิกนัดแล้ว" : "ยกเลิกคำขอแล้ว",
        description: "ส่งคำขอปรึกษาใหม่ได้ทันที",
      });
    } catch (error) {
      setServerError(getApiErrorMessage(error, "ไม่สามารถยกเลิกได้"));
    } finally {
      setCancellingRequestId(null);
      setPendingCancelRequestId(null);
    }
  };

  const handleCancelConsultationRequest = (requestId: string) => {
    if (cancellingRequestId) {
      return;
    }
    setPendingCancelRequestId(requestId);
  };

  const cancelSpecialistRequest = async () => {
    if (!pendingSpecialistCancelId || cancellingSpecialistRequest) return;
    setCancellingSpecialistRequest(true);
    setServerError("");
    try {
      await api.post(`/api/student/counseling-requests/${encodeURIComponent(pendingSpecialistCancelId)}/cancel`);
      setPendingSpecialistCancelId(null);
      setSpecialistRequest(null);
      await loadAdvisorPage(false);
      setToast({ open: true, tone: "success", title: "ยกเลิกคำขอปรึกษาแล้ว", description: "" });
    } catch (error) {
      setPendingSpecialistCancelId(null);
      setServerError(getApiErrorMessage(error, "ไม่สามารถยกเลิกคำขอปรึกษาได้"));
      void loadAdvisorPage(false);
    } finally {
      setCancellingSpecialistRequest(false);
    }
  };

  const cancelSpecialistAppointment = async () => {
    if (!pendingAppointment || cancellingSpecialistAppointment) return;
    setCancellingSpecialistAppointment(true);
    setServerError("");
    try {
      await api.post(`/api/student/mental-health-appointments/${encodeURIComponent(pendingAppointment.id)}/cancel`);
      setToast({ open: true, tone: "success", title: "ยกเลิกนัดแล้ว", description: "แจ้งผู้เชี่ยวชาญให้แล้ว" });
    } catch (error) {
      setServerError(getApiErrorMessage(error, "ไม่สามารถยกเลิกนัดได้"));
    } finally {
      setPendingAppointment(null);
      setCancellingSpecialistAppointment(false);
      void loadAdvisorPage(false);
    }
  };

  return (
    <>
      <RoleToast
        description={toast.description}
        open={toast.open}
        onClose={() => setToast((current) => ({ ...current, open: false }))}
        title={toast.title}
        tone={toast.tone}
        zIndexClassName="z-[300]"
      />

      <ConfirmDialog
        open={Boolean(pendingSpecialistCancelId)}
        loading={cancellingSpecialistRequest}
        title="ยกเลิกคำขอปรึกษาผู้เชี่ยวชาญ"
        description="คำขอนี้และนัดที่ยังไม่ถึงจะถูกยกเลิก จากนั้นคุณจะส่งคำขอใหม่ได้"
        confirmLabel="ยืนยันยกเลิกคำขอ"
        cancelLabel="เก็บคำขอไว้"
        onCancel={() => setPendingSpecialistCancelId(null)}
        onConfirm={() => void cancelSpecialistRequest()}
      />

      <ConfirmDialog
        open={Boolean(pendingAppointment)}
        loading={cancellingSpecialistAppointment}
        title="ยกเลิกนัดกับผู้เชี่ยวชาญ"
        description={pendingAppointment
          ? `นัดกับ ${pendingAppointment.providerName} วันที่ ${formatThaiDateTime(pendingAppointment.scheduledAt, "Asia/Bangkok")} เคสของคุณยังเปิดอยู่ ผู้เชี่ยวชาญจะนัดใหม่ให้ได้`
          : undefined}
        confirmLabel="ยืนยันยกเลิกนัด"
        cancelLabel="เก็บนัดไว้"
        onCancel={() => setPendingAppointment(null)}
        onConfirm={() => void cancelSpecialistAppointment()}
      />

      <PromptDialog
        open={Boolean(pendingCancelRequestId)}
        loading={Boolean(pendingCancelRequestId && cancellingRequestId === pendingCancelRequestId)}
        centerTitle={!cancellingAppointment}
        title={cancellingAppointment ? "ยกเลิกนัด" : "ยกเลิกคำขอ"}
        description={cancellingAppointment
          ? "เลือกเหตุผลเพื่อยกเลิกนัดและแจ้งอาจารย์"
          : "เลือกเหตุผลเพื่อยกเลิกคำขอและแจ้งอาจารย์"}
        confirmLabel={cancellingAppointment ? "ยืนยันยกเลิกนัด" : "ยืนยันยกเลิกคำขอ"}
        cancelLabel={cancellingAppointment ? "เก็บนัดไว้" : "เก็บคำขอไว้"}
        selectPlaceholder="เลือกเหตุผลที่ตรงที่สุด"
        options={STUDENT_CANCEL_REASONS.map((reason) => ({
          value: reason,
          label: reason,
        }))}
        onCancel={() => {
          if (!cancellingRequestId) {
            setPendingCancelRequestId(null);
          }
        }}
        onConfirm={(reason) => {
          if (pendingCancelRequestId) {
            void executeCancelConsultationRequest(pendingCancelRequestId, reason);
          }
        }}
      />

      {serverError ? <InlineAlert className="shadow-sm">{serverError}</InlineAlert> : null}

      {showingOverview ? (
        <>
          <header className="space-y-2">
            <h1 id="advisor-heading" className="font-display text-3xl font-medium text-slate-950 sm:text-5xl">ขอคำปรึกษา</h1>
            <p className={`${styles.muted} text-sm leading-6 sm:text-base`}>เลือกพิมพ์แชทในระบบ หรือขอนัดผู้ให้คำปรึกษาที่คุณต้องการ</p>
          </header>
          <section aria-labelledby="advisor-heading" className="grid gap-3 md:grid-cols-3 md:gap-4">
            {overviewChoices.map((item) => <ConsultationImageChoice key={item.href} {...item} overview />)}
          </section>
          <StudentDevelopmentRequest statusOnly onDone={showRequestToast} />
        </>
      ) : showingAiOptions ? (
        <>
          <StudentTaskHeader href={advisorPath} backLabel="กลับหน้าปรึกษา" title="เลือกเพื่อน AI เพื่อแชทข้อความ" />
          {!studentAiChatEnabled ? <InlineAlert tone="info">แชทกับ AI ยังไม่เปิดใช้งาน</InlineAlert> : null}
          <div className="grid grid-cols-2 gap-3 sm:gap-5">
            {aiPersonas.map(({ id, name, description }) => (
              <ConsultationImageChoice key={id} title={name} description={description}
                image={STUDENT_CHAT_PORTRAITS[id]} imagePosition="center 25%" portrait
                {...(studentAiChatEnabled ? { href: `/student/chat?persona=${id}` } : { disabled: true })} />
            ))}
          </div>
        </>
      ) : (
        <>
          <StudentTaskHeader href={advisorPath} backLabel="กลับหน้าปรึกษา" title="ขอนัดหมาย" />
          <section id="contact-team" aria-label="เลือกผู้ให้คำปรึกษา" className="min-w-0">
            <p className={`${styles.muted} mb-3 text-sm leading-6 sm:mb-4`}>เลือกคนที่ต้องการนัด แล้วระบุว่าสะดวกพบตัวหรือคอลออนไลน์</p>
            {loadingData || loadingProviders ? (
              <InlineLoader variant="cards" label="กำลังโหลดรายชื่อผู้ให้คำปรึกษา" className="px-3 py-4" />
            ) : providerError ? (
              <div>
                <InlineAlert>{providerError}</InlineAlert>
                <button type="button" className={`${styles.secondaryAction} mt-3 inline-flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm font-semibold`} onClick={() => void loadProviders()}>
                  <RefreshCw className="size-4" aria-hidden="true" /> โหลดรายชื่ออีกครั้ง
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3 sm:gap-5">
                <ConsultationProviderOption channel="advisor" providers={careTeam} directoryOnly={consultationBlocked}
                  onChoose={(providerId, trigger) => openConsultationRequestModal("advisor", providerId, trigger)} />
                <ConsultationProviderOption channel="specialist" providers={specialists} directoryOnly={specialistBlocked}
                  onChoose={(providerId, trigger) => openConsultationRequestModal("specialist", providerId, trigger)} />
                <button type="button" className={`col-span-2 ${styles.secondaryAction} min-h-11 justify-self-start rounded-full px-4 py-2 text-sm font-semibold`}
                  aria-haspopup="dialog" onClick={(event) => openConsultationRequestModal("instructor", "", event.currentTarget)}>
                  {consultationBlocked ? "ดูรายชื่ออาจารย์ผู้สอน" : "ขอนัดอาจารย์ผู้สอน"}
                </button>
              </div>
            )}
          </section>
          <StudentDevelopmentRequest onDone={showRequestToast} />
        </>
      )}

      {!showingAiOptions && !loadingData && consultationBlocked ? (
        <section aria-label="คำขอปรึกษาของคุณ">
          <div className={`${styles.panel} overflow-hidden rounded-2xl`}>
            <div role="status" className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3 gap-y-2 p-4 sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:gap-x-4 sm:p-5">
              <span className={`${styles.pathwayIcon} grid size-11 place-items-center rounded-xl sm:size-12`} aria-hidden="true">
                {specialistAccepted && specialistName ? (
                  <span className="text-xs font-bold">{getNameInitials(specialistName)}</span>
                ) : specialistRequest ? (
                  <HeartHandshake className="size-5" />
                ) : <CircleEllipsis className="size-5" />}
              </span>
              <div className="min-w-0">
                <h3 className="break-words font-display text-base font-medium leading-snug sm:text-lg">
                  {specialistRequest ? counselingRequestText(specialistRequest).title : specialistBlocked ? "มีคำขอปรึกษาที่กำลังดำเนินการ" : ADVISOR_APPOINTMENT_TOPIC}
                </h3>
                {specialistRequest?.sentBy ? (
                  <p className={`${styles.muted} mt-1 text-sm leading-6 [overflow-wrap:anywhere]`}>{counselingRequestText(specialistRequest).summary}</p>
                ) : null}
                {specialistRequest ? specialistName && specialistName !== specialistRequest.sentBy?.name && (
                  <p className={`${styles.muted} mt-1 text-sm leading-6 [overflow-wrap:anywhere]`}>
                    {specialistAccepted ? specialistRequest.sentBy ? "ผู้ดูแล" : "ผู้ดูแลคำขอ" : "ส่งถึง"}{" "}
                    <span className="font-semibold text-slate-900">{specialistName}</span>
                  </p>
                ) : (
                  <p className={`${styles.muted} mt-1 text-sm leading-6`}>{specialistBlocked ? "ส่งคำขอใหม่ได้เมื่อการปรึกษาครั้งนี้สิ้นสุดหรือถูกยกเลิก" : "ดูวันเวลาได้ด้านล่าง ระหว่างนี้ยังขอพบผู้เชี่ยวชาญได้"}</p>
                )}
                {specialistRequest?.preferredChannel ? (
                  <p className={`${styles.muted} mt-1 text-sm leading-6`}>รูปแบบที่ขอ · {resolvePreferredChannelLabel(specialistRequest.preferredChannel)}</p>
                ) : null}
              </div>
              {specialistRequest ? (
                <span className={`${STATUS_BADGE_COMPACT} ${specialistAccepted ? UI_STATUS_ACTIVE : UI_STATUS_NEUTRAL} col-start-2 justify-self-start px-2 py-1 !text-xs sm:col-start-3 sm:mt-0.5`}>
                  {counselingRequestText(specialistRequest).status}
                </span>
              ) : null}
            </div>
            <div className={`${styles.statusActions} flex flex-col items-stretch gap-2 px-4 py-2.5 min-[360px]:flex-row min-[360px]:flex-wrap min-[360px]:items-center sm:justify-end sm:px-5`}>
              <button
                type="button"
                onClick={() => void handleRefreshStatus()}
                aria-disabled={refreshingStatus}
                className={`${styles.secondaryAction} inline-flex min-h-11 flex-1 items-center gap-2 whitespace-nowrap rounded-lg px-3 text-sm font-semibold aria-disabled:cursor-wait min-[360px]:justify-center sm:flex-none`}
              >
                <RefreshCw className="size-4 shrink-0" aria-hidden />
                {refreshingStatus ? "กำลังอัปเดต…" : "อัปเดตสถานะ"}
              </button>
              {specialistRequest?.canCancel ? (
                <button type="button" onClick={() => setPendingSpecialistCancelId(specialistRequest.id)} className={`${styles.dangerAction} min-h-11 flex-1 whitespace-nowrap rounded-lg px-3 text-left text-sm font-semibold min-[360px]:text-center sm:flex-none`}>
                  ยกเลิกคำขอ
                </button>
              ) : null}
            </div>
          </div>
        </section>
      ) : null}

      {showingOverview && loadingData ? (
        <SkeletonRegion label="กำลังโหลดนัดหมายและประวัติการปรึกษา">
          <div className={styles.layout}>
            <SkeletonBlock className={`${styles.appointments} h-80`} />
            <div className={`${styles.history} space-y-4 rounded-2xl border border-slate-200 bg-white p-5`}>
              <SkeletonBlock className="h-5 w-48 max-w-full" />
              <SkeletonBlock className="h-16 w-full" />
              <SkeletonBlock className="h-16 w-full" />
            </div>
          </div>
        </SkeletonRegion>
      ) : null}
      {showingOverview && !loadingData ? (
        <div className={styles.layout}>
          <StudentAppointmentsCalendar
            today={appointmentDay}
            consultations={consultationRequests}
            mentalHealthAppointments={mentalHealthAppointments}
            staffMeetings={staffMeetings}
            onCancelSpecialist={setPendingAppointment}
            onCancelConsultation={({ id }) => handleCancelConsultationRequest(id)}
            className={`${styles.appointments} scroll-mt-28`}
          />
          <section
            id="consultation-history"
            aria-labelledby="consultation-history-heading"
            tabIndex={-1}
            className={`${styles.panel} ${styles.history} min-w-0 scroll-mt-28 rounded-2xl`}
          >
            <div className="border-b border-[var(--advisor-line)] px-4 py-4 sm:px-5 sm:py-5">
              <h2 id="consultation-history-heading" className="flex items-center justify-between gap-2 font-display text-lg font-medium sm:text-xl">
                ประวัติการปรึกษา <ClipboardList className="size-5 shrink-0" aria-hidden="true" />
              </h2>
            </div>

            {historyRequests.length > 0 ? (
              <div className="divide-y divide-[var(--advisor-line)]">
                {visibleHistory.map((request) => {
                  if ("providerName" in request) {
                    const meta = specialistStatusMeta[request.status];
                    return (
                      <div key={`specialist-${request.id}`} className="flex flex-wrap items-start justify-between gap-3 p-4 sm:p-5">
                        <div>
                          <p className="text-sm font-bold">{formatThaiDateTime(request.scheduledAt, "Asia/Bangkok")}</p>
                          <p className={`${styles.muted} mt-1 text-xs`}>นัดผู้เชี่ยวชาญ · {request.providerName}</p>
                        </div>
                        <span className={`${STATUS_BADGE_COMPACT} ${meta.className}`}>{meta.label}</span>
                      </div>
                    );
                  }
                  const statusMeta = consultationStatusMeta[request.status];
                  const studentNote = sanitizeStudentFacingNote(request.note);
                  const advisorNote = sanitizeStudentFacingNote(request.advisorNote);
                  const location = resolveAppointmentLocation(request);
                  const meetingUrl = request.status === "SCHEDULED" ? getAppointmentMeetingUrl(location) : null;
                  const statusLabel =
                    request.status === "CLOSED" ||
                    request.status === "CANCELLED" ||
                    request.status === "CANCEL_REQUESTED"
                      ? consultationClosedStatusLabel(request.status, request.advisorNote)
                      : statusMeta.label;
                  const statusClassName =
                    request.status === "CLOSED" ||
                    request.status === "CANCELLED" ||
                    request.status === "CANCEL_REQUESTED"
                      ? consultationClosedBadgeClassName(request.status, request.advisorNote)
                      : request.status === "AWAITING_OUTCOME" ? statusMeta.className
                      : request.status === "SCHEDULED" ? UI_STATUS_SCHEDULED
                      : request.status === "ACCEPTED" ? UI_STATUS_ACTIVE : UI_STATUS_NEUTRAL;
                  const closeNoteLabel =
                    request.status === "CLOSED" ||
                    request.status === "CANCELLED" ||
                    request.status === "CANCEL_REQUESTED"
                      ? presentCloseNoteForStudent(advisorNote) || advisorNote
                      : advisorNote;

                  return (
                    <div key={request.id} id={`request-${request.id}`} className="p-4 sm:p-5">
                      <div className="ui-split-row flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                        <div className="min-w-0">
                          {(request.status === "SCHEDULED" || request.status === "AWAITING_OUTCOME") && request.scheduledAt ? (
                            <p className="text-sm font-bold tabular-nums">
                              {formatThaiDateTime(request.scheduledAt, "Asia/Bangkok")}
                            </p>
                          ) : null}
                          <p
                            className={`${
                              (request.status === "SCHEDULED" || request.status === "AWAITING_OUTCOME") && request.scheduledAt
                                ? `mt-0.5 text-xs ${styles.muted}`
                                : "text-sm font-bold"
                            } break-words`}
                          >
                            {request.topic}
                            {location && !meetingUrl ? ` · ${location}` : ""}
                          </p>
                          <p className={`${styles.muted} mt-1 text-xs`}>ถึง {request.teacher.name}</p>
                          {meetingUrl ? (
                            <a href={meetingUrl} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center rounded-sm text-sm font-semibold text-blue-800 underline underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-800">
                              เข้าร่วมนัดออนไลน์<span className="sr-only">กับ {request.teacher.name} (เปิดแท็บใหม่)</span>
                            </a>
                          ) : null}
                          {(request.status === "CLOSED" || request.status === "CANCELLED") && request.scheduledAt ? (
                            <p className={`${styles.muted} mt-1 text-xs`}>
                              นัดที่เคยยืนยัน: {formatThaiDateTime(request.scheduledAt, "Asia/Bangkok")} ({statusLabel})
                            </p>
                          ) : null}
                        </div>
                        <span className={`${STATUS_BADGE_COMPACT} w-fit ${statusClassName}`}>
                          {statusLabel}
                        </span>
                      </div>
                      {studentNote ? (
                        <p className={`${styles.softSurface} mt-3 line-clamp-3 max-w-3xl whitespace-pre-line break-words rounded-lg px-3 py-2 text-sm`}>
                          {studentNote}
                        </p>
                      ) : null}
                      <div className={`${styles.muted} mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs leading-5`}>
                        <p>{request.topic === ADVISOR_APPOINTMENT_TOPIC ? "อาจารย์นัดเมื่อ" : "ส่งคำขอ"}: {formatThaiDateTime(request.createdAt)}</p>
                        <p>อัปเดตล่าสุด: {formatThaiDateTime(request.updatedAt)}</p>
                        {closeNoteLabel ? (
                          <p className="line-clamp-2 min-w-0 basis-full break-words">
                            {request.status === "CANCELLED" || request.status === "CANCEL_REQUESTED"
                              ? "เหตุผลการยกเลิก"
                              : request.status === "CLOSED"
                                ? "หมายเหตุการปิด"
                                : "หมายเหตุจากอาจารย์"}
                            : {closeNoteLabel}
                          </p>
                        ) : null}
                      </div>

                      {canStudentCancelConsultation(request) ? (
                        <div className="mt-3">
                          <button
                            type="button"
                            disabled={cancellingRequestId === request.id}
                            onClick={() => void handleCancelConsultationRequest(request.id)}
                            className={`${styles.dangerAction} inline-flex min-h-11 items-center rounded-lg px-2.5 text-sm font-semibold disabled:opacity-60`}
                          >
                            {cancellingRequestId === request.id ? "กำลังยกเลิก..." : request.status === "SCHEDULED" ? "ยกเลิกนัด" : "ยกเลิก"}
                          </button>
                        </div>
                      ) : null}
                    </div>
                  );
                })}
                {historyPagination.total > 0 ? (
                  <ListPaginationFooter
                    total={historyPagination.total}
                    rangeStart={historyPagination.rangeStart}
                    rangeEnd={historyPagination.rangeEnd}
                    currentPage={historyPagination.currentPage}
                    canGoPrev={historyPagination.canGoPrev}
                    canGoNext={historyPagination.canGoNext}
                    onPrev={() => historyPagination.setCurrentPage((prev) => Math.max(1, prev - 1))}
                    onNext={() => historyPagination.setCurrentPage((prev) => prev + 1)}
                  />
                ) : null}
              </div>
            ) : (
              <p className={`${styles.muted} p-4 text-sm sm:p-5`}>ยังไม่มีคำขอปรึกษาอาจารย์</p>
            )}
          </section>
        </div>
      ) : null}

      {showingAppointmentOptions && consultationDialog ? (
        <AppDialogShell
          labelledBy="consultation-request-title"
          describedBy={directoryOnly ? "consultation-request-restriction" : undefined}
          panelClassName={`${styles.dialog} max-w-xl`}
          fallbackFocusRef={consultationTrigger}
          onEscape={isSubmittingConsultation ? undefined : () => setConsultationDialog(null)}
        >
          <div className="relative shrink-0 border-b border-[var(--advisor-line)] p-5 pr-16">
            <h2 id="consultation-request-title" className="self-center font-display text-lg font-medium sm:text-2xl">
              {directoryOnly ? `รายชื่อ${providerLabel}` : `ขอนัด${providerLabel}`}
            </h2>
            <button
              type="button"
              onClick={() => setConsultationDialog(null)}
              disabled={isSubmittingConsultation}
              className={UI_DIALOG_CLOSE}
              aria-label={directoryOnly ? "ปิดรายชื่อ" : "ปิดคำขอปรึกษา"}
            >
              <X className="size-4" aria-hidden />
            </button>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-5">
            <fieldset disabled={isSubmittingConsultation} className="min-w-0 space-y-5">
              {directoryOnly ? (
                <InlineAlert tone="warning" role="status" className="leading-6">
                  <p id="consultation-request-restriction">ส่งคำขอใหม่ได้เมื่อคำขอเดิมสิ้นสุดหรือถูกยกเลิก</p>
                </InlineAlert>
              ) : null}
              <fieldset className="min-w-0">
                <legend className="mb-2 text-sm font-bold">
                  {directoryOnly ? "ค้นหารายชื่อ" : `เลือก${providerLabel}`}
                </legend>
                <div className="relative mb-2">
                  <Search className={`${styles.muted} pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2`} aria-hidden="true" />
                  <input
                    type="search"
                    aria-label={searchLabel}
                    value={providerSearch}
                    onChange={(event) => {
                      setProviderSearch(event.target.value);
                      if (isInstructorRequest) setSelectedProviderId("");
                    }}
                    placeholder={isSpecialistRequest || isInstructorRequest ? "พิมพ์ชื่อเพื่อค้นหา" : "พิมพ์ชื่อหรือรหัสบุคลากร"}
                    className={`${styles.field} w-full rounded-xl py-3 pl-10 pr-3 text-sm font-medium`}
                  />
                </div>
                {isInstructorRequest && instructorSearchState === "loading" ? (
                  <InlineLoader variant="list" label="กำลังค้นหาอาจารย์ผู้สอน" />
                ) : isInstructorRequest && instructorSearchState === "error" ? (
                  <InlineAlert>โหลดรายชื่อไม่สำเร็จ <button type="button" className="font-semibold underline" onClick={() => setInstructorSearchRetry((n) => n + 1)}>ลองอีกครั้ง</button></InlineAlert>
                ) : visibleConsultationProviders.length === 0 ? (
                  <InlineAlert tone="info" className="leading-6">ไม่พบชื่อที่ตรงกับคำค้นหา</InlineAlert>
                ) : (
                  <ConsultationTeacherCardRow
                    teachers={visibleConsultationProviders}
                    selectedId={directoryOnly ? "" : selectedProviderId}
                    onSelect={directoryOnly ? undefined : setSelectedProviderId}
                  />
                )}
              </fieldset>

              {!directoryOnly && !isSpecialistRequest ? (
                <div className="min-w-0">
                  <label htmlFor="consultation-topic" className="mb-2 block text-sm font-bold">
                    เรื่องที่ต้องการปรึกษา
                  </label>
                  <select
                    id="consultation-topic"
                    value={selectedConsultationTopic}
                    onChange={(event) => setSelectedConsultationTopic(event.target.value)}
                    className={`${styles.field} w-full min-w-0 rounded-xl px-3 py-3 text-sm font-medium`}
                  >
                    {consultationTopics.map((topic) => (
                      <option key={topic} value={topic}>
                        {topic}
                      </option>
                    ))}
                  </select>
                </div>

              ) : null}

              {!directoryOnly ? (
                <>
                  <fieldset aria-describedby="appointment-channel-hint" className="min-w-0">
                    <legend className="mb-2 text-sm font-bold">รูปแบบนัดหมาย</legend>
                    <p id="appointment-channel-hint" className={`${styles.muted} mb-3 text-sm leading-6`}>
                      ผู้ให้คำปรึกษาจะแจ้งวันเวลา พร้อมสถานที่นัดหรือลิงก์สำหรับคอลในปฏิทิน
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      {Object.entries(preferredChannels).map(([value, label]) => (
                        <label key={value} className="block cursor-pointer">
                          <input
                            type="radio"
                            name="appointment-channel"
                            value={value}
                            checked={preferredConsultationChannel === value}
                            onChange={() => setPreferredConsultationChannel(value)}
                            className={`${styles.channelInput} sr-only`}
                          />
                          <span className={`${styles.choice} flex min-h-11 items-center justify-center rounded-xl px-2 py-2 text-sm font-bold`}>
                            {value === "ONLINE" ? `${label} (คอลเสียงหรือวิดีโอ)` : `พบตัว (${label})`}
                          </span>
                        </label>
                      ))}
                    </div>
                  </fieldset>
                  <div>
                    <label htmlFor="consultation-note" className="mb-2 block text-sm font-bold">
                      ข้อความถึงผู้ให้คำปรึกษา <span className={`${styles.muted} font-normal`}>(ไม่บังคับ)</span>
                    </label>
                    <textarea
                      id="consultation-note"
                      value={consultationNote}
                      onChange={(event) => setConsultationNote(event.target.value)}
                      maxLength={consultationNoteLimit}
                      rows={3}
                      placeholder="เช่น เรื่องที่อยากคุย และวันเวลาที่สะดวก"
                      className={`${styles.field} w-full resize-y rounded-xl px-3 py-3 text-sm font-medium`}
                    />
                    <p className={`${styles.muted} mt-1 text-right text-xs`}>{consultationNote.length}/{consultationNoteLimit}</p>
                  </div>
                </>
              ) : null}
            </fieldset>
          </div>

          <div className="shrink-0 border-t border-[var(--advisor-line)] p-5">
            {!directoryOnly && isSpecialistRequest && escalationHours ? (
              <p id="specialist-team-notice" className={`${styles.muted} mb-3 text-sm leading-6`}>
                หากผู้เชี่ยวชาญที่เลือกยังไม่รับคำขอภายใน {escalationHours} ชั่วโมง หรือไม่พร้อมรับคำขอ
                ผู้เชี่ยวชาญคนอื่นในทีมอาจเห็นและรับคำขอของคุณได้
              </p>
            ) : null}
            {consultationError ? <InlineAlert className="mb-3">{consultationError}</InlineAlert> : null}
            <div className="flex flex-col-reverse gap-3 sm:flex-row">
              <button
                type="button"
                onClick={() => setConsultationDialog(null)}
                disabled={isSubmittingConsultation}
                className={`${styles.quietButton} min-h-11 w-full rounded-full px-4 py-2.5 text-sm font-semibold disabled:opacity-60 ${directoryOnly ? "sm:ml-auto sm:w-auto" : "sm:w-1/3"}`}
              >
                {directoryOnly ? "ปิด" : "ยกเลิก"}
              </button>
              {!directoryOnly ? (
                <button
                  type="button"
                  onClick={handleSubmitConsultationRequest}
                  aria-describedby={isSpecialistRequest ? "specialist-team-notice" : undefined}
                  disabled={isSubmittingConsultation || requestBlocked || !selectedProvider || !preferredConsultationChannel || (isSpecialistRequest && !escalationHours)}
                  className={`${styles.filledButton} flex min-h-11 w-full items-center justify-center gap-2 rounded-full px-4 py-2.5 text-sm font-bold disabled:cursor-not-allowed disabled:opacity-60 sm:w-2/3`}
                >
                  {isSubmittingConsultation ? (
                    <>
                      <span className="loader size-4" />
                      กำลังส่งคำขอ...
                    </>
                  ) : (
                    <>
                      <Send className="size-4" aria-hidden="true" />
                      ส่งคำขอนัด
                    </>
                  )}
                </button>
              ) : null}
            </div>
          </div>
        </AppDialogShell>
      ) : null}
    </>
  );
}

export default function StudentAdvisorPage() {
  return (
    <StudentPageShell activePage="advisor" canvasClassName={styles.canvas} contentClassName="mx-auto max-w-7xl space-y-4 pb-16 sm:space-y-6 xl:pb-12">
      {({ user }) => (
        <Suspense
          fallback={<InlineLoader label="กำลังโหลดหน้าปรึกษา" />}
        >
          <StudentAdvisorContent key={user.id} />
        </Suspense>
      )}
    </StudentPageShell>
  );
}
