"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Bot, CalendarClock, ChevronRight, CircleCheck, ClipboardList, MessagesSquare } from "lucide-react";
import { useSiteSettings } from "@/context/site-settings.context";
import { StudentPageShell } from "@/components/student-page-shell";
import { StudentEmergencyHelp } from "@/components/student-emergency-help";
import { StudentAppointmentsCalendar, StudentAppointmentsSkeleton } from "@/components/student/student-appointments-calendar";
import { StudentPendingRequestCard } from "@/components/student/student-pending-request-card";
import { StudentDevCarousel } from "@/components/student/student-dev-carousel";
import { StudentUpdatesSection } from "@/components/student/student-updates";
import { StudentFeatureHero } from "@/components/student/student-feature-hero";
import { SiteAnnouncementDialog } from "@/components/site-announcement-dialog";
import { useServiceEvaluationPopup } from "@/components/service-evaluation/evaluation-popup";
import { InlineAlert } from "@/components/ui/inline-alert";
import { InlineLoader } from "@/components/ui/page-loader";
import { useAnnouncementVisibility } from "@/hooks/use-announcement-visibility";
import { useAppointmentDay } from "@/hooks/use-appointment-day";
import { getApiErrorMessage } from "@/lib/api-error";
import api from "@/lib/axios";
import { getStudentPopupSnoozeDays, type StudentAnnouncementView } from "@/lib/site-announcements";
import { STATUS_BADGE_COMPACT } from "@/lib/status-badge";
import {
  resolveStudentHomePendingRequest,
  type StudentMentalHealthAppointmentPreview,
} from "@/lib/student-consultation-inbox";
import type {
  ActiveStudentSurveyResponse,
  StudentConsultationRequest,
  StudentCounselingRequest,
} from "@/lib/student-dashboard";
import {
  resolveAssessmentReminderPopup,
  type PendingSurveyForPopup,
  type StudentHomeAlertDto,
} from "@/lib/student-home-alerts";
import { getPendingStudentSurveys, getStudentSurveyHref, getSurveyClosesAtLabel, STUDENT_ASSESSMENT_PATH, type StudentSurveyItem } from "@/lib/student-survey";
import { UI_BUTTON_PRIMARY, UI_BUTTON_SECONDARY, UI_STATUS_ACTIVE } from "@/lib/ui-classes";

type StudentDashboardResponse = {
  consultationRequests?: StudentConsultationRequest[];
  openCounselingReferral?: StudentCounselingRequest | null;
  mentalHealthAppointments?: StudentMentalHealthAppointmentPreview[];
  alerts?: StudentHomeAlertDto[];
};

type StudentHomeSurveyResponse = ActiveStudentSurveyResponse & {
  studentAnnouncement?: StudentAnnouncementView;
};

type HomeSection<T> = { data: T; error?: never } | { data?: never; error: string };

const advisorPath = "/student/advisor";
const sectionClass = "min-w-0 rounded-2xl border border-slate-200 bg-white p-4 sm:p-6";
const focusRing = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0057A8]";

export default function StudentDashboardPage() {
  return (
    <StudentPageShell activePage="home" compact>
      {({ user }) => <StudentHome key={user.id} studentId={user.id} needsPhone={!user.phone || !user.guardianPhone} />}
    </StudentPageShell>
  );
}

function StudentHome({ studentId, needsPhone }: { studentId: string; needsPhone: boolean }) {
  const appointmentDay = useAppointmentDay();
  const serviceEvaluationPopup = useServiceEvaluationPopup();
  const { settings: { studentAiChatEnabled } } = useSiteSettings();
  const [surveyState, setSurveyState] = useState<HomeSection<StudentSurveyItem[]>>();
  const [appointmentState, setAppointmentState] = useState<HomeSection<StudentDashboardResponse>>();
  const [reload, setReload] = useState(0);
  const [retrying, setRetrying] = useState(false);
  const [announcement, setAnnouncement] = useState<{
    configuration?: StudentAnnouncementView;
    surveys: PendingSurveyForPopup[];
  }>();

  const studentAnnouncement = announcement?.configuration;
  const assessmentReminderSurveys = announcement?.surveys ?? [];
  const announcementRevision = studentAnnouncement?.enabled || assessmentReminderSurveys.length > 0
    ? JSON.stringify([
        studentAnnouncement?.revision ?? "initial",
        assessmentReminderSurveys.map((survey) => survey.waveId ?? survey.id).sort(),
      ])
    : null;
  const announcementVisibility = useAnnouncementVisibility(`student:${studentId}`, announcementRevision);
  const snoozeDays = getStudentPopupSnoozeDays(studentAnnouncement, assessmentReminderSurveys.length > 0);
  const pendingSurveys = surveyState?.data ?? [];
  const activeSurvey = pendingSurveys[0];
  const deadline = activeSurvey ? getSurveyClosesAtLabel(activeSurvey) : null;
  const pendingConsultationRequest = appointmentState?.data
    ? resolveStudentHomePendingRequest(appointmentState.data)
    : null;

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;

    // ให้แต่ละส่วนแสดงผลได้เอง ส่วนแจ้งเตือนต้องใช้ผลจากทั้งสอง API
    const dashboard = api.get<StudentDashboardResponse>("/api/student/dashboard", { signal });
    const surveys = api.get<StudentHomeSurveyResponse>("/api/student/surveys/active?home=1", { signal });

    void dashboard.then(
      ({ data }) => { if (!signal.aborted) setAppointmentState({ data }); },
      (error: unknown) => {
        if (!signal.aborted) setAppointmentState({ error: getApiErrorMessage(error, "โหลดนัดหมายไม่สำเร็จ") });
      },
    );
    void surveys.then(
      ({ data }) => { if (!signal.aborted) setSurveyState({ data: getPendingStudentSurveys(data) }); },
      (error: unknown) => {
        if (!signal.aborted) setSurveyState({ error: getApiErrorMessage(error, "โหลดแบบประเมินไม่สำเร็จ") });
      },
    );

    void Promise.allSettled([dashboard, surveys]).then(([dashboardResult, surveyResult]) => {
      if (signal.aborted) return;
      setRetrying(false);
      if (dashboardResult.status !== "fulfilled" || surveyResult.status !== "fulfilled") return;

      const surveyPayload = surveyResult.value.data;
      const pendingForPopup: PendingSurveyForPopup[] = getPendingStudentSurveys(surveyPayload).map((survey) => ({
        id: survey.id,
        title: survey.title,
        waveId: "waveId" in survey ? survey.waveId : undefined,
        waveLabel: "waveLabel" in survey ? survey.waveLabel : null,
      }));
      const popup = resolveAssessmentReminderPopup({
        pendingSurveys: pendingForPopup,
        alerts: dashboardResult.value.data.alerts || [],
        policy: surveyPayload.studentAnnouncement,
      });
      setAnnouncement({
        configuration: surveyPayload.studentAnnouncement,
        surveys: popup.show ? popup.pendingSurveys : [],
      });
      void Promise.allSettled(popup.alertsToAcknowledge.map((alert) =>
        api.patch(`/api/alerts/${alert.id}/acknowledge`, undefined, { signal }),
      ));
    });

    return () => controller.abort();
  }, [appointmentDay, reload]);

  const retry = () => {
    if (retrying) return;
    setRetrying(true);
    setReload((current) => current + 1);
  };

  return (
    <>
      <StudentFeatureHero
        title="พื้นที่ดูแลใจ"
        description="เลือกขอคำปรึกษาได้เมื่อคุณพร้อม"
        imageSrc="/home-media/wellbeing/hero-listen.webp"
        imageClassName="object-[center_35%]"
      />

      {announcementVisibility.visible && !serviceEvaluationPopup ? (
        <SiteAnnouncementDialog
          title={studentAnnouncement?.title ?? ""}
          message={studentAnnouncement?.message ?? ""}
          surveys={assessmentReminderSurveys}
          snoozeDays={snoozeDays}
          onClose={() => announcementVisibility.dismiss()}
          onSnooze={() => announcementVisibility.dismiss(snoozeDays)}
        />
      ) : null}

      <div className="grid items-start gap-5 md:grid-cols-[minmax(0,1.45fr)_minmax(18rem,1fr)] lg:gap-6">
        <div className="grid min-w-0 gap-5 lg:gap-6">
          <StudentUpdatesSection className={sectionClass} />
          <section aria-labelledby="home-support">
            <div className="mb-1 flex flex-wrap items-center justify-between gap-x-2">
              <h2 id="home-support" className="font-display text-lg font-medium text-slate-950">ช่องทางดูแลใจ</h2>
              <StudentEmergencyHelp inline />
            </div>
            <div className={studentAiChatEnabled ? "grid gap-2.5 xl:grid-cols-2" : "grid gap-2.5"}>
              <SupportLink href={advisorPath} icon={MessagesSquare} title="ขอคำปรึกษา" description="นัดคุยหรือแชทกับทีมดูแล" />
              {studentAiChatEnabled ? (
                <SupportLink href={`${advisorPath}?choose=ai`} icon={Bot} title="คุยกับเพื่อน AI" description="เลือกคุยกับพี่ต้นหรือพี่เมย์" />
              ) : null}
            </div>
            <StudentPendingRequestCard request={pendingConsultationRequest} href={advisorPath} />
          </section>
          <section id="orientation-survey" aria-labelledby="home-assessments" className={`${sectionClass} scroll-mt-24`}>
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
              <h2 id="home-assessments" className="flex min-w-0 items-center gap-2.5 font-display text-lg font-medium text-slate-950">
                <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-blue-50 text-blue-800">
                  <ClipboardList className="size-4" aria-hidden="true" />
                </span>
                แบบประเมินของฉัน
              </h2>
              {pendingSurveys.length > 0 ? (
                <span className={`${STATUS_BADGE_COMPACT} ${UI_STATUS_ACTIVE}`}>รอทำ {pendingSurveys.length} รายการ</span>
              ) : null}
            </div>

            {!surveyState ? (
              <InlineLoader label="กำลังโหลดแบบประเมิน" rows={1} className="mt-4" />
            ) : surveyState.error ? (
              <HomeLoadError message={surveyState.error} onRetry={retry} retrying={retrying} />
            ) : activeSurvey ? (
              <div className="mt-4 rounded-xl bg-slate-50 p-4">
                <h3 className="font-semibold text-slate-950 [overflow-wrap:anywhere]">{activeSurvey.title}</h3>
                {activeSurvey.description ? (
                  <p className="mt-1 line-clamp-2 text-sm leading-6 text-slate-600 [overflow-wrap:anywhere]">{activeSurvey.description}</p>
                ) : null}
                {deadline ? <p className="mt-2 text-sm font-medium text-slate-700">ปิดรับ {deadline}</p> : null}
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <Link href={getStudentSurveyHref(activeSurvey)} className={`${UI_BUTTON_PRIMARY} ${focusRing} min-h-11`}>
                    ทำแบบประเมิน
                  </Link>
                  <Link href={STUDENT_ASSESSMENT_PATH} className={`${UI_BUTTON_SECONDARY} ${focusRing} min-h-11`}>
                    ดูแบบประเมินทั้งหมด
                  </Link>
                </div>
              </div>
            ) : (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-50 p-4">
                <p className="flex items-center gap-2 text-sm leading-6 text-slate-700">
                  <CircleCheck className="size-4 shrink-0 text-emerald-700" aria-hidden="true" />
                  ตอนนี้ไม่มีแบบประเมินที่รอทำ
                </p>
                <Link href={STUDENT_ASSESSMENT_PATH} className={`${UI_BUTTON_SECONDARY} ${focusRing} min-h-11`}>
                  ดูหน้าแบบประเมิน
                </Link>
              </div>
            )}
          </section>
          {needsPhone ? (
            <section aria-labelledby="home-contact" className={`${sectionClass} flex flex-wrap items-center justify-between gap-3`}>
              <div className="min-w-0 flex-[1_1_14rem]">
                <h2 id="home-contact" className="text-base font-semibold text-slate-950">เพิ่มเบอร์ติดต่อ</h2>
                <p className="mt-1 text-sm text-slate-700">เพื่อให้คณะติดต่อคุณหรือผู้ปกครองได้เมื่อจำเป็น</p>
              </div>
              <Link href="/student/profile" className={UI_BUTTON_SECONDARY}>กรอกเบอร์</Link>
            </section>
          ) : null}
        </div>

        {!appointmentState ? (
          <StudentAppointmentsSkeleton />
        ) : appointmentState.data ? (
          <StudentAppointmentsCalendar
            id="appointments"
            today={appointmentDay}
            consultations={appointmentState.data.consultationRequests ?? []}
            mentalHealthAppointments={appointmentState.data.mentalHealthAppointments ?? []}
            detailsHref={`${advisorPath}#upcoming-appointments`}
          />
        ) : (
          <section aria-labelledby="home-appointments-error" className={sectionClass}>
            <h2 id="home-appointments-error" className="flex items-center gap-2.5 font-display text-base font-medium text-slate-950">
              <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-orange-50 text-orange-800">
                <CalendarClock className="size-4" aria-hidden="true" />
              </span>
              นัดหมายของฉัน
            </h2>
            <HomeLoadError message={appointmentState.error} onRetry={retry} retrying={retrying} />
          </section>
        )}
      </div>

      <StudentDevCarousel />
    </>
  );
}

function HomeLoadError({ message, onRetry, retrying }: { message: string; onRetry: () => void; retrying: boolean }) {
  return (
    <div className="mt-4 space-y-3">
      <InlineAlert>{message}</InlineAlert>
      <button type="button" aria-disabled={retrying} onClick={onRetry} className={`${UI_BUTTON_SECONDARY} ${focusRing} min-h-11`}>
        {retrying ? "กำลังโหลด…" : "ลองโหลดอีกครั้ง"}
      </button>
    </div>
  );
}

function SupportLink({ href, icon: Icon, title, description }: {
  href: string;
  icon: typeof Bot;
  title: string;
  description: string;
}) {
  return (
    <Link href={href} className={`flex min-h-20 items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 transition-colors hover:border-blue-200 hover:bg-blue-50/50 motion-reduce:transition-none sm:px-4 ${focusRing}`}>
      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-blue-50 text-blue-800">
        <Icon className="size-5" aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-slate-950">{title}</span>
        <span className="mt-0.5 block text-xs leading-5 text-slate-600">{description}</span>
      </span>
      <ChevronRight className="size-4 shrink-0 text-slate-500" aria-hidden="true" />
    </Link>
  );
}
