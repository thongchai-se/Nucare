"use client";

import { useNameOrYou } from "@/hooks/use-name-or-you";
import { STATUS_BADGE_COMPACT } from "@/lib/status-badge";
import { useState, type FormEvent } from "react";
import { ArrowLeft, Check, CircleCheck, Plus, RotateCcw, Trash2 } from "lucide-react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { TeacherPicker, type TeacherOption } from "@/components/teacher-picker";
import { InlineAlert } from "@/components/ui/inline-alert";
import { PromptDialog } from "@/components/ui/prompt-dialog";
import { StageTrack } from "@/components/ui/stage-track";
import { getApiErrorMessage } from "@/lib/api-error";
import api from "@/lib/axios";
import {
  LEARNING_STAGES, LEARNING_STATUS, STEP_OWNER_LABEL, canPlanLearning, courseTitle, formatLearningDate, isMyStep, isStepOverdue, learningNextAction, learningNow,
  learningProblem, learningRelation, learningStage, learningStatus, stepOwnerName, stepOwnerOption, suggestedSteps,
  type LearningIssue, type LearningStep, type LearningStepOwner,
} from "@/lib/learning-issues";
import { localDateInputValue } from "@/lib/schedule-datetime";
import { studentLine } from "@/lib/student-id";
import { UI_ACTION_PRIMARY_COMPACT, UI_ACTION_SECONDARY_COMPACT, UI_BUTTON_PRIMARY, UI_BUTTON_SECONDARY, UI_TEXT_LINK } from "@/lib/ui-classes";
import { LEARNING_TEACHERS_PATH, LearningInstructorDialog } from "./learning-instructor-dialog";
import { RegistrarSlipButton } from "./registrar-slip-button";

const FIELD = "min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-blue-500";
const OWNERS = Object.keys(STEP_OWNER_LABEL) as LearningStepOwner[];

type Change = { issues: LearningIssue[]; message: string };
type NewStep = { title: string; owner: LearningStepOwner; dueAt?: string };
type Request = () => Promise<{ data: Change }>;
type Prompt = { kind: "done" | "remove"; step: LearningStep } | { kind: "resolve" | "instructor" };

/** รายละเอียดของปัญหาหนึ่งเรื่อง พร้อมแผนช่วยเหลือที่ที่ปรึกษาและผู้แจ้งทำร่วมกัน */
export function LearningIssueDetail({ issue, onBack, onChanged, onOpenStudent }: {
  issue: LearningIssue;
  onBack: () => void;
  /** message มีเฉพาะเมื่อผลไม่เห็นจากแผนตรงหน้า */
  onChanged: (change: { issues: LearningIssue[]; message?: string }) => void;
  /** มีเฉพาะเมื่อเป็นนักศึกษาในที่ปรึกษา */
  onOpenStudent?: () => void;
}) {
  const nameOrYou = useNameOrYou();
  const [prompt, setPrompt] = useState<Prompt | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const path = `/api/advisor/learning-issues/${encodeURIComponent(issue.id)}`;
  const status = LEARNING_STATUS[learningStatus(issue)];
  const open = !issue.resolvedAt;
  const unfinished = issue.steps.filter(({ doneAt }) => !doneAt).length;
  const now = new Date();
  const next = learningNextAction(issue, now);
  const planning = next?.state === "PLAN";

  /** คืน true เมื่อบันทึกสำเร็จ ข้อผิดพลาดแสดงในจุดที่กดเสมอ */
  const change = async (request: Request, notify = false): Promise<boolean> => {
    setBusy(true);
    setError("");
    setSaved("");
    try {
      const { data } = await request();
      // แผนเปลี่ยนให้เห็นตรงหน้าแล้ว แถบแจ้งเตือนจะบังฟอร์มเพิ่มขั้นตอน จึงแจ้งเฉพาะโปรแกรมอ่านหน้าจอ
      onChanged({ issues: data.issues, message: notify ? data.message : undefined });
      setSaved(data.message);
      setPrompt(null);
      return true;
    } catch (cause) {
      setError(getApiErrorMessage(cause, "บันทึกไม่สำเร็จ กรุณาลองใหม่"));
      return false;
    } finally {
      setBusy(false);
    }
  };
  const stepPath = (step: LearningStep) => `${path}/steps/${encodeURIComponent(step.id)}`;
  const ask = (target: Prompt | null) => { setError(""); setPrompt(target); };
  const addSteps = (steps: NewStep[], instructorId?: string) => change(() => api.post(`${path}/steps`, { steps, instructorId }));
  const canPlan = canPlanLearning(issue);
  const canPickInstructor = open && issue.isResponsible;
  const relation = learningRelation(issue);

  const facts = [
    ["รหัสนักศึกษา", studentLine(issue.student.studentId, issue.student.studyYear)],
    ...(issue.practiceSite ? [["แหล่งฝึก", issue.practiceSite]] : []),
    ["วันที่พบ", formatLearningDate(issue.occurredAt)],
    ["ผู้แจ้ง", issue.isReporter ? "คุณ" : issue.reporterName],
    ["อาจารย์ที่ปรึกษา", issue.isAdvisee ? "คุณ" : issue.advisorNames.join(", ") || "ยังไม่มี"],
  ];

  return (
    <div className="space-y-4">
      <button type="button" onClick={onBack} className="inline-flex min-h-10 items-center gap-2 rounded-xl px-1 text-sm font-bold text-slate-600 transition-colors hover:text-[#0057A8]">
        <ArrowLeft className="h-4 w-4" aria-hidden /> กลับรายการ
      </button>

      <article className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <header className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 p-4 sm:p-6">
          <div className="min-w-0">
            <h1 className="flex flex-wrap items-center gap-x-3 gap-y-1 text-lg font-bold text-slate-900 [overflow-wrap:anywhere] sm:text-xl">
              {issue.student.name}
              <span className={`${STATUS_BADGE_COMPACT} ${status.className}`}>{status.label}</span>
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              {learningProblem(issue)} · {courseTitle(issue)}
            </p>
            <p className="mt-1 text-sm text-slate-600"><span className="font-semibold text-slate-900">{relation.text}</span> · {relation.role}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {onOpenStudent ? <button type="button" onClick={onOpenStudent} className={`${UI_ACTION_SECONDARY_COMPACT}`}>ข้อมูลนักศึกษา</button> : null}
          </div>
        </header>

        <section aria-label="ความคืบหน้า" className="space-y-4 border-b border-slate-100 p-4 sm:p-6">
          <StageTrack stages={LEARNING_STAGES} current={learningStage(issue)} label="ขั้นของเรื่อง" />
          {open ? (
            <div className={`rounded-xl p-4 ${next ? "bg-blue-50" : "bg-slate-50"}`}>
              <p className="text-base font-bold text-slate-900 [overflow-wrap:anywhere]">{planning ? "เลือกขั้นตอนที่จะช่วยนักศึกษา" : learningNow(issue, now)}</p>
              {planning ? <PlanStarter issue={issue} busy={busy} onStart={addSteps} /> : null}
              {!next ? <p className="mt-1 text-sm text-slate-700">ตอนนี้คุณยังไม่ต้องทำอะไร เรื่องเปลี่ยนเมื่อไรจะแสดงที่หน้านี้</p> : null}
              {next?.state === "CLOSE" ? (
                <button type="button" onClick={() => ask({ kind: "resolve" })} className={`${UI_ACTION_PRIMARY_COMPACT} mt-3`}>
                  <CircleCheck className="size-4 shrink-0" aria-hidden /> สรุปผลและปิดเรื่อง
                </button>
              ) : null}
              {next?.step && isMyStep(next.step, issue) ? (
                <div className="mt-3 flex flex-wrap gap-2">
                  <button type="button" disabled={busy} onClick={() => ask({ kind: "done", step: next.step! })} className={UI_ACTION_PRIMARY_COMPACT}>
                    <Check className="size-4 shrink-0" aria-hidden /> ทำเสร็จแล้ว
                  </button>
                  {next.step.owner === "REGISTRAR" ? <RegistrarSlipButton issue={issue} /> : null}
                  {next.step.owner === "INSTRUCTOR" && !issue.instructorName && canPickInstructor ? (
                    <button type="button" disabled={busy} onClick={() => ask({ kind: "instructor" })} className={UI_ACTION_SECONDARY_COMPACT}>เลือกอาจารย์ผู้สอนในระบบ</button>
                  ) : null}
                </div>
              ) : next?.step ? (
                <p className="mt-1 text-sm text-slate-700">ติดตามให้{stepOwnerName(next.step.owner, issue)}ทำและกดเสร็จเอง ถ้าไม่ต้องทำแล้วให้ลบขั้นตอนนี้</p>
              ) : null}
            </div>
          ) : null}
          {error && !prompt ? <InlineAlert>{error}</InlineAlert> : null}
        </section>

        <section aria-label="เรื่องที่แจ้ง" className="border-b border-slate-100 p-4 sm:p-6">
          <dl className="grid grid-cols-2 gap-x-6 gap-y-3 lg:grid-cols-3">
            {facts.map(([label, value]) => (
              <div key={label} className="min-w-0">
                <dt className="text-xs text-slate-600">{label}</dt>
                <dd className="mt-0.5 text-sm font-semibold text-slate-900 [overflow-wrap:anywhere]">{value}</dd>
              </div>
            ))}
            <div className="min-w-0">
              <dt className="text-xs text-slate-600">อาจารย์ผู้สอน/นิเทศ</dt>
              <dd className="mt-0.5 text-sm font-semibold text-slate-900 [overflow-wrap:anywhere]">
                {issue.instructorName ? (issue.isInstructor ? "คุณ" : issue.instructorName) : "ยังไม่ได้เลือก"}
                {canPickInstructor ? (
                  <button type="button" disabled={busy} onClick={() => ask({ kind: "instructor" })} className={`${UI_TEXT_LINK} ml-2 min-h-6`}>{issue.instructorName ? "เปลี่ยน" : "เลือก"}</button>
                ) : null}
              </dd>
            </div>
          </dl>
          <p className="mt-4 max-w-prose whitespace-pre-wrap text-sm leading-relaxed text-slate-800 [overflow-wrap:anywhere]">{issue.details}</p>
        </section>

        {issue.resolvedAt ? (
          <section className="border-b border-slate-100 p-4 sm:p-6">
            <h2 className="text-base font-bold text-slate-900">ผลสรุป</h2>
            <p className="mt-2 max-w-prose whitespace-pre-wrap text-sm leading-relaxed text-slate-800 [overflow-wrap:anywhere]">{issue.resolutionNote}</p>
            <p className="mt-1 text-xs text-slate-600">{[nameOrYou(issue.resolvedByName), formatLearningDate(issue.resolvedAt)].filter(Boolean).join(" · ")}</p>
          </section>
        ) : null}

        {!issue.steps.length && open ? null : <section className="p-4 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900">แผนช่วยเหลือ</h2>
              {open ? <p className="mt-1 text-sm text-slate-600">นักศึกษาเห็นแผนนี้ แต่ไม่เห็นผลที่อาจารย์บันทึก</p> : null}
            </div>
            {open && issue.isResponsible && next?.step?.owner !== "REGISTRAR" ? <RegistrarSlipButton issue={issue} /> : null}
          </div>

          {issue.steps.length ? (
            <ol className="mt-4 divide-y divide-slate-100">
              {issue.steps.map((step) => (
                <li key={step.id} className="flex flex-col gap-3 py-4 first:pt-0 sm:flex-row sm:items-start sm:justify-between">
                  <div className="flex min-w-0 gap-3">
                    <span className={`mt-0.5 grid size-5 shrink-0 place-items-center rounded-full ${step.doneAt ? "bg-emerald-700 text-white" : "border-2 border-slate-300"}`}>
                      {step.doneAt ? <Check className="size-3.5" strokeWidth={3} aria-hidden /> : null}
                      <span className="sr-only">{step.doneAt ? "เสร็จแล้ว" : "ยังไม่เสร็จ"}</span>
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 [overflow-wrap:anywhere]">{step.title}</p>
                      <p className="mt-0.5 text-xs text-slate-600">
                        {stepOwnerName(step.owner, issue)}
                        {step.doneAt ? ` · เสร็จ ${formatLearningDate(step.doneAt)}` : step.dueAt ? (
                          <> · <span className={isStepOverdue(step, now) ? "font-semibold text-red-700" : undefined}>
                            {isStepOverdue(step, now) ? "เลยกำหนด" : "ภายใน"} {formatLearningDate(step.dueAt)}
                          </span></>
                        ) : null}
                      </p>
                      {step.result ? <p className="mt-1 text-sm text-slate-800 [overflow-wrap:anywhere]">{step.result}</p> : null}
                    </div>
                  </div>
                  {open && (issue.isResponsible || isMyStep(step, issue)) ? (
                    <div className="flex shrink-0 gap-2 pl-8 sm:pl-0">
                      {step.doneAt ? (
                        <button type="button" disabled={busy} aria-label={`${isMyStep(step, issue) ? "เปิดอีกครั้ง" : "ให้ทำอีกครั้ง"} ${step.title}`} onClick={() => void change(() => api.patch(stepPath(step), { done: false }))} className={`${UI_ACTION_SECONDARY_COMPACT}`}>
                          <RotateCcw className="size-4 shrink-0" aria-hidden /> {isMyStep(step, issue) ? "เปิดอีกครั้ง" : "ให้ทำอีกครั้ง"}
                        </button>
                      ) : (
                        <>
                          {!isMyStep(step, issue) ? (
                            <span className="self-center text-xs text-slate-600">รอ{step.owner === "STUDENT" ? "นักศึกษา" : "ผู้รับผิดชอบ"}กดเอง</span>
                          ) : step.id === next?.step?.id ? null : (
                            <button type="button" disabled={busy} aria-label={`เสร็จแล้ว ${step.title}`} onClick={() => ask({ kind: "done", step })} className={`${UI_ACTION_SECONDARY_COMPACT}`}>เสร็จแล้ว</button>
                          )}
                          {issue.isResponsible ? (
                            <button type="button" disabled={busy} aria-label={`ลบ ${step.title}`} onClick={() => ask({ kind: "remove", step })} className={`${UI_ACTION_SECONDARY_COMPACT}`}>
                              <Trash2 className="size-4 shrink-0" aria-hidden />
                            </button>
                          ) : null}
                        </>
                      )}
                    </div>
                  ) : null}
                </li>
              ))}
            </ol>
          ) : <p className="mt-4 text-sm text-slate-700">ปิดเรื่องโดยไม่มีแผน</p>}

          {open && canPlan ? <AddStepForm issue={issue} busy={busy} onAdd={(step) => addSteps([step])} /> : null}
        </section>}
        {open && canPlan && next?.state !== "CLOSE" ? (
          <footer className="border-t border-slate-100 px-4 py-3 sm:px-6">
            <button type="button" onClick={() => ask({ kind: "resolve" })} className={`${UI_TEXT_LINK} min-h-11`}>ปัญหาหมดแล้ว ปิดเรื่องเลย</button>
          </footer>
        ) : null}
      </article>
      <p role="status" className="sr-only">{saved}</p>

      <PromptDialog
        open={prompt?.kind === "done"} loading={busy} optional maxLength={1000} submitError={error || undefined}
        title="บันทึกว่าเสร็จแล้ว" description={prompt?.kind === "done" ? `${prompt.step.title} ผลที่เขียนเห็นเฉพาะอาจารย์` : ""}
        confirmLabel="บันทึก" onCancel={() => ask(null)}
        onConfirm={(result) => { if (prompt?.kind === "done") void change(() => api.patch(stepPath(prompt.step), { done: true, result: result || undefined })); }}
      />
      <PromptDialog
        open={prompt?.kind === "resolve"} loading={busy} maxLength={2000} submitError={error || undefined}
        title="ปิดเรื่องนี้"
        description={`${unfinished ? `ยังมี ${unfinished.toLocaleString("th-TH")} ขั้นตอนที่ไม่เสร็จ ` : ""}สรุปผลให้ผู้แจ้งและที่ปรึกษาเห็น ปิดแล้วแก้แผนไม่ได้`}
        confirmLabel="ปิดเรื่อง" onCancel={() => ask(null)}
        onConfirm={(note) => void change(() => api.post(`${path}/resolve`, { note }), true)}
      />
      {prompt?.kind === "instructor" ? (
        <LearningInstructorDialog
          studentName={issue.student.name} currentName={issue.instructorName} busy={busy} error={error} onClose={() => ask(null)}
          onSave={(instructorId) => void change(() => api.put(`${path}/instructor`, { instructorId }), true)}
        />
      ) : null}
      <ConfirmDialog
        open={prompt?.kind === "remove"} loading={busy} title="ลบขั้นตอนนี้" tone="danger" confirmLabel="ลบ" cancelLabel="ยกเลิก"
        description={error || (prompt?.kind === "remove" ? `${prompt.step.title} จะหายจากแผนที่นักศึกษาเห็น` : "")}
        onCancel={() => ask(null)}
        onConfirm={() => { if (prompt?.kind === "remove") void change(() => api.delete(stepPath(prompt.step))); }}
      />
    </div>
  );
}

const inDays = (days: number) => localDateInputValue(new Date(Date.now() + days * 86_400_000));

/** เริ่มแผนจากขั้นตอนแนะนำของปัญหานั้น เอาออกได้ และเขียนเพิ่มเองได้ */
function PlanStarter({ issue, busy, onStart }: { issue: LearningIssue; busy: boolean; onStart: (steps: NewStep[], instructorId?: string) => Promise<boolean> }) {
  const suggestions = suggestedSteps(issue);
  const [picked, setPicked] = useState(() => new Set(suggestions.map(({ title }) => title)));
  const [writing, setWriting] = useState(false);
  const [own, setOwn] = useState("");
  const [ownOwner, setOwnOwner] = useState<LearningStepOwner>("STUDENT");
  const [dueAt, setDueAt] = useState(() => inDays(7));
  const [contact, setContact] = useState<"SYSTEM" | "SELF" | null>(null);
  const [teacher, setTeacher] = useState<TeacherOption | null>(null);
  const [error, setError] = useState("");
  // ที่ปรึกษาบันทึกเอง ระบบจึงยังไม่รู้ว่าอาจารย์ผู้สอนคือใคร
  const needsInstructor = !issue.instructorName && (suggestions.some(({ title, owner }) => owner === "INSTRUCTOR" && picked.has(title))
    || (Boolean(own.trim()) && ownOwner === "INSTRUCTOR"));

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const steps: NewStep[] = suggestions.filter(({ title }) => picked.has(title));
    if (own.trim()) steps.push({ title: own.trim(), owner: ownOwner });
    if (!steps.length) return setError("เลือกหรือเขียนอย่างน้อยหนึ่งข้อ");
    if (dueAt && dueAt < localDateInputValue()) return setError("กำหนดเสร็จต้องไม่ก่อนวันนี้");
    if (needsInstructor && !contact) return setError("เลือกว่าจะประสานอาจารย์ผู้สอนอย่างไร");
    if (needsInstructor && contact === "SYSTEM" && !teacher) return setError("เลือกอาจารย์ผู้สอนที่จะให้ช่วย");
    setError("");
    void onStart(steps.map((step) => ({ ...step, dueAt: dueAt || undefined })), needsInstructor && contact === "SYSTEM" ? teacher?.id : undefined);
  };

  return (
    <form onSubmit={submit} noValidate className="mt-3 space-y-4">
      <fieldset className="space-y-2">
        <legend className="sr-only">ขั้นตอนแนะนำ</legend>
        {suggestions.map(({ title, owner }) => (
          <label key={title} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm hover:border-slate-300">
            <input
              type="checkbox" checked={picked.has(title)} className="size-4 shrink-0 accent-[#0057A8]"
              onChange={({ target }) => {
                setError("");
                setPicked((current) => {
                  const changed = new Set(current);
                  if (target.checked) changed.add(title); else changed.delete(title);
                  return changed;
                });
              }}
            />
            <span className="min-w-0 sm:flex sm:flex-1 sm:items-center sm:justify-between sm:gap-3">
              <span className="block font-semibold text-slate-900">{title}</span>
              <span className="block text-xs text-slate-600">{stepOwnerName(owner, issue)}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {writing ? <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_14rem]">
        <div>
          <label htmlFor="plan-own" className="text-xs font-semibold text-slate-700">เขียนขั้นตอนเอง</label>
          <input id="plan-own" autoFocus value={own} maxLength={500} onChange={(event) => { setOwn(event.target.value); setError(""); }} className={`mt-1 ${FIELD}`} />
        </div>
        <div>
          <label htmlFor="plan-own-owner" className="text-xs font-semibold text-slate-700">ใครทำ</label>
          <select id="plan-own-owner" value={ownOwner} disabled={!own.trim()} onChange={(event) => setOwnOwner(event.target.value as LearningStepOwner)} className={`mt-1 ${FIELD} disabled:bg-slate-100 disabled:text-slate-600`}>
            {OWNERS.map((value) => <option key={value} value={value}>{stepOwnerOption(value, issue)}</option>)}
          </select>
        </div>
      </div> : (
        <button type="button" onClick={() => setWriting(true)} className={`${UI_TEXT_LINK} min-h-11`}>เขียนขั้นตอนเอง</button>
      )}
        {needsInstructor ? (
          <fieldset className="space-y-2">
            <legend className="mb-1 text-sm font-semibold text-slate-800">แผนนี้มีขั้นตอนของอาจารย์ผู้สอน จะประสานอย่างไร</legend>
            {([["SYSTEM", "เลือกอาจารย์ในระบบ", "อาจารย์เห็นเรื่องนี้และกดเสร็จเอง"], ["SELF", "ฉันติดต่อเอง", "คุณเป็นคนกดเสร็จ"]] as const).map(([value, label, hint]) => (
              <label key={value} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm hover:border-slate-300 has-[:checked]:border-[#0057A8]">
                <input type="radio" name="plan-contact" checked={contact === value} onChange={() => { setContact(value); setError(""); }} className="size-4 shrink-0 accent-[#0057A8]" />
                <span><span className="block font-semibold text-slate-900">{label}</span><span className="block text-xs text-slate-600">{hint}</span></span>
              </label>
            ))}
            {contact === "SYSTEM" ? (
              <div className="pt-2">
                <TeacherPicker
                  path={LEARNING_TEACHERS_PATH} legend="อาจารย์ผู้สอน/นิเทศ" idleMessage="พิมพ์ชื่ออาจารย์เพื่อค้นหา" selected={teacher} disabled={busy}
                  onSelect={(next) => { setTeacher(next); setError(""); }} onError={setError}
                />
              </div>
            ) : null}
          </fieldset>
        ) : null}
        <div className="sm:max-w-56">
          <label htmlFor="plan-due" className="text-xs font-semibold text-slate-700">ทำให้เสร็จภายใน</label>
          <input id="plan-due" type="date" min={localDateInputValue()} value={dueAt} onChange={(event) => { setDueAt(event.target.value); setError(""); }} className={`mt-1 ${FIELD}`} />
        </div>
      {error ? <InlineAlert>{error}</InlineAlert> : null}
      <div className="flex flex-col items-center gap-2">
        <button type="submit" disabled={busy} className={`${UI_BUTTON_PRIMARY} min-h-11 w-full sm:w-auto`}>เริ่มแผนนี้</button>
        <p className="text-center text-xs text-slate-600">นักศึกษาจะเห็นขั้นตอนเหล่านี้และได้รับแจ้ง</p>
      </div>
    </form>
  );
}

function AddStepForm({ issue, busy, onAdd }: { issue: LearningIssue; busy: boolean; onAdd: (step: NewStep) => Promise<boolean> }) {
  const today = localDateInputValue();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [owner, setOwner] = useState<LearningStepOwner>("STUDENT");
  const [dueAt, setDueAt] = useState("");
  const [error, setError] = useState("");

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    if (!title.trim()) return setError("เขียนสิ่งที่ต้องทำ");
    if (dueAt && dueAt < today) return setError("กำหนดเสร็จต้องไม่ก่อนวันนี้");
    setError("");
    if (await onAdd({ title: title.trim(), owner, dueAt: dueAt || undefined })) {
      setTitle("");
      setDueAt("");
      setOpen(false);
    }
  };

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={`${UI_BUTTON_SECONDARY} mt-4 min-h-11`}>
        <Plus className="size-4 shrink-0" aria-hidden /> เพิ่มขั้นตอน
      </button>
    );
  }
  return (
    <form onSubmit={submit} noValidate className="mt-4 rounded-xl bg-slate-50 p-4">
      <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_12rem_10.5rem]">
        <div>
          <label htmlFor="step-title" className="text-xs font-semibold text-slate-700">สิ่งที่ต้องทำ</label>
          <input id="step-title" autoFocus value={title} maxLength={500} onChange={(event) => { setTitle(event.target.value); setError(""); }} className={`mt-1 ${FIELD}`} />
        </div>
        <div>
          <label htmlFor="step-owner" className="text-xs font-semibold text-slate-700">ผู้รับผิดชอบ</label>
          <select id="step-owner" value={owner} onChange={(event) => setOwner(event.target.value as LearningStepOwner)} className={`mt-1 ${FIELD}`}>
            {OWNERS.map((value) => <option key={value} value={value}>{stepOwnerOption(value, issue)}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="step-due" className="text-xs font-semibold text-slate-700">กำหนดเสร็จ (ไม่บังคับ)</label>
          <input id="step-due" type="date" min={today} value={dueAt} onChange={(event) => { setDueAt(event.target.value); setError(""); }} className={`mt-1 ${FIELD}`} />
        </div>
      </div>
      {error ? <InlineAlert className="mt-3">{error}</InlineAlert> : null}
      <div className="mt-3 flex flex-col-reverse justify-center gap-2 sm:flex-row">
        <button type="button" disabled={busy} onClick={() => setOpen(false)} className={`${UI_BUTTON_SECONDARY} min-h-11`}>ยกเลิก</button>
        <button type="submit" disabled={busy} className={`${UI_BUTTON_PRIMARY} min-h-11`}>บันทึกขั้นตอน</button>
      </div>
    </form>
  );
}
