"use client";

import axios from "axios";
import { ClipboardList, X } from "lucide-react";
import { usePathname } from "next/navigation";
import { createContext, useContext, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { RoleToast } from "@/components/role-toast";
import { AppDialogHeader, AppDialogShell } from "@/components/ui/app-dialog-shell";
import { InlineAlert } from "@/components/ui/inline-alert";
import { useAuth } from "@/context/auth.context";
import { getApiErrorMessage } from "@/lib/api-error";
import api from "@/lib/axios";
import { isEvaluationSnoozed, snoozeEvaluation } from "@/lib/evaluation-snooze";
import { hasRole } from "@/lib/roles";
import { canPromptEvaluation, evaluationResponseSchema, evaluationScoreLabels, getEvaluationPortalRole, type EvaluationRole, type PendingEvaluation } from "@/lib/service-evaluation";
import { UI_DIALOG_CANCEL, UI_DIALOG_CLOSE, UI_DIALOG_PRIMARY } from "@/lib/ui-classes";

const EvaluationPopupContext = createContext(false);

/** ให้หน้าแรกจัดลำดับป๊อปอัปประกาศหลังแบบประเมิน โดยแสดงเพียงกล่องเดียว */
export function useServiceEvaluationPopup() {
  return useContext(EvaluationPopupContext);
}

const endpoint = "/api/service-evaluations";
const missingScoreMessage = "กรุณาให้คะแนนทุกข้อก่อนส่งแบบประเมิน";
const evaluationDialogLayer = "z-[260]";

type EvaluationPromptProps = {
  evaluation: PendingEvaluation;
  role: EvaluationRole;
  onDismiss: () => void;
  onAdvance: (unavailable: boolean) => void;
};

/** กดปิดแล้วไม่ถามแบบเดิมอีก 7 วันในเบราว์เซอร์นี้ ส่วนการตอบแล้วใช้สถานะจากเซิร์ฟเวอร์ */
export function ServiceEvaluationPopup({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const pathname = usePathname();
  const role = getEvaluationPortalRole(pathname);
  const scope = user && role && hasRole(user, role) ? `${user.id}:${role}` : undefined;
  const [visit, setVisit] = useState({ scope, dismissed: false });
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ scope: string; attempt: number; evaluation: PendingEvaluation | null }>();
  const [notice, setNotice] = useState<{ title: string; tone: "success" | "info" }>();
  // เปลี่ยนพอร์ทัลถือเป็นการเข้าครั้งใหม่ แต่เปลี่ยนหน้าภายในบทบาทเดิมไม่เปิดซ้ำหลังกดปิด
  if (visit.scope !== scope) {
    setVisit({ scope, dismissed: false });
    setResult(undefined);
  }

  const eligible = Boolean(scope && !visit.dismissed && canPromptEvaluation(pathname));
  const checked = result?.scope === scope && result?.attempt === attempt;
  const evaluation = eligible && checked ? result?.evaluation : null;

  useEffect(() => {
    if (!scope || !role || !eligible) return;
    const request = new AbortController();
    void api.get<{ evaluation: PendingEvaluation | null }>(`${endpoint}/pending`, { params: { role }, signal: request.signal })
      .then(({ data }) => {
        if (request.signal.aborted) return;
        const snoozed = data.evaluation && isEvaluationSnoozed(scope, data.evaluation.id);
        setResult({ scope, attempt, evaluation: snoozed ? null : data.evaluation });
      })
      .catch(() => {
        if (!request.signal.aborted) setResult({ scope, attempt, evaluation: null });
      });
    return () => request.abort();
  }, [attempt, eligible, role, scope]);

  const advance = (unavailable: boolean) => {
    setNotice(unavailable
      ? { title: "แบบประเมินนี้ปิดรับคำตอบแล้ว", tone: "info" }
      : { title: "ส่งแบบประเมินแล้ว", tone: "success" });
    setAttempt((current) => current + 1);
  };

  return (
    <EvaluationPopupContext.Provider value={eligible && (!checked || Boolean(evaluation))}>
      {children}
      {evaluation && scope && role ? (
        <EvaluationPrompt key={`${scope}:${evaluation.id}`} evaluation={evaluation} role={role}
          onDismiss={() => { snoozeEvaluation(scope, evaluation.id); setVisit({ scope, dismissed: true }); }} onAdvance={advance} />
      ) : null}
      <RoleToast open={Boolean(notice) && checked && !evaluation} title={notice?.title ?? ""} tone={notice?.tone} onClose={() => setNotice(undefined)} />
    </EvaluationPopupContext.Provider>
  );
}

function EvaluationPrompt(props: EvaluationPromptProps) {
  const id = useId();
  const [started, setStarted] = useState(false);
  const { evaluation, onDismiss } = props;

  if (started) return <EvaluationDialog {...props} />;

  return (
    <AppDialogShell labelledBy={`${id}-title`} describedBy={`${id}-details`} panelClassName="max-w-md"
      zIndexClassName={evaluationDialogLayer} onEscape={onDismiss}>
      <button type="button" className={UI_DIALOG_CLOSE} aria-label="ปิดการแจ้งเตือน" onClick={onDismiss}>
        <X className="size-4" aria-hidden />
      </button>
      <div className="min-h-0 overflow-y-auto overscroll-contain px-5 pt-5 text-center sm:px-7 sm:pt-7">
        <div className="mx-auto mb-4 grid size-11 place-items-center rounded-xl bg-blue-50 text-[#0057A8]">
          <ClipboardList className="size-5" aria-hidden />
        </div>
        <h2 id={`${id}-title`} className="text-xl font-semibold leading-snug text-slate-950 sm:text-2xl">แบบประเมินความพึงพอใจ</h2>
        <div id={`${id}-details`}>
          <p className="mt-1.5 text-sm leading-6 text-slate-600">ขอความคิดเห็นเกี่ยวกับการใช้งาน NUCare</p>
          <div className="mt-4 rounded-xl bg-slate-50 px-3.5 py-3">
            <p className="break-words text-sm font-semibold leading-6 text-slate-900">{evaluation.title}</p>
            <p className="text-sm leading-6 text-slate-600">ให้คะแนน {evaluation.questions.length} ข้อ</p>
          </div>
        </div>
      </div>
      <div className="flex shrink-0 flex-col-reverse justify-center gap-3 px-5 pb-5 pt-4 sm:flex-row sm:px-7 sm:pb-7">
        <button type="button" className={UI_DIALOG_CANCEL} onClick={onDismiss}>ไว้ทีหลัง</button>
        <button type="button" data-dialog-initial-focus className={UI_DIALOG_PRIMARY} onClick={() => setStarted(true)}>
          ทำแบบประเมิน
        </button>
      </div>
    </AppDialogShell>
  );
}

function EvaluationDialog({ evaluation, role, onDismiss, onAdvance }: EvaluationPromptProps) {
  const prefix = useId();
  const [scores, setScores] = useState<Array<number | null>>(() => evaluation.questions.map(() => null));
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const visibleError = error === missingScoreMessage && !scores.includes(null) ? "" : error;
  const submission = useRef<AbortController | null>(null);

  useEffect(() => () => submission.current?.abort(), []);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submission.current) return;
    const input = evaluationResponseSchema.safeParse({ scores, ...(evaluation.collectComment && comment.trim() ? { comment } : {}) });
    if (!input.success) {
      setError(missingScoreMessage);
      const firstMissing = scores.indexOf(null);
      if (firstMissing >= 0) document.getElementById(`${prefix}-${firstMissing}-0`)?.focus();
      return;
    }
    const request = new AbortController();
    submission.current = request;
    setBusy(true);
    setError("");
    try {
      await api.post(`${endpoint}/${encodeURIComponent(evaluation.id)}/responses`, input.data, { params: { role }, signal: request.signal });
      if (!request.signal.aborted) onAdvance(false);
    } catch (failure) {
      if (request.signal.aborted) return;
      if (axios.isAxiosError<{ code?: string }>(failure) && failure.response?.data.code === "EVALUATION_UNAVAILABLE") {
        onAdvance(true);
      } else {
        setError(getApiErrorMessage(failure, "ส่งแบบประเมินไม่สำเร็จ กรุณาลองอีกครั้ง"));
      }
    } finally {
      submission.current = null;
      if (!request.signal.aborted) setBusy(false);
    }
  };

  return (
    <AppDialogShell labelledBy={`${prefix}-title`} describedBy={`${prefix}-scale`} panelClassName="max-w-xl" zIndexClassName={evaluationDialogLayer} onEscape={onDismiss}>
      <AppDialogHeader titleId={`${prefix}-title`} title={evaluation.title} closeLabel="ปิดแบบประเมิน" onClose={onDismiss} />
      <form noValidate onSubmit={(event) => void submit(event)} aria-busy={busy || undefined} className="flex min-h-0 flex-col">
        <div className="min-h-0 overflow-y-auto overscroll-contain px-5 py-4 sm:px-6">
          {evaluation.description ? <p className="mb-3 whitespace-pre-wrap break-words text-sm leading-6 text-slate-700">{evaluation.description}</p> : null}
          <p id={`${prefix}-scale`} className="text-sm text-slate-600">เลือกคะแนนทุกข้อ ตั้งแต่ 0 (น้อยมาก) ถึง 5 (มากที่สุด)</p>
          <div className="mt-4 space-y-4">
            {evaluation.questions.map((question, index) => (
              <fieldset key={index} disabled={busy} className="min-w-0 border-b border-slate-200 pb-4">
                <legend className="mb-2 w-full break-words text-sm font-semibold leading-6 text-slate-900">{index + 1}. {question}</legend>
                <div className="grid grid-cols-3 gap-1.5 min-[365px]:grid-cols-6">
                  {evaluationScoreLabels.map((label, score) => (
                    <label key={score} className="relative min-w-0 cursor-pointer">
                      <input
                        type="radio" className="peer sr-only" id={`${prefix}-${index}-${score}`} name={`${prefix}-rating-${index}`}
                        value={score} checked={scores[index] === score} required aria-label={`${score} ${label}`}
                        onChange={() => setScores((current) => current.map((previous, position) => position === index ? score : previous))}
                      />
                      <span className="grid min-h-11 place-items-center rounded-lg border border-slate-300 text-sm font-semibold tabular-nums text-slate-700 peer-checked:border-blue-700 peer-checked:bg-blue-700 peer-checked:text-white peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-1 peer-focus-visible:outline-blue-700">{score}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
            ))}
            {evaluation.collectComment ? (
              <label className="block text-sm font-semibold text-slate-900">
                ความคิดเห็นเพิ่มเติม <span className="font-normal text-slate-600">(ไม่บังคับ)</span>
                <textarea value={comment} onChange={(event) => setComment(event.target.value)} disabled={busy} maxLength={1000} rows={3}
                  aria-describedby={`${prefix}-comment-hint`} className="mt-2 block w-full rounded-lg border border-slate-300 p-2.5 text-base focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-700" />
                <span id={`${prefix}-comment-hint`} className="mt-1 block font-normal text-slate-600">โปรดหลีกเลี่ยงชื่อและข้อมูลส่วนตัวในข้อความ</span>
              </label>
            ) : null}
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center justify-center gap-3 border-t border-slate-200 bg-slate-50 px-5 py-3 sm:px-6">
          {visibleError ? <InlineAlert className="min-w-0 flex-1 basis-full">{visibleError}</InlineAlert> : null}
          <button type="submit" disabled={busy} className={UI_DIALOG_PRIMARY}>{busy ? "กำลังส่ง…" : "ส่งแบบประเมิน"}</button>
        </div>
      </form>
    </AppDialogShell>
  );
}
