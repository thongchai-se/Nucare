"use client";

import { useEffect, useState } from "react";
import { CalendarClock } from "lucide-react";
import { useSiteSettings } from "@/context/site-settings.context";
import { StudentPageShell } from "@/components/student-page-shell";
import type { StudentStaffMeeting } from "@/lib/appointment-calendar";
import { StudentAppointmentsCalendar, StudentAppointmentsSkeleton } from "@/components/student/student-appointments-calendar";
import { StudentDevCarousel } from "@/components/student/student-dev-carousel";
import { StudentUpdatesSection } from "@/components/student/student-updates";
import { StudentHomeHero } from "@/components/student/student-home-hero";
import { StudentCarePlan } from "@/components/student/student-care-plan";
import { StudentLearningPlan } from "@/components/student/student-learning-plan";
import { StudentWaitingSection } from "@/components/student/student-waiting-section";
import { SiteAnnouncementDialog } from "@/components/site-announcement-dialog";
import { useServiceEvaluationPopup } from "@/components/service-evaluation/evaluation-popup";
import { InlineAlert } from "@/components/ui/inline-alert";
import { useAnnouncementVisibility } from "@/hooks/use-announcement-visibility";
import { useAppointmentDay } from "@/hooks/use-appointment-day";
import { getApiErrorMessage } from "@/lib/api-error";
import api from "@/lib/axios";
import type { StudentCarePlanStep } from "@/lib/care-plan";
import type { StudentLearningPlan as LearningPlan } from "@/lib/learning-issues";
import { getStudentPopupSnoozeDays, type StudentAnnouncementView } from "@/lib/site-announcements";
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
import { getPendingStudentSurveys, type StudentSurveyItem } from "@/lib/student-survey";
import { UI_BUTTON_SECONDARY } from "@/lib/ui-classes";

type StudentDashboardResponse = {
  staffMeetings?: StudentStaffMeeting[];
  consultationRequests?: StudentConsultationRequest[];
  openCounselingReferral?: StudentCounselingRequest | null;
  mentalHealthAppointments?: StudentMentalHealthAppointmentPreview[];
  alerts?: StudentHomeAlertDto[];
  learningPlans?: LearningPlan[];
  carePlanSteps?: StudentCarePlanStep[];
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
      <StudentHomeHero advisorHref={advisorPath} showAiChat={studentAiChatEnabled} />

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
          <StudentWaitingSection
            className={sectionClass}
            surveys={surveyState?.data ?? []}
            request={pendingConsultationRequest}
            needsPhone={needsPhone}
            loading={!surveyState || !appointmentState}
            error={surveyState?.error ? (
              <HomeLoadError message={surveyState.error} onRetry={retry} retrying={retrying} />
            ) : appointmentState?.error ? (
              <p className="mt-4 text-sm leading-6 text-slate-700">ยังโหลดสถานะคำขอปรึกษาไม่ได้</p>
            ) : null}
          />
          <StudentCarePlan steps={appointmentState?.data?.carePlanSteps ?? []} className={sectionClass} />
          <StudentLearningPlan plans={appointmentState?.data?.learningPlans ?? []} className={sectionClass} />
          <StudentUpdatesSection className={sectionClass} />
        </div>

        {!appointmentState ? (
          <StudentAppointmentsSkeleton className="sm:p-6" />
        ) : appointmentState.data ? (
          <StudentAppointmentsCalendar
            id="appointments"
            className="sm:p-6"
            today={appointmentDay}
            consultations={appointmentState.data.consultationRequests ?? []}
            mentalHealthAppointments={appointmentState.data.mentalHealthAppointments ?? []}
            staffMeetings={appointmentState.data.staffMeetings}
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
