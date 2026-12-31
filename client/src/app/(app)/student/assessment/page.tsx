"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  CalendarClock,
  ClipboardList,
} from "lucide-react";
import { CrisisContacts } from "@/components/crisis-contacts";
import { StudentFeatureHero } from "@/components/student/student-feature-hero";
import { SelfAssessmentList } from "@/components/student/self-assessment-list";
import { SurveyResultHistory } from "@/components/student/survey-result-history";
import { StudentPageShell } from "@/components/student-page-shell";
import { InlineAlert } from "@/components/ui/inline-alert";
import { InlineLoader } from "@/components/ui/page-loader";
import api from "@/lib/axios";
import { STATUS_BADGE_COMPACT } from "@/lib/status-badge";
import { UI_BUTTON_PRIMARY, UI_BUTTON_SECONDARY, UI_STATUS_NEUTRAL } from "@/lib/ui-classes";
import {
  type ActiveStudentSurveyResponse,
  formatThaiDate,
  getApiErrorMessage,
} from "@/lib/student-dashboard";
import { getPendingStudentSurveys, getStudentSurveyHref, getStudentSurveyKey, getSurveyClosesAtLabel, SURVEY_AUDIENCE_NOTICE, type StudentSurveyItem } from "@/lib/student-survey";
import type { StudentSurveyAdvice, Survey } from "@/types/survey";

/** จำนวนคำถามของแบบประเมิน รองรับทั้ง payload ของนักศึกษา (questions) และแบบเต็ม (questionCount) */
const getSurveyQuestionCount = (survey: StudentSurveyItem): number => {
  if ("questionCount" in survey && typeof survey.questionCount === "number") return survey.questionCount;
  if (Array.isArray(survey.questions)) {
    return survey.questions.length;
  }
  return Number((survey as Survey).questionCount || 0);
};

const RESULT_ADVICE: Record<StudentSurveyAdvice, { text: string; action: string }> = {
  SPECIALIST: { text: "ช่วงนี้คุณอาจรับมือกับหลายอย่างอยู่ แนะนำให้คุยกับผู้เชี่ยวชาญ จะได้มีคนช่วยดูแลไปด้วยกัน", action: "ขอคำปรึกษา" },
  ADVISOR: { text: "ลองคุยกับอาจารย์ที่ปรึกษาหรืออาจารย์ที่คุณไว้ใจ และสังเกตความรู้สึกของตัวเองต่อไป", action: "ปรึกษาอาจารย์" },
  SELF_CARE: { text: "ดูแลการนอน การพักผ่อน และคุยกับคนที่ไว้ใจต่อไป หากเริ่มไม่ไหว ขอคำปรึกษาได้เสมอ", action: "ขอคำปรึกษา" },
};

/** บอกสิ่งที่ทำต่อได้หลังรู้ผล ผลที่ควรขอคำปรึกษามีเบอร์โทรทันที */
function ResultAdvice({ advice }: { advice: StudentSurveyAdvice }) {
  const { text, action } = RESULT_ADVICE[advice];
  return (
    <div className="mt-4 space-y-3">
      <div className="ui-split-row flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
        <p className="max-w-prose text-sm leading-6 text-slate-800">{text}</p>
        <div className="flex shrink-0 flex-col gap-2 sm:flex-row">
          {advice === "SELF_CARE" ? <Link href="/activities" className={`${UI_BUTTON_PRIMARY} min-h-11`}>ดูกิจกรรมดูแลใจ</Link> : null}
          <Link href="/student/advisor" className={`${advice === "SELF_CARE" ? UI_BUTTON_SECONDARY : UI_BUTTON_PRIMARY} min-h-11`}>{action}</Link>
        </div>
      </div>
      {advice === "SPECIALIST" ? <CrisisContacts compact /> : null}
    </div>
  );
}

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

                  {"availableFrom" in survey && survey.availableFrom ? (
                    <p className="shrink-0 text-sm font-medium text-slate-700">ทำได้อีกครั้ง {formatThaiDate(survey.availableFrom)}</p>
                  ) : <Link
                    href={getStudentSurveyHref(survey)}
                    className="inline-flex min-h-11 w-full shrink-0 items-center justify-between gap-3 rounded-xl bg-[#0057a8] px-4 py-2 text-sm font-bold text-white transition-colors hover:bg-[#00468a] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0057a8] sm:w-auto"
                  >
                    ทำแบบประเมิน <ArrowRight className="size-4" aria-hidden="true" />
                  </Link>}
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

            <dl className="mt-4 grid gap-3 rounded-xl bg-slate-50 p-4 sm:grid-cols-[repeat(auto-fit,minmax(8rem,1fr))]">
              {surveyResult.totalScore != null ? (
                <div>
                  <dt className="text-sm font-medium text-slate-600">คะแนนรวม</dt>
                  <dd className="mt-1 text-2xl font-bold tabular-nums text-slate-950">
                    {surveyResult.totalScore}
                    {surveyResult.maxScore ? <span className="text-base font-semibold text-slate-600"> / {surveyResult.maxScore}</span> : null}
                  </dd>
                </div>
              ) : null}
              {surveyResult.distressLabel || surveyResult.totalScore == null ? (
                <div className="min-w-0">
                  <dt className="text-sm font-medium text-slate-600">ผลตามเกณฑ์</dt>
                  <dd className="mt-1 font-bold leading-snug text-slate-950 [overflow-wrap:anywhere]">
                    {surveyResult.distressLabel || "บันทึกคำตอบแล้ว"}
                  </dd>
                </div>
              ) : null}
            </dl>
            {surveyResult.advice ? <ResultAdvice advice={surveyResult.advice} /> : null}
          </article>
        ) : !hasPending && !loadingData && !serverError ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
            <h3 className="text-lg font-bold text-slate-950">ยังไม่มีแบบประเมินที่เปิดอยู่</h3>
            <p className="mt-1 text-sm leading-6 text-slate-600">เมื่อเปิดรอบใหม่ แบบประเมินจะแสดงในหน้านี้</p>
          </div>
        ) : null}
      </section>

      {surveyData?.selfAssessments?.length ? <SelfAssessmentList items={surveyData.selfAssessments} /> : null}

      {surveyData ? <SurveyResultHistory shownId={showCompletedCard ? surveyResult?.id : undefined} /> : null}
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
