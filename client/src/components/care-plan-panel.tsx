"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Check, Plus, Trash2 } from "lucide-react";
import { AppDialogHeader, AppDialogShell } from "@/components/ui/app-dialog-shell";
import { ConfirmSubmitLabel } from "@/components/ui/confirm-submit-label";
import { InlineAlert } from "@/components/ui/inline-alert";
import { getApiErrorMessage } from "@/lib/api-error";
import api from "@/lib/axios";
import { CARE_PLAN_OWNER_LABEL, isStepLate, planProgress, toPlanDraft, toPlanPayload, type CarePlan, type CarePlanOwner, type CarePlanStep, type PlanDraftStep } from "@/lib/care-plan";
import { localDateInputValue } from "@/lib/schedule-datetime";
import { formatThaiDate } from "@/lib/student-dashboard";
import {
  UI_ACTION_SECONDARY_COMPACT, UI_DIALOG_CANCEL, UI_DIALOG_PRIMARY,
} from "@/lib/ui-classes";

const FIELD = "w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-base text-slate-900 outline-none focus:ring-2 focus:ring-blue-500 disabled:bg-slate-100 disabled:text-slate-600 sm:text-sm";
const LABEL = "mb-1 block text-xs font-semibold text-slate-700";

type PanelProps = {
  basePath: "/api/mental-health" | "/api/student-development";
  referralId: string;
  studentName: string;
  /** เคสที่ปิดแล้วอ่านแผนได้อย่างเดียว */
  readOnly?: boolean;
};

function CarePlanDialog({ planPath, plan, studentName, onClose, onSaved }: {
  planPath: string; plan: CarePlan; studentName: string; onClose: () => void; onSaved: () => void;
}) {
  const id = useId();
  const today = localDateInputValue();
  const nextKey = useRef(1);
  const list = useRef<HTMLUListElement>(null);
  const [goal, setGoal] = useState(plan.goal ?? "");
  const [steps, setSteps] = useState<PlanDraftStep[]>(() => toPlanDraft(plan));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const change = (key: string, patch: Partial<PlanDraftStep>) =>
    setSteps((current) => current.map((step) => step.key === key ? { ...step, ...patch } : step));
  const add = () => {
    setSteps((current) => [...current, { key: `new-${nextKey.current++}`, title: "", owner: "CARER", dueAt: "", done: false }]);
    requestAnimationFrame(() => list.current?.querySelector<HTMLInputElement>("li:last-child input")?.focus());
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    const parsed = toPlanPayload(goal, steps, plan, today);
    if (typeof parsed === "string") {
      setError(parsed);
      return;
    }
    setSaving(true);
    setError("");
    try {
      await api.put(planPath, parsed);
    } catch (saveError) {
      setError(getApiErrorMessage(saveError, "บันทึกไม่สำเร็จ ข้อความยังอยู่ครบ กรุณาลองใหม่"));
      setSaving(false);
      return;
    }
    onClose();
    onSaved();
  };

  return (
    <AppDialogShell labelledBy={`${id}-title`} onEscape={saving ? undefined : onClose} panelClassName="max-w-2xl">
      <AppDialogHeader titleId={`${id}-title`} title="แผนการดูแลรายบุคคล" subtitle={studentName} onClose={onClose} busy={saving} />
      <form onSubmit={submit} noValidate className="flex min-h-0 flex-1 flex-col">
        {/* fieldset เลื่อนเองไม่ได้ในกรอบ flex จึงให้ div เป็นกรอบเลื่อน */}
        <div className="min-h-0 min-w-0 flex-1 overflow-y-auto p-5 sm:p-6">
        <fieldset disabled={saving} className="min-w-0 space-y-5">
          <label className="block">
            <span className="mb-1 block text-sm font-bold text-slate-700">เป้าหมายการดูแล</span>
            <textarea rows={2} maxLength={1000} value={goal} onChange={(event) => { setGoal(event.target.value); setError(""); }}
              placeholder="เช่น นอนหลับได้ดีขึ้นและกลับมาเรียนครบทุกวิชา" className={FIELD} />
          </label>
          <div>
            <p className="text-sm font-bold text-slate-700">ขั้นตอน</p>
            <p className="mt-0.5 text-sm leading-6 text-slate-600">ขั้นตอนของนักศึกษาจะแสดงให้นักศึกษาเห็น และนักศึกษาเป็นคนกดว่าทำเสร็จแล้ว</p>
            <ul ref={list} className="mt-3 space-y-3">
              {steps.map((step, index) => (
                <li key={step.key} className="rounded-xl bg-slate-50 p-3">
                  <fieldset disabled={step.done} className="grid min-w-0 grid-cols-2 gap-3 sm:grid-cols-[minmax(0,1fr)_9rem_10rem_2.75rem] sm:items-end">
                    <legend className="sr-only">ขั้นตอนที่ {index + 1}</legend>
                    <label className="col-span-2 sm:col-span-1">
                      <span className={LABEL}>สิ่งที่ต้องทำ{step.done ? " · เสร็จแล้ว" : ""}</span>
                      <input value={step.title} maxLength={300} onChange={(event) => { change(step.key, { title: event.target.value }); setError(""); }} className={FIELD} />
                    </label>
                    <label>
                      <span className={LABEL}>ผู้รับผิดชอบ</span>
                      <select value={step.owner} onChange={(event) => change(step.key, { owner: event.target.value as CarePlanOwner })} className={FIELD}>
                        {Object.entries(CARE_PLAN_OWNER_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                      </select>
                    </label>
                    <label>
                      <span className={LABEL}>กำหนดเสร็จ</span>
                      <input type="date" value={step.dueAt} onChange={(event) => { change(step.key, { dueAt: event.target.value }); setError(""); }} className={FIELD} />
                    </label>
                    {step.done ? null : (
                      <button type="button" aria-label={`ลบขั้นตอนที่ ${index + 1}`} onClick={() => setSteps((current) => current.filter(({ key }) => key !== step.key))}
                        className="col-span-2 inline-flex min-h-11 items-center justify-center gap-2 rounded-xl text-sm font-semibold text-red-700 hover:bg-red-50 focus-visible:outline-2 focus-visible:outline-red-700 sm:col-span-1">
                        <Trash2 className="size-4" aria-hidden /><span className="sm:sr-only">ลบขั้นตอน</span>
                      </button>
                    )}
                  </fieldset>
                </li>
              ))}
            </ul>
            {steps.length < 20 ? (
              <button type="button" onClick={add} className={`${UI_ACTION_SECONDARY_COMPACT} mt-3 min-h-11`}>
                <Plus className="size-4" aria-hidden /> เพิ่มขั้นตอน
              </button>
            ) : null}
          </div>
          {error ? <InlineAlert>{error}</InlineAlert> : null}
        </fieldset>
        </div>
        <div className="flex flex-col-reverse justify-center gap-3 border-t border-slate-100 bg-slate-50 p-5 sm:flex-row">
          <button type="button" onClick={onClose} disabled={saving} className={UI_DIALOG_CANCEL}>ยกเลิก</button>
          <button type="submit" disabled={saving} className={UI_DIALOG_PRIMARY}><ConfirmSubmitLabel busy={saving}>บันทึกแผน</ConfirmSubmitLabel></button>
        </div>
      </form>
    </AppDialogShell>
  );
}

function StepDoneDialog({ stepPath, step, onClose, onSaved }: { stepPath: string; step: CarePlanStep; onClose: () => void; onSaved: () => void }) {
  const id = useId();
  const [result, setResult] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      await api.patch(stepPath, { done: true, result: result.trim() || undefined });
    } catch (saveError) {
      setError(getApiErrorMessage(saveError, "บันทึกไม่สำเร็จ กรุณาลองใหม่"));
      setSaving(false);
      return;
    }
    onClose();
    onSaved();
  };

  return (
    <AppDialogShell labelledBy={`${id}-title`} onEscape={saving ? undefined : onClose} panelClassName="max-w-md">
      <AppDialogHeader titleId={`${id}-title`} title="ขั้นตอนนี้เสร็จแล้ว" subtitle={step.title} onClose={onClose} busy={saving} />
      <form onSubmit={submit} className="flex min-h-0 flex-col">
        <div className="space-y-3 p-5 sm:p-6">
          <label className="block">
            <span className="mb-1 block text-sm font-bold text-slate-700">ผลที่ได้ <span className="font-normal text-slate-600">(ไม่บังคับ)</span></span>
            <textarea rows={3} maxLength={1000} value={result} onChange={(event) => setResult(event.target.value)} className={FIELD} />
          </label>
          {error ? <InlineAlert>{error}</InlineAlert> : null}
        </div>
        <div className="flex flex-col-reverse justify-center gap-3 border-t border-slate-100 bg-slate-50 p-5 sm:flex-row">
          <button type="button" onClick={onClose} disabled={saving} className={UI_DIALOG_CANCEL}>ยกเลิก</button>
          <button type="submit" disabled={saving} className={UI_DIALOG_PRIMARY}><ConfirmSubmitLabel busy={saving}>บันทึกว่าเสร็จ</ConfirmSubmitLabel></button>
        </div>
      </form>
    </AppDialogShell>
  );
}

/** เป้าหมายและขั้นตอนการดูแลของเคสที่ผู้ใช้ดูแล ผู้เรียกใช้รหัสเคสเป็น key */
export function CarePlanPanel({ basePath, referralId, studentName, readOnly = false }: PanelProps) {
  const planPath = `${basePath}/referrals/${encodeURIComponent(referralId)}/care-plan`;
  const [plan, setPlan] = useState<CarePlan | null>(null);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [editing, setEditing] = useState(false);
  const [finishing, setFinishing] = useState<CarePlanStep | null>(null);
  const [reopening, setReopening] = useState(false);
  const refresh = () => setRevision((value) => value + 1);
  const stepPath = (stepId: string) => `${planPath}/steps/${encodeURIComponent(stepId)}`;

  useEffect(() => {
    const request = new AbortController();
    api.get<CarePlan>(planPath, { signal: request.signal })
      .then(({ data }) => { setPlan(data); setError(""); })
      .catch((loadError) => {
        if (!request.signal.aborted) setError(getApiErrorMessage(loadError, "โหลดแผนการดูแลไม่สำเร็จ"));
      });
    return () => request.abort();
  }, [planPath, revision]);

  const reopen = async (step: CarePlanStep) => {
    if (reopening) return;
    setReopening(true);
    try {
      await api.patch(stepPath(step.id), { done: false });
      refresh();
    } catch (reopenError) {
      setError(getApiErrorMessage(reopenError, "บันทึกไม่สำเร็จ กรุณาลองใหม่"));
    } finally {
      setReopening(false);
    }
  };

  const hasPlan = Boolean(plan?.steps.length);
  if (readOnly && !hasPlan && !error) return null;

  return (
    <section aria-label="แผนการดูแลรายบุคคล" className="space-y-3 rounded-xl border border-slate-200 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-slate-900">แผนการดูแลรายบุคคล</p>
          {plan ? <p className="mt-1 text-sm text-slate-600">{hasPlan ? planProgress(plan.steps) : "ยังไม่มีแผน"}</p> : null}
        </div>
        {plan && !readOnly ? (
          <button type="button" onClick={() => setEditing(true)} className={UI_ACTION_SECONDARY_COMPACT}>
            {hasPlan ? "แก้ไขแผน" : "วางแผน"}
          </button>
        ) : null}
      </div>
      {error ? (
        <div>
          <InlineAlert>{error}</InlineAlert>
          <button type="button" onClick={refresh} className={`${UI_ACTION_SECONDARY_COMPACT} mt-2`}>ลองใหม่</button>
        </div>
      ) : null}
      {plan?.goal ? <p className="whitespace-pre-wrap text-sm leading-6 text-slate-900 [overflow-wrap:anywhere]"><span className="font-semibold">เป้าหมาย:</span> {plan.goal}</p> : null}
      {hasPlan ? (
        <ol className="divide-y divide-slate-100 border-t border-slate-100">
          {plan!.steps.map((step) => (
            <li key={step.id} className="flex flex-wrap items-start gap-x-3 gap-y-2 py-3 last:pb-0">
              <span className={`mt-0.5 grid size-5 shrink-0 place-items-center rounded-full ${step.doneAt ? "bg-emerald-700 text-white" : "border-2 border-slate-400"}`}>
                {step.doneAt ? <Check className="size-3.5" strokeWidth={3} aria-hidden /> : null}
                <span className="sr-only">{step.doneAt ? "เสร็จแล้ว" : "ยังไม่เสร็จ"}</span>
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm leading-6 text-slate-900 [overflow-wrap:anywhere]">{step.title}</p>
                <p className="text-xs leading-5 text-slate-600">
                  {CARE_PLAN_OWNER_LABEL[step.owner]}
                  {step.doneAt ? ` · เสร็จ ${formatThaiDate(step.doneAt)}` : step.dueAt ? (
                    <span className={isStepLate(step) ? "font-semibold text-red-700" : ""}> · {isStepLate(step) ? "เลยกำหนด" : "ภายใน"} {formatThaiDate(step.dueAt)}</span>
                  ) : null}
                </p>
                {step.result ? <p className="mt-1 whitespace-pre-wrap text-sm text-slate-800 [overflow-wrap:anywhere]">ผล: {step.result}</p> : null}
              </div>
              {readOnly ? null : step.doneAt ? (
                <button type="button" disabled={reopening} onClick={() => void reopen(step)} className={`${UI_ACTION_SECONDARY_COMPACT} shrink-0`} aria-label={`${step.owner === "STUDENT" ? "ให้ทำอีกครั้ง" : "ยังไม่เสร็จ"}: ${step.title}`}>{step.owner === "STUDENT" ? "ให้ทำอีกครั้ง" : "ยังไม่เสร็จ"}</button>
              ) : step.owner === "STUDENT" ? (
                <span className="shrink-0 self-center text-xs text-slate-600">รอนักศึกษากดเอง</span>
              ) : (
                <button type="button" onClick={() => setFinishing(step)} className={`${UI_ACTION_SECONDARY_COMPACT} shrink-0`} aria-label={`เสร็จแล้ว: ${step.title}`}>เสร็จแล้ว</button>
              )}
            </li>
          ))}
        </ol>
      ) : null}
      {editing && plan ? <CarePlanDialog planPath={planPath} plan={plan} studentName={studentName} onClose={() => setEditing(false)} onSaved={refresh} /> : null}
      {finishing ? <StepDoneDialog stepPath={stepPath(finishing.id)} step={finishing} onClose={() => setFinishing(null)} onSaved={refresh} /> : null}
    </section>
  );
}
