"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  CalendarClock,
  ClipboardList,
} from "lucide-react";
import { StudentFeatureHero } from "@/components/student/student-feature-hero";
import { StudentEmergencyHelp } from "@/components/student-emergency-help";
import { StudentPageShell } from "@/components/student-page-shell";
import { InlineAlert } from "@/components/ui/inline-alert";
import { InlineLoader } from "@/components/ui/page-loader";
import api from "@/lib/axios";
import { STATUS_BADGE_COMPACT } from "@/lib/status-badge";
import { UI_STATUS_NEUTRAL } from "@/lib/ui-classes";
import {
  type ActiveStudentSurveyResponse,
  getApiErrorMessage,
} from "@/lib/student-dashboard";
import { getPendingStudentSurveys, getStudentSurveyHref, getStudentSurveyKey, getSurveyClosesAtLabel, SURVEY_AUDIENCE_NOTICE, type StudentSurveyItem } from "@/lib/student-survey";
import type { Survey } from "@/types/survey";

/** จำนวนคำถามของแบบประเมิน รองรับทั้ง payload ของนักศึกษา (questions) และแบบเต็ม (questionCount) */
const getSurveyQuestionCount = (survey: StudentSurveyItem): number => {
  if ("questionCount" in survey && typeof survey.questionCount === "number") return survey.questionCount;
  if (Array.isArray(survey.questions)) {
    return survey.questions.length;
  }
  return Number((survey as Survey).questionCount || 0);
};

function StudentAssessmentContent() {
  const [serverError, setServerError] = useState("");
  const [surveyData, setSurveyData] = useState<ActiveStudentSurveyResponse>();

  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      try {
        const { data } = await api.get<ActiveStudentSurveyResponse>("/api/student/surveys/active", { signal: controller.signal });
        if (!controller.signal.aborted) setSurveyData(data);
      } catch (error) {
        if (!controller.signal.aborted) setServerError(getApiErrorMessage(error, "ไม่สามารถโหลดข้อมูลแบบประเมินได้"));
      }
    };
    void load();
    return () => controller.abort();
  }, []);

  const loadingData = !surveyData && !serverError;
  const pendingSurveys = surveyData ? getPendingStudentSurveys(surveyData) : [];
  const pendingCount = pendingSurveys.length;
  const hasPending = pendingCount > 0;
  const primarySurvey = surveyData?.survey;
  const hasSubmittedActiveSurvey = surveyData?.hasSubmitted;
  const surveyResult = surveyData?.response;
  const primarySubmittedAt = surveyResult?.submittedAt;
  const showCompletedCard = Boolean(primarySurvey) && Boolean(surveyResult) && (hasSubmittedActiveSurvey || hasPending);

  return (
    <>
      <StudentFeatureHero
        title="ทำแบบประเมิน"
        description="เลือกแบบประเมินที่เปิดให้ทำ แล้วตอบตามความรู้สึกและประสบการณ์ของคุณ"
        imageSrc="/student-assessment/study-notebook.webp"
        imageClassName="object-[center_57%] saturate-[0.82]"
      />

      <section id="assessment-list" aria-labelledby="assessment-list-heading" tabIndex={-1} className="scroll-mt-28 space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 id="assessment-list-heading" className="font-display text-xl font-medium text-slate-950 sm:text-[1.7rem] sm:leading-8">
            แบบประเมินของคุณ
          </h2>
          {hasPending ? <p className="text-sm font-semibold text-slate-600">{pendingCount} รายการที่รอทำ</p> : null}
        </div>

        {hasPending ? <p className="max-w-prose text-sm leading-6 text-slate-700">{SURVEY_AUDIENCE_NOTICE}</p> : null}

        {serverError ? <InlineAlert>{serverError}</InlineAlert> : null}
        {loadingData ? (
          <InlineLoader label="กำลังโหลดแบบประเมิน" />
        ) : null}

        {hasPending ? (
          <div className="grid gap-3">
            {pendingSurveys.map((survey) => {
              const closesAtLabel = getSurveyClosesAtLabel(survey);
              return (
                <article
                  key={getStudentSurveyKey(survey)}
                  className="ui-split-row flex min-w-0 flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5"
                >
                  <div className="flex min-w-0 items-start gap-3 sm:gap-4">
                    <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-blue-100 text-[#00468a] sm:size-11">
                      <ClipboardList className="size-5" aria-hidden="true" />
                    </span>
                    <div className="min-w-0 [overflow-wrap:anywhere]">
                      <h3 className="text-lg font-bold leading-snug text-slate-950">{survey.title}</h3>
                      {survey.description ? (
                        <p className="mt-1 max-w-2xl whitespace-pre-line text-sm leading-6 text-slate-600">
                          {survey.description}
                        </p>
                      ) : null}
                      <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                        <span className="rounded-md bg-blue-50 px-2 py-0.5 font-semibold text-[#00468a]">{getSurveyQuestionCount(survey)} ข้อ</span>
                        {"waveLabel" in survey && survey.waveLabel ? <span className="font-medium text-slate-600">{survey.waveLabel}</span> : null}
                        {closesAtLabel ? (
                          <span className="inline-flex items-center gap-1.5 font-medium text-[#993812]">
                            <CalendarClock className="size-4 shrink-0" aria-hidden="true" />
                            ปิดรับ {closesAtLabel}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </div>

                  <Link
                    href={getStudentSurveyHref(survey)}
                    className="inline-flex min-h-11 w-full shrink-0 items-center justify-between gap-3 rounded-xl bg-[#0057a8] px-4 py-2 text-sm font-bold text-white transition-colors hover:bg-[#00468a] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0057a8] sm:w-auto"
                  >
                    ทำแบบประเมิน <ArrowRight className="size-4" aria-hidden="true" />
                  </Link>
                </article>
              );
            })}
          </div>
        ) : null}

        {showCompletedCard && primarySurvey && surveyResult ? (
          <article className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="min-w-0 text-lg font-bold leading-snug text-slate-950 [overflow-wrap:anywhere]">{primarySurvey.title}</h3>
              <span className={`${STATUS_BADGE_COMPACT} ${UI_STATUS_NEUTRAL}`}>ทำแล้ว</span>
            </div>
            <p className="mt-1 text-sm text-slate-600">
              ส่งเมื่อ {primarySubmittedAt ? new Date(primarySubmittedAt).toLocaleString("th-TH") : "-"}
            </p>

            <dl className="mt-4 grid gap-3 rounded-xl bg-slate-50 p-4 sm:grid-cols-[minmax(8rem,1fr)_3fr]">
              <div>
                <dt className="text-sm font-medium text-slate-600">คะแนนรวม</dt>
                <dd className="mt-1 text-2xl font-bold tabular-nums text-slate-950">
                  {surveyResult.totalScore != null ? surveyResult.totalScore : "—"}
                  {surveyResult.totalScore != null &&
                  surveyResult.maxScore != null &&
                  surveyResult.maxScore > 0 ? (
                    <span className="text-base font-semibold text-slate-600"> / {surveyResult.maxScore}</span>
                  ) : null}
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-sm font-medium text-slate-600">ผลตามเกณฑ์</dt>
                <dd className="mt-1 font-bold leading-snug text-slate-950 [overflow-wrap:anywhere]">
                  {surveyResult.distressLabel ||
                    (surveyResult.totalScore != null ? "ไม่มีผลตามเกณฑ์" : "บันทึกคำตอบแล้ว")}
                </dd>
              </div>
            </dl>
          </article>
        ) : !hasPending && !loadingData && !serverError ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
            <h3 className="text-lg font-bold text-slate-950">ยังไม่มีแบบประเมินที่เปิดอยู่</h3>
            <p className="mt-1 text-sm leading-6 text-slate-600">เมื่อเปิดรอบใหม่ แบบประเมินจะแสดงในหน้านี้</p>
          </div>
        ) : null}
      </section>
      <StudentEmergencyHelp />
    </>
  );
}

export default function StudentAssessmentPage() {
  return (
    <StudentPageShell activePage="assessment" canvasClassName="bg-[#f3f6fa]" contentClassName="mx-auto max-w-7xl space-y-6 sm:space-y-8">
      {() => <StudentAssessmentContent />}
    </StudentPageShell>
  );
}
