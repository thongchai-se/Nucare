"use client";

import { useState, type FormEvent } from "react";
import { ArrowLeft, Check, CircleCheck, Plus, RotateCcw, Trash2 } from "lucide-react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { InlineAlert } from "@/components/ui/inline-alert";
import { PromptDialog } from "@/components/ui/prompt-dialog";
import { getApiErrorMessage } from "@/lib/api-error";
import api from "@/lib/axios";
import {
  LEARNING_STATUS, STEP_OWNER_LABEL, courseTitle, formatLearningDate, isStepOverdue, learningProblem, learningStatus,
  type LearningIssue, type LearningStep, type LearningStepOwner,
} from "@/lib/learning-issues";
import { localDateInputValue } from "@/lib/schedule-datetime";
import { formatStudentIdDisplay } from "@/lib/student-id";
import { UI_ACTION_PRIMARY_COMPACT, UI_ACTION_SECONDARY_COMPACT, UI_BUTTON_SECONDARY } from "@/lib/ui-classes";
import { RegistrarSlipButton } from "./registrar-slip-button";

const FIELD = "min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-blue-500";
const OWNERS = Object.keys(STEP_OWNER_LABEL) as LearningStepOwner[];
const ACTION = "min-h-11 sm:min-h-10";

type Change = { issues: LearningIssue[]; message: string };
type Request = () => Promise<{ data: Change }>;
type Prompt = { kind: "done" | "remove"; step: LearningStep } | { kind: "resolve" };

/** รายละเอียดของปัญหาหนึ่งเรื่อง พร้อมแผนช่วยเหลือที่ที่ปรึกษาและผู้แจ้งทำร่วมกัน */
export function LearningIssueDetail({ issue, onBack, onChanged, onOpenStudent }: {
  issue: LearningIssue;
  onBack: () => void;
  /** message มีเฉพาะเมื่อผลไม่เห็นจากแผนตรงหน้า */
  onChanged: (change: { issues: LearningIssue[]; message?: string }) => void;
  /** มีเฉพาะเมื่อเป็นนักศึกษาในที่ปรึกษา */
  onOpenStudent?: () => void;
}) {
  const [prompt, setPrompt] = useState<Prompt | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const path = `/api/advisor/learning-issues/${encodeURIComponent(issue.id)}`;
  const status = LEARNING_STATUS[learningStatus(issue)];
  const open = !issue.resolvedAt;
  const unfinished = issue.steps.filter(({ doneAt }) => !doneAt).length;
  const now = new Date();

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
  const ask = (next: Prompt | null) => { setError(""); setPrompt(next); };

  const facts = [
    ["ปัญหาที่พบ", learningProblem(issue)],
    ["รายวิชา", courseTitle(issue)],
    ...(issue.practiceSite ? [["แหล่งฝึก", issue.practiceSite]] : []),
    ["วันที่พบ", formatLearningDate(issue.occurredAt)],
    ["ผู้แจ้ง", issue.reporterName],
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
              <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${status.className}`}>{status.label}</span>
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              รหัส {formatStudentIdDisplay(issue.student.studentId)}{issue.student.studyYear ? ` · ปี ${issue.student.studyYear}` : ""}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {onOpenStudent ? <button type="button" onClick={onOpenStudent} className={`${UI_ACTION_SECONDARY_COMPACT} ${ACTION}`}>ข้อมูลนักศึกษา</button> : null}
            {open ? (
              <button type="button" onClick={() => ask({ kind: "resolve" })} className={`${unfinished || !issue.steps.length ? UI_ACTION_SECONDARY_COMPACT : UI_ACTION_PRIMARY_COMPACT} ${ACTION}`}>
                <CircleCheck className="size-4 shrink-0" aria-hidden /> ปิดเรื่อง
              </button>
            ) : null}
          </div>
        </header>

        <section aria-label="เรื่องที่แจ้ง" className="border-b border-slate-100 p-4 sm:p-6">
          <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
            {facts.map(([label, value]) => (
              <div key={label} className="min-w-0">
                <dt className="text-xs text-slate-600">{label}</dt>
                <dd className="mt-0.5 text-sm font-semibold text-slate-900 [overflow-wrap:anywhere]">{value}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-4 max-w-prose whitespace-pre-wrap text-sm leading-relaxed text-slate-800 [overflow-wrap:anywhere]">{issue.details}</p>
        </section>

        {issue.resolvedAt ? (
          <section className="border-b border-slate-100 p-4 sm:p-6">
            <h2 className="text-base font-bold text-slate-900">ผลสรุป</h2>
            <p className="mt-2 max-w-prose whitespace-pre-wrap text-sm leading-relaxed text-slate-800 [overflow-wrap:anywhere]">{issue.resolutionNote}</p>
            <p className="mt-1 text-xs text-slate-600">{[issue.resolvedByName, formatLearningDate(issue.resolvedAt)].filter(Boolean).join(" · ")}</p>
          </section>
        ) : null}

        <section className="p-4 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900">แผนช่วยเหลือ</h2>
              {open ? <p className="mt-1 text-sm text-slate-600">นักศึกษาเห็นขั้นตอน ผู้รับผิดชอบ และกำหนด แต่ไม่เห็นผลที่คุณบันทึก</p> : null}
            </div>
            {open ? <RegistrarSlipButton issue={issue} /> : null}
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
                        {STEP_OWNER_LABEL[step.owner]}
                        {step.doneAt ? ` · เสร็จ ${formatLearningDate(step.doneAt)}` : step.dueAt ? (
                          <> · <span className={isStepOverdue(step, now) ? "font-semibold text-red-700" : undefined}>
                            {isStepOverdue(step, now) ? "เลยกำหนด" : "ภายใน"} {formatLearningDate(step.dueAt)}
                          </span></>
                        ) : null}
                      </p>
                      {step.result ? <p className="mt-1 text-sm text-slate-800 [overflow-wrap:anywhere]">{step.result}</p> : null}
                    </div>
                  </div>
                  {open ? (
                    <div className="flex shrink-0 gap-2 pl-8 sm:pl-0">
                      {step.doneAt ? (
                        <button type="button" disabled={busy} aria-label={`เปิดอีกครั้ง ${step.title}`} onClick={() => void change(() => api.patch(stepPath(step), { done: false }))} className={`${UI_ACTION_SECONDARY_COMPACT} ${ACTION}`}>
                          <RotateCcw className="size-4 shrink-0" aria-hidden /> เปิดอีกครั้ง
                        </button>
                      ) : (
                        <>
                          <button type="button" disabled={busy} aria-label={`เสร็จแล้ว ${step.title}`} onClick={() => ask({ kind: "done", step })} className={`${UI_ACTION_SECONDARY_COMPACT} ${ACTION}`}>เสร็จแล้ว</button>
                          <button type="button" disabled={busy} aria-label={`ลบ ${step.title}`} onClick={() => ask({ kind: "remove", step })} className={`${UI_ACTION_SECONDARY_COMPACT} ${ACTION}`}>
                            <Trash2 className="size-4 shrink-0" aria-hidden />
                          </button>
                        </>
                      )}
                    </div>
                  ) : null}
                </li>
              ))}
            </ol>
          ) : <p className="mt-4 text-sm text-slate-700">{open ? "ยังไม่มีขั้นตอน เริ่มจากเพิ่มสิ่งแรกที่ควรทำ" : "ปิดเรื่องโดยไม่มีแผน"}</p>}

          <p role="status" className="sr-only">{saved}</p>
          {error && !prompt ? <InlineAlert className="mt-3">{error}</InlineAlert> : null}
          {open ? <AddStepForm busy={busy} onAdd={(step) => change(() => api.post(`${path}/steps`, step))} /> : null}
        </section>
      </article>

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
      <ConfirmDialog
        open={prompt?.kind === "remove"} loading={busy} title="ลบขั้นตอนนี้" tone="danger" confirmLabel="ลบ" cancelLabel="ยกเลิก"
        description={error || (prompt?.kind === "remove" ? `${prompt.step.title} จะหายจากแผนที่นักศึกษาเห็น` : "")}
        onCancel={() => ask(null)}
        onConfirm={() => { if (prompt?.kind === "remove") void change(() => api.delete(stepPath(prompt.step))); }}
      />
    </div>
  );
}

function AddStepForm({ busy, onAdd }: { busy: boolean; onAdd: (step: { title: string; owner: LearningStepOwner; dueAt?: string }) => Promise<boolean> }) {
  const today = localDateInputValue();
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
    }
  };

  return (
    <form onSubmit={submit} noValidate className="mt-4 rounded-xl bg-slate-50 p-4">
      <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_12rem_10.5rem]">
        <div>
          <label htmlFor="step-title" className="text-xs font-semibold text-slate-700">สิ่งที่ต้องทำ</label>
          <input id="step-title" value={title} maxLength={500} onChange={(event) => { setTitle(event.target.value); setError(""); }} className={`mt-1 ${FIELD}`} />
        </div>
        <div>
          <label htmlFor="step-owner" className="text-xs font-semibold text-slate-700">ผู้รับผิดชอบ</label>
          <select id="step-owner" value={owner} onChange={(event) => setOwner(event.target.value as LearningStepOwner)} className={`mt-1 ${FIELD}`}>
            {OWNERS.map((value) => <option key={value} value={value}>{STEP_OWNER_LABEL[value]}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="step-due" className="text-xs font-semibold text-slate-700">กำหนดเสร็จ (ไม่บังคับ)</label>
          <input id="step-due" type="date" min={today} value={dueAt} onChange={(event) => { setDueAt(event.target.value); setError(""); }} className={`mt-1 ${FIELD}`} />
        </div>
      </div>
      {error ? <InlineAlert className="mt-3">{error}</InlineAlert> : null}
      <button type="submit" disabled={busy} className={`${UI_BUTTON_SECONDARY} mt-3 min-h-11 w-full sm:w-auto`}>
        <Plus className="size-4 shrink-0" aria-hidden /> เพิ่มขั้นตอน
      </button>
    </form>
  );
}
