"use client";

import { useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { StudentPageShell } from "@/components/student-page-shell";
import { StudentSurveyRunner } from "@/components/student/student-survey-runner";
import { HealthConsentBoundary } from "@/components/student/health-consent";
import { StudentTaskHeader } from "@/components/student/student-task-header";
import { InlineAlert } from "@/components/ui/inline-alert";
import { InlineLoader } from "@/components/ui/page-loader";
import api from "@/lib/axios";
import { promptForHealthConsent } from "@/lib/student-privacy";
import { getApiErrorMessage, type ActiveStudentSurveyResponse } from "@/lib/student-dashboard";
import { resolvePendingStudentSurvey, STUDENT_ASSESSMENT_PATH, type StudentSurveyItem } from "@/lib/student-survey";
import { UI_DIALOG_PRIMARY } from "@/lib/ui-classes";
import type { PageExitGuardRef, PageExitRequest } from "@/hooks/use-page-exit-guard";

type SurveyLoadState =
  | { status: "loading" }
  | { status: "loaded"; survey: StudentSurveyItem | null }
  | { status: "error"; message: string };

const surveyBackLabel = "กลับไปรายการแบบประเมิน";

function StudentSurveyContent({ surveyKey, exitGuardRef }: { surveyKey: string; exitGuardRef: PageExitGuardRef }) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<SurveyLoadState>({ status: "loading" });

  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      try {
        const { data } = await api.get<ActiveStudentSurveyResponse>("/api/student/surveys/start", {
          signal: controller.signal,
        });
        if (!controller.signal.aborted) setState({ status: "loaded", survey: resolvePendingStudentSurvey(data, surveyKey) });
      } catch (error) {
        if (!controller.signal.aborted) {
          promptForHealthConsent(error, () => {
            setState({ status: "loading" });
            setAttempt((current) => current + 1);
          });
          setState({ status: "error", message: getApiErrorMessage(error, "ไม่สามารถโหลดแบบสอบถามได้") });
        }
      }
    };
    void load();
    return () => controller.abort();
  }, [attempt, surveyKey]);

  if (state.status === "loading") {
    return (
      <>
        <StudentTaskHeader href={STUDENT_ASSESSMENT_PATH} backLabel={surveyBackLabel} title="แบบสอบถาม" />
        <InlineLoader variant="form" label="กำลังโหลดแบบสอบถาม" className="min-h-64 sm:min-h-80" />
      </>
    );
  }

  if (state.status === "loaded" && state.survey) {
    return <StudentSurveyRunner survey={state.survey} backLabel={surveyBackLabel} exitGuardRef={exitGuardRef} />;
  }

  return (
    <>
      <StudentTaskHeader href={STUDENT_ASSESSMENT_PATH} backLabel={surveyBackLabel}
        title={state.status === "error" ? "โหลดแบบสอบถามไม่สำเร็จ" : "แบบสอบถามนี้ไม่เปิดให้ทำแล้ว"} />
      {state.status === "error" ? (
        <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 sm:p-8">
          <InlineAlert>{state.message}</InlineAlert>
          <button type="button" className={UI_DIALOG_PRIMARY} onClick={() => {
            setState({ status: "loading" });
            setAttempt((value) => value + 1);
          }}>ลองใหม่</button>
        </section>
      ) : null}
    </>
  );
}

export default function StudentSurveyPage() {
  const { surveyKey } = useParams<{ surveyKey: string }>();
  const exitGuard = useRef<PageExitRequest | null>(null);
  return (
    <StudentPageShell activePage="assessment" compact exitGuardRef={exitGuard} canvasClassName="bg-[#f3f6fa]" contentClassName="mx-auto max-w-7xl space-y-3 lg:space-y-6">
      {({ user }) => (
        <HealthConsentBoundary key={`${user.id}:${surveyKey}`} backHref={STUDENT_ASSESSMENT_PATH}>
          <StudentSurveyContent surveyKey={surveyKey} exitGuardRef={exitGuard} />
        </HealthConsentBoundary>
      )}
    </StudentPageShell>
  );
}
