"use client";

import { AnimatedCheckbox } from "@/components/ui/animated-checkbox";

import { type FormEvent, type KeyboardEvent, useCallback, useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, CalendarDays, Loader2, MessageCircle } from "lucide-react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { CrisisContacts } from "@/components/crisis-contacts";
import { StudentTaskHeader } from "@/components/student/student-task-header";
import { InlineAlert } from "@/components/ui/inline-alert";
import { useAuth } from "@/context/auth.context";
import { useDashboardToast } from "@/context/dashboard-toast.context";
import { usePageExitGuard, type PageExitAction, type PageExitGuardRef } from "@/hooks/use-page-exit-guard";
import api from "@/lib/axios";
import { readSurveyDraft, saveSurveyDraft } from "@/lib/student-survey-draft";
import { studentAppointmentPath, studentConsultationPath } from "@/lib/open-consultation";
import { promptForHealthConsent } from "@/lib/student-privacy";
import { getApiErrorMessage } from "@/lib/student-dashboard";
import {
  FOLLOW_UP_NOTICE,
  SURVEY_AUDIENCE_NOTICE,
  hasStudentSurveyAnswer,
  getStudentSurveyHref,
  prepareStudentSurveySubmission,
  STUDENT_ASSESSMENT_PATH,
  type StudentSurveyAnswers,
  type StudentSurveyItem,
} from "@/lib/student-survey";
import {
  UI_BUTTON_GHOST,
  UI_BUTTON_PRIMARY,
  UI_BUTTON_SECONDARY,
  UI_DIALOG_CANCEL,
  UI_DIALOG_PRIMARY,
  UI_STATUS_ACTIVE,
} from "@/lib/ui-classes";
import type { NextAssessment, SurveyAnswerValue, SurveyQuestion } from "@/types/survey";

const focusRing = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-800";
const inputClass = `min-h-12 w-full rounded-lg border border-slate-400 bg-white px-3 py-2.5 text-base text-slate-950 focus:border-[#0057a8] max-sm:scroll-mb-24 ${focusRing}`;
const questionStepColors = {
  current: `border-transparent ${UI_STATUS_ACTIVE}`,
  unanswered: "border-slate-300 bg-white text-slate-800 hover:bg-slate-50",
  answered: "border-transparent bg-emerald-700 text-white hover:bg-emerald-800",
};

type QuestionInputProps = {
  question: SurveyQuestion;
  answer: SurveyAnswerValue | undefined;
  onChange: (value: SurveyAnswerValue) => void;
  labelledBy: string;
  describedBy?: string;
  invalid: boolean;
};

function SurveyQuestionInput({ question, answer, onChange, labelledBy, describedBy, invalid }: QuestionInputProps) {
  const a11y = { "aria-labelledby": labelledBy, "aria-describedby": describedBy, "aria-invalid": invalid || undefined };
  const inputProps = { ...a11y, required: question.isRequired, className: inputClass };
  const text = typeof answer === "string" ? answer : "";

  switch (question.type) {
    case "TEXT":
      return <input {...inputProps} type="text" value={text} maxLength={2000} onChange={(event) => onChange(event.target.value)} />;
    case "TEXTAREA":
      return <textarea {...inputProps} className={`${inputClass} resize-y`} rows={4} value={text} maxLength={8000} onChange={(event) => onChange(event.target.value)} />;
    case "DATE":
      return <input {...inputProps} className={`${inputClass} max-w-56 tabular-nums`} type="date" value={text} onChange={(event) => onChange(event.target.value)} />;
    case "NUMBER":
    case "SCALE": {
      const isScale = question.type === "SCALE";
      const min = question.minValue ?? (isScale ? 1 : undefined);
      const max = question.maxValue ?? (isScale ? 5 : undefined);
      const size = min != null && max != null ? max - min + 1 : 0;

      if (!isScale || size > 20 || min == null || size <= 0) {
        return (
          <input {...inputProps} className={`${inputClass} max-w-56 tabular-nums`} type="number" step={isScale ? 1 : "any"} min={min} max={max}
            value={typeof answer === "number" ? answer : ""}
            onChange={({ target }) => onChange(Number.isFinite(target.valueAsNumber) ? target.valueAsNumber : "")}
          />
        );
      }

      const values = Array.from({ length: size }, (_, index) => min + index);

      return (
        <fieldset {...a11y} className="m-0 flex min-w-0 flex-wrap gap-2 p-0">
          {values.map((value) => (
            <label key={value} className="relative cursor-pointer">
              <input type="radio" className="peer absolute inset-0 size-full cursor-pointer opacity-0 max-sm:scroll-mb-24" name={question.id} checked={answer === value}
                required={question.isRequired} onChange={() => onChange(value)} />
              <span className="grid min-h-12 min-w-12 place-items-center rounded-lg border border-slate-300 px-3 text-sm font-semibold tabular-nums transition-colors peer-hover:border-slate-500 peer-checked:border-[#0057A8] peer-checked:bg-[#0057A8] peer-checked:text-white peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-blue-800">
                {value}
              </span>
            </label>
          ))}
        </fieldset>
      );
    }
    case "SINGLE_CHOICE":
    case "MULTIPLE_CHOICE": {
      const multiple = question.type === "MULTIPLE_CHOICE";
      const values = Array.isArray(answer) ? answer : [];

      return (
        <fieldset {...a11y} className="m-0 min-w-0 divide-y divide-slate-200 border-y border-slate-200 p-0">
          {question.options.map((option) => {
            const selected = multiple ? values.includes(option.value) : answer === option.value;
            return (
              <label key={option.value} className={`flex min-h-14 cursor-pointer items-center gap-3 px-3 py-3 text-base leading-relaxed transition-colors sm:min-h-16 sm:gap-4 sm:px-4 ${
                selected ? "bg-[#e9f3ff] text-[#112f55]" : "text-slate-800 hover:bg-slate-50"
              }`}>
                {multiple ? (
                  <AnimatedCheckbox name={question.id} checked={selected} className="max-sm:scroll-mb-24"
                    onChange={() => onChange(selected ? values.filter((value) => value !== option.value) : [...values, option.value])} />
                ) : (
                  <input type="radio" name={question.id} checked={selected} required={question.isRequired}
                    className={`size-[1.125rem] shrink-0 accent-[#0057A8] max-sm:scroll-mb-24 ${focusRing}`}
                    onChange={() => onChange(option.value)} />
                )}
                <span className="min-w-0 break-words">{option.label}</span>
              </label>
            );
          })}
        </fieldset>
      );
    }
  }
}

export function StudentSurveyRunner({ survey, backLabel, exitGuardRef }: { survey: StudentSurveyItem; backLabel: string; exitGuardRef: PageExitGuardRef }) {
  const router = useRouter();
  const { pushToast } = useDashboardToast();
  const { user } = useAuth();
  const userId = user?.id ?? "";
  const [draft] = useState(() => typeof window === "undefined" ? null : readSurveyDraft(window.sessionStorage, userId, survey));
  const [answers, setAnswers] = useState<StudentSurveyAnswers>(draft?.answers ?? {});
  const [index, setIndex] = useState(draft?.index ?? 0);
  const [draftSaved, setDraftSaved] = useState(Boolean(draft));
  const [issue, setIssue] = useState<{ index: number | null; message: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [supportRecommended, setSupportRecommended] = useState(false);
  const [helpRequestSent, setHelpRequestSent] = useState(false);
  const [nextAssessment, setNextAssessment] = useState<NextAssessment | null>(null);
  const [pendingExit, setPendingExit] = useState<PageExitAction | null>(null);
  const questionHeading = useRef<HTMLHeadingElement>(null);
  const supportHeading = useRef<HTMLHeadingElement>(null);
  const questionRail = useRef<HTMLOListElement>(null);
  const currentStep = useRef<HTMLButtonElement>(null);
  const questionId = useId();
  const descriptionId = useId();
  const errorId = useId();
  const supportHeadingId = useId();

  const total = survey.questions.length;
  const question = survey.questions[index];
  const answeredCount = survey.questions.filter(({ id }) => hasStudentSurveyAnswer(answers[id])).length;
  const hasDraft = answeredCount > 0;
  const isLast = index === total - 1;
  const showIssue = issue && (issue.index === null || issue.index === index);

  useEffect(() => {
    if (!userId) return;
    setDraftSaved(saveSurveyDraft(window.sessionStorage, userId, survey, answers, index));
  }, [answers, index, survey, userId]);

  useEffect(() => {
    questionHeading.current?.focus({ preventScroll: true });
    questionHeading.current?.scrollIntoView({ block: "nearest" });

    const list = questionRail.current;
    const step = currentStep.current;
    if (list && step) {
      const listBounds = list.getBoundingClientRect();
      const stepBounds = step.getBoundingClientRect();
      if (stepBounds.left < listBounds.left) list.scrollLeft += stepBounds.left - listBounds.left - 4;
      if (stepBounds.right > listBounds.right) list.scrollLeft += stepBounds.right - listBounds.right + 4;
    }
  }, [index]);

  const requestExit = useCallback((proceed: PageExitAction) => {
    if (submitting) return;
    if (hasDraft) setPendingExit((current) => current ?? proceed);
    else void proceed();
  }, [hasDraft, submitting]);
  usePageExitGuard(hasDraft || submitting, requestExit, exitGuardRef);

  const goToQuestion = (nextIndex: number) => {
    if (submitting || nextIndex < 0 || nextIndex >= total) return;
    if (nextIndex === index) {
      questionHeading.current?.focus({ preventScroll: true });
      questionHeading.current?.scrollIntoView({ block: "nearest" });
      return;
    }
    setIndex(nextIndex);
  };

  const returnToList = () => router.replace(STUDENT_ASSESSMENT_PATH);

  const handleContinue = async (event?: FormEvent<HTMLFormElement>) => {
    event?.preventDefault();
    if (submitting) return;
    if (!isLast) {
      goToQuestion(index + 1);
      return;
    }

    const submission = prepareStudentSurveySubmission(survey, answers);
    if ("issue" in submission) {
      setIssue(submission.issue);
      goToQuestion(submission.issue.index ?? index);
      return;
    }

    setIssue(null);
    setSubmitting(true);
    let showSupportOptions = false;
    let helpRequested = false;
    let followUpExpected = false;
    let next: NextAssessment | null = null;
    try {
      const response = await api.post<{ supportRecommended?: boolean; followUpExpected?: boolean; helpRequested?: boolean; nextAssessment?: NextAssessment | null }>(
        `/api/student/surveys/${encodeURIComponent(survey.id)}/responses`,
        {
          ...submission.payload,
          ...(submission.payload.answers.some((answer) => answer.retainAnswer) ? { retainedAnswerAudience: "CARE_TEAM" } : {}),
        },
      );
      helpRequested = response.data?.helpRequested === true;
      followUpExpected = response.data?.followUpExpected === true;
      next = response.data?.nextAssessment ?? null;
      // คนที่เขียนขอความช่วยเหลือต้องเห็นช่องทางที่ติดต่อได้ทันทีด้วย ไม่ใช่แค่รอการติดต่อกลับ
      showSupportOptions = response.data?.supportRecommended === true || helpRequested;
    } catch (error) {
      if (!promptForHealthConsent(error, () => void handleContinue())) {
        setIssue({ index: null, message: getApiErrorMessage(error, "ส่งแบบสอบถามไม่สำเร็จ กรุณาลองอีกครั้ง") });
      }
      setSubmitting(false);
      return;
    }

    setAnswers({});
    setSubmitting(false);
    if (showSupportOptions || next) {
      setNextAssessment(next);
      setHelpRequestSent(helpRequested);
      setSupportRecommended(showSupportOptions);
      return;
    }
    pushToast({
      title: "ส่งแบบสอบถามสำเร็จ",
      ...(followUpExpected ? { description: FOLLOW_UP_NOTICE } : {}),
      tone: "success",
    });
    returnToList();
  };

  useEffect(() => {
    if (!supportRecommended && !nextAssessment) return;
    window.scrollTo({ top: 0 });
    supportHeading.current?.focus({ preventScroll: true });
  }, [nextAssessment, supportRecommended]);

  const handleStepKeys = (event: KeyboardEvent<HTMLButtonElement>, step: number) => {
    const destinations: Record<string, number | undefined> = { ArrowLeft: step - 1, ArrowRight: step + 1, Home: 0, End: total - 1 };
    const target = destinations[event.key];
    if (target == null || target < 0 || target >= total) return;
    event.preventDefault();
    questionRail.current?.children[target]?.querySelector("button")?.focus();
  };

  const nextStep = nextAssessment ? (
    <div className="mt-5 rounded-xl bg-[#e9f3ff] p-4 sm:p-5">
      <p className="font-semibold leading-snug text-[#112f55]">ขอถามต่ออีกนิด เพื่อแนะนำได้ตรงกับคุณ</p>
      <p className="mt-1 text-sm leading-6 text-slate-800">{nextAssessment.title} · {nextAssessment.questionCount} ข้อ</p>
      <button type="button" className={`${UI_BUTTON_PRIMARY} mt-3 min-h-11 max-sm:w-full`}
        onClick={() => router.replace(getStudentSurveyHref(nextAssessment))}>
        ทำต่อ <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
      </button>
    </div>
  ) : null;

  if (nextAssessment && !supportRecommended) {
    return (
      <div className="space-y-4 lg:space-y-6">
        <StudentTaskHeader backLabel={backLabel} onBack={returnToList} title={survey.title} />
        <section aria-labelledby={supportHeadingId} className="mx-auto max-w-2xl rounded-2xl border border-slate-200 bg-white p-5 sm:p-8">
          <h2 id={supportHeadingId} ref={supportHeading} tabIndex={-1}
            className="font-display text-xl font-medium leading-snug text-slate-950 focus:!outline-none sm:text-2xl">
            ส่งคำตอบเรียบร้อยแล้ว
          </h2>
          {nextStep}
          <div className="mt-4 flex justify-center">
            <button type="button" onClick={returnToList} className={`${UI_BUTTON_GHOST} min-h-11`}>ไว้ทำทีหลัง</button>
          </div>
        </section>
      </div>
    );
  }

  if (supportRecommended) {
    return (
      <div className="space-y-4 lg:space-y-6">
        <StudentTaskHeader backLabel={backLabel} onBack={returnToList} title={survey.title} />
        <section
          aria-labelledby={supportHeadingId}
          className="mx-auto max-w-2xl rounded-2xl border border-slate-200 bg-white p-5 sm:p-8"
        >
          <h2
            id={supportHeadingId}
            ref={supportHeading}
            tabIndex={-1}
            className="font-display text-xl font-medium leading-snug text-slate-950 focus:!outline-none sm:text-2xl"
          >
            ส่งคำตอบเรียบร้อยแล้ว
          </h2>
          <p className="mt-2 text-sm leading-6 text-slate-700 sm:text-base">
            {helpRequestSent
              ? "งานพัฒนานักศึกษาได้รับคำขอของคุณแล้ว และจะติดต่อกลับ"
              : FOLLOW_UP_NOTICE}
          </p>
          <p className="mt-2 text-sm leading-6 text-slate-700 sm:text-base">
            หากตอนนี้รู้สึกหนักใจหรืออยากพูดคุยกับใครสักคน โทรสายด่วนได้ทันทีตลอด 24 ชั่วโมง หรือแชทกับผู้เชี่ยวชาญในเวลาทำการ
          </p>

          <CrisisContacts className="mt-5" />

          {nextStep}

          <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center">
            <Link href={studentConsultationPath} className={`${nextAssessment ? UI_BUTTON_SECONDARY : UI_BUTTON_PRIMARY} min-h-11`}>
              <MessageCircle className="size-4 shrink-0" aria-hidden="true" />
              แชทกับผู้เชี่ยวชาญ
            </Link>
            <Link href={studentAppointmentPath} className={`${UI_BUTTON_SECONDARY} min-h-11`}>
              <CalendarDays className="size-4 shrink-0" aria-hidden="true" />
              ขอนัดหมาย
            </Link>
            <button type="button" onClick={returnToList} className={`${UI_BUTTON_GHOST} min-h-11`}>
              กลับหน้าแบบประเมิน
            </button>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-4 lg:space-y-6">
      <StudentTaskHeader backLabel={backLabel} onBack={() => requestExit(returnToList)} disabled={submitting} title={survey.title} />

      <div className="grid min-w-0 gap-4 sm:gap-6 lg:grid-cols-[16rem_minmax(0,1fr)] lg:gap-8 xl:grid-cols-[17rem_minmax(0,1fr)]">
        <div className="min-w-0 lg:pt-2">
          {survey.description ? (
            <p className="mt-1.5 whitespace-pre-line break-words text-sm leading-6 text-slate-600 lg:mt-3">{survey.description}</p>
          ) : null}

          {index === 0 ? <p className="mt-3 text-sm leading-6 text-slate-700">{SURVEY_AUDIENCE_NOTICE}</p> : null}

          {draft && hasDraft ? <p role="status" className="mt-3 text-sm font-semibold text-slate-800">เปิดคำตอบที่ทำค้างไว้แล้ว ทำต่อได้เลย</p> : null}

          {question ? (
            <nav aria-label="เลขข้อแบบสอบถาม" className="mt-3.5 sm:mt-5 lg:mt-6 lg:border-t lg:border-slate-200 lg:pt-4">
              <div className="flex min-h-8 items-center justify-between gap-2">
                <p className="text-sm font-semibold tabular-nums text-slate-900">ข้อ {index + 1} จาก {total}</p>
                <p className="text-sm tabular-nums text-slate-600" aria-live="polite">ตอบแล้ว {answeredCount} ข้อ</p>
              </div>
              <progress aria-label="จำนวนข้อที่ตอบแล้ว" value={answeredCount} max={total}
                className="mb-2 block h-1 w-full overflow-hidden rounded-full accent-[#0057A8] [&::-webkit-progress-bar]:rounded-full [&::-webkit-progress-bar]:bg-slate-200 [&::-webkit-progress-value]:rounded-full [&::-webkit-progress-value]:bg-[#0057A8]" />
              <div className="flex items-center gap-2 lg:flex-col lg:items-stretch">
                <ol ref={questionRail} className="-ml-1 flex min-w-0 flex-1 gap-1.5 overflow-x-auto p-1 lg:flex-wrap lg:overflow-visible">
                  {survey.questions.map((item, step) => {
                    const answered = hasStudentSurveyAnswer(answers[item.id]);
                    const active = index === step;
                    const color = questionStepColors[active ? "current" : answered ? "answered" : "unanswered"];
                    const answerStatus = answered ? "ตอบแล้ว" : item.isRequired ? "ยังไม่ตอบ · ต้องตอบ" : "ยังไม่ตอบ · ข้ามได้";
                    return (
                      <li key={item.id} className="shrink-0">
                        <button type="button" aria-current={active ? "step" : undefined} disabled={submitting}
                          aria-label={`ไปข้อ ${step + 1} · ${active ? "ข้อปัจจุบัน · " : ""}${answerStatus}`}
                          ref={active ? currentStep : undefined} tabIndex={active ? 0 : -1}
                          onKeyDown={(event) => handleStepKeys(event, step)}
                          className={`grid size-11 place-items-center rounded-lg border text-sm font-semibold tabular-nums transition-colors disabled:opacity-70 ${focusRing} ${color}`}
                          onClick={() => goToQuestion(step)}>
                          {step + 1}
                        </button>
                      </li>
                    );
                  })}
                </ol>
                {total > 8 ? (
                  <select aria-label="ไปที่ข้อ" value={index} disabled={submitting}
                    className={`min-h-11 max-w-28 shrink-0 rounded-lg border border-slate-400 bg-white px-2 text-sm tabular-nums text-slate-800 lg:max-w-full ${focusRing}`}
                    onChange={(event) => goToQuestion(Number(event.target.value))}>
                    {survey.questions.map((item, step) => <option key={item.id} value={step}>ไปข้อ {step + 1}</option>)}
                  </select>
                ) : null}
              </div>
            </nav>
          ) : null}
        </div>

        {question ? (
          <form noValidate autoComplete="off" onSubmit={handleContinue} aria-labelledby={questionId} aria-busy={submitting}
            className="min-w-0 self-start rounded-2xl border border-slate-200 bg-white">
            <div className="px-4 py-5 sm:p-8 lg:px-9">
              <h2 id={questionId} ref={questionHeading} tabIndex={-1}
                className="scroll-mt-24 break-words text-pretty font-display text-[1.375rem] font-medium leading-snug text-slate-950 focus:!outline-none max-sm:scroll-mb-24 sm:scroll-mt-28 sm:text-[1.75rem]">
                {question.prompt}
              </h2>
              <div id={descriptionId} className="mt-2 space-y-1 text-sm leading-6 text-slate-600">
                {question.description ? <p className="whitespace-pre-line break-words">{question.description}</p> : null}
                <p>{question.isRequired ? "ต้องตอบข้อนี้" : "ข้อนี้ข้ามได้"}</p>
                {question.retainAnswer ? <p>งานพัฒนานักศึกษาจะเห็นคำตอบข้อนี้พร้อมชื่อของคุณและดาวน์โหลดได้</p> : null}
              </div>

              <fieldset disabled={submitting} className="m-0 mt-4 min-w-0 border-0 p-0 sm:mt-7">
                <SurveyQuestionInput key={question.id} question={question} answer={answers[question.id]}
                  labelledBy={questionId} invalid={Boolean(showIssue && issue.index !== null)}
                  describedBy={showIssue ? `${descriptionId} ${errorId}` : descriptionId}
                  onChange={(value) => {
                    setAnswers((current) => ({ ...current, [question.id]: value }));
                    if (showIssue) setIssue(null);
                  }} />
              </fieldset>

              {showIssue ? <div id={errorId} className="mt-4"><InlineAlert>{issue.message}</InlineAlert></div> : null}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-b-2xl border-t border-slate-200 bg-white px-4 py-3 sm:px-8 sm:py-4 lg:px-9">
              <button type="button" disabled={index === 0 || submitting} onClick={() => goToQuestion(index - 1)}
                className={`${UI_DIALOG_CANCEL} min-h-12 flex-1 gap-2 whitespace-nowrap px-3 sm:flex-none sm:px-4`}>
                <ArrowLeft className="size-4 shrink-0" aria-hidden /> ข้อก่อนหน้า
              </button>
              <button type="submit" disabled={submitting}
                className={`${UI_DIALOG_PRIMARY} min-h-12 flex-1 whitespace-nowrap px-3 sm:min-w-36 sm:flex-none sm:px-4`}>
                {isLast ? (
                  <>{submitting ? <Loader2 className="size-4 shrink-0 animate-spin" aria-hidden /> : null}
                    {submitting ? "กำลังส่ง" : "ส่งแบบสอบถาม"}</>
                ) : (
                  <>ข้อต่อไป <ArrowRight className="size-4 shrink-0" aria-hidden /></>
                )}
              </button>
            </div>
          </form>
        ) : (
          <InlineAlert tone="info" className="mt-5">แบบสอบถามนี้ยังไม่มีคำถาม</InlineAlert>
        )}
      </div>

      <ConfirmDialog open={Boolean(pendingExit)} title="ออกจากแบบสอบถาม?"
        description={draftSaved
          ? `ตอบไปแล้ว ${answeredCount} ข้อ กลับมาทำต่อได้ในหน้าต่างนี้ คำตอบจะหายเมื่อปิดหน้าต่างหรือออกจากระบบ`
          : `คุณตอบไปแล้ว ${answeredCount} ข้อ หากออกตอนนี้คำตอบจะไม่ถูกบันทึก`}
        tone={draftSaved ? "primary" : "danger"}
        cancelLabel="ทำแบบสอบถามต่อ" confirmLabel={draftSaved ? "เก็บคำตอบและออก" : "ทิ้งคำตอบและออก"}
        onCancel={() => setPendingExit(null)} onConfirm={() => {
          setPendingExit(null);
          void pendingExit?.();
        }}>
        {draftSaved ? (
          <div className="flex justify-center">
            <button type="button" className={UI_BUTTON_GHOST} onClick={() => {
              setPendingExit(null);
              saveSurveyDraft(window.sessionStorage, userId, survey, {}, 0);
              setAnswers({});
              void pendingExit?.();
            }}>ลบคำตอบและออก</button>
          </div>
        ) : null}
      </ConfirmDialog>
    </div>
  );
}
