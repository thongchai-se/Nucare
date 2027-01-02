"use client";

import { useId, useState, type FormEvent } from "react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { AppDialogHeader, AppDialogShell } from "@/components/ui/app-dialog-shell";
import { ConfirmSubmitLabel } from "@/components/ui/confirm-submit-label";
import { InlineAlert } from "@/components/ui/inline-alert";
import { getApiErrorMessage } from "@/lib/api-error";
import api from "@/lib/axios";
import { RISK_LABELS } from "@/lib/risk-labels";
import {
  describeLinkRule, linkConditionOptions, parseLinkForm, surveyShortName,
  type SurveyLink, type SurveyLinkForm, type SurveyLinkMap, type SurveyLinkNode,
} from "@/lib/survey-links";
import { UI_DIALOG_CANCEL, UI_DIALOG_PRIMARY } from "@/lib/ui-classes";

const LABEL = "mb-1.5 block text-sm font-semibold text-slate-800";
const FIELD = "min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 outline-none focus:border-[#0057A8] focus:ring-2 focus:ring-[#0057A8]/25 sm:text-sm";
const ENDPOINT = "/api/student-development/survey-links";

/** ตั้งเส้นใหม่หรือแก้เงื่อนไขของเส้นเดิม แสดงผลลัพธ์เป็นประโยคก่อนบันทึก */
export function SurveyLinkDialog({ map, link, fromSurveyId = "", onClose, onSaved }: {
  map: SurveyLinkMap;
  /** ว่างเมื่อเพิ่มเส้นใหม่ */
  link?: SurveyLink;
  fromSurveyId?: string;
  onClose: () => void;
  onSaved: (map: SurveyLinkMap, message: string) => void;
}) {
  const id = useId();
  const byId = new Map(map.surveys.map((survey) => [survey.id, survey]));
  const defaultsFor = (survey: SurveyLinkNode | undefined) => ({
    condition: linkConditionOptions(survey)[0].value, minValue: "1", maxValue: "", orUrgent: Boolean(survey?.hasSafetyQuestion),
  });
  const [form, setForm] = useState<SurveyLinkForm>(() => link ? {
    fromSurveyId: link.fromSurveyId, toSurveyId: link.toSurveyId, condition: link.condition,
    minValue: String(link.minValue ?? 1), maxValue: link.maxValue === null ? "" : String(link.maxValue),
    minRiskLevel: link.minRiskLevel ?? "MEDIUM", orUrgent: link.orUrgent,
  } : { fromSurveyId, toSurveyId: "", minRiskLevel: "MEDIUM", ...defaultsFor(byId.get(fromSurveyId)) });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const from = byId.get(form.fromSurveyId);
  const to = byId.get(form.toSurveyId);
  const conditions = linkConditionOptions(from);
  const parsed = parseLinkForm(form, from);
  const limit = form.condition === "SYMPTOMS" ? from?.maxSymptoms : from?.maxScore;
  const set = (next: Partial<SurveyLinkForm>) => { setError(""); setForm((current) => ({ ...current, ...next })); };
  const usable = map.surveys.filter(({ status }) => status !== "ARCHIVED");
  const targets = usable.filter((survey) => survey.id !== form.fromSurveyId && survey.questionCount > 0
    && !map.links.some((item) => item.id !== link?.id && item.fromSurveyId === form.fromSurveyId && item.toSurveyId === survey.id));
  const optionLabel = (survey: SurveyLinkNode) => {
    const short = surveyShortName(survey);
    return `${short === survey.title || survey.title.includes(short) ? survey.title : `${short} · ${survey.title}`}${survey.status === "DRAFT" ? " (ฉบับร่าง)" : ""}`;
  };

  const send = async (request: () => Promise<{ data: SurveyLinkMap }>, message: string, failure: string) => {
    setBusy(true);
    setError("");
    try {
      onSaved((await request()).data, message);
    } catch (sendError) {
      setError(getApiErrorMessage(sendError, failure));
      setBusy(false);
    }
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!parsed.success) {
      setError(parsed.error.issues[0].message);
      return;
    }
    void send(
      () => link ? api.put<SurveyLinkMap>(`${ENDPOINT}/${encodeURIComponent(link.id)}`, parsed.data) : api.post<SurveyLinkMap>(ENDPOINT, parsed.data),
      link ? "บันทึกเงื่อนไขแล้ว" : "เพิ่มเส้นโยงแล้ว",
      "บันทึกเส้นโยงไม่สำเร็จ กรุณาลองอีกครั้ง",
    );
  };
  const rule = parsed.success
    ? { maxValue: null, minValue: null, minRiskLevel: null, ...parsed.data } : null;

  return (
    <>
      <AppDialogShell labelledBy={`${id}-title`} panelClassName="max-w-lg" onEscape={busy || confirmDelete ? undefined : onClose}>
        <AppDialogHeader titleId={`${id}-title`} title={link ? "แก้เส้นโยง" : "เพิ่มเส้นโยง"} onClose={onClose} busy={busy} />
        <form onSubmit={submit} noValidate className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5 sm:p-6">
            <label className="block">
              <span className={LABEL}>เมื่อทำแบบนี้เสร็จ</span>
              <select value={form.fromSurveyId} className={FIELD}
                onChange={(event) => set({
                  fromSurveyId: event.target.value, ...defaultsFor(byId.get(event.target.value)),
                  ...(event.target.value === form.toSurveyId ? { toSurveyId: "" } : {}),
                })}>
                <option value="">เลือกแบบสอบถาม</option>
                {usable.map((survey) => <option key={survey.id} value={survey.id}>{optionLabel(survey)}</option>)}
              </select>
            </label>

            <fieldset disabled={!from} className="space-y-3 disabled:opacity-60">
              <label className="block">
                <span className={LABEL}>และผลเข้าเงื่อนไข</span>
                <select value={form.condition} onChange={(event) => set({ condition: event.target.value as SurveyLinkForm["condition"] })} className={FIELD}>
                  {conditions.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
                </select>
              </label>
              {form.condition === "SCORE" || form.condition === "SYMPTOMS" ? (
                <div className="grid grid-cols-2 gap-3">
                  <label className="block">
                    <span className={LABEL}>ตั้งแต่</span>
                    <input type="text" inputMode="numeric" value={form.minValue} onChange={(event) => set({ minValue: event.target.value })}
                      aria-describedby={`${id}-limit`} className={`${FIELD} tabular-nums`} />
                  </label>
                  <label className="block">
                    <span className={LABEL}>ถึง (ไม่บังคับ)</span>
                    <input type="text" inputMode="numeric" value={form.maxValue} onChange={(event) => set({ maxValue: event.target.value })}
                      placeholder="ไม่จำกัด" aria-describedby={`${id}-limit`} className={`${FIELD} tabular-nums placeholder:text-slate-500`} />
                  </label>
                  <p id={`${id}-limit`} className="col-span-2 -mt-1 text-sm text-slate-600">
                    {form.condition === "SYMPTOMS" ? `นับได้สูงสุด ${limit} ข้อ` : `คะแนนเต็ม ${limit}`}
                  </p>
                </div>
              ) : null}
              {form.condition === "RISK" ? (
                <label className="block">
                  <span className={LABEL}>ระดับ</span>
                  <select value={form.minRiskLevel} onChange={(event) => set({ minRiskLevel: event.target.value as SurveyLinkForm["minRiskLevel"] })} className={FIELD}>
                    <option value="MEDIUM">{RISK_LABELS.medium}ขึ้นไป</option>
                    <option value="HIGH">{RISK_LABELS.high}</option>
                  </select>
                </label>
              ) : null}
              {from?.hasSafetyQuestion && form.condition !== "ALWAYS" ? (
                <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border border-slate-300 px-3 py-2 text-sm font-medium text-slate-900">
                  <input type="checkbox" checked={form.orUrgent} onChange={(event) => set({ orUrgent: event.target.checked })} className="size-4 shrink-0 accent-[#0057A8]" />
                  ส่งต่อทันทีเมื่อตอบว่าคิดทำร้ายตนเอง แม้ไม่เข้าเงื่อนไข
                </label>
              ) : null}
            </fieldset>

            <label className="block">
              <span className={LABEL}>ให้ทำแบบนี้ต่อ</span>
              <select value={form.toSurveyId} disabled={!from} onChange={(event) => set({ toSurveyId: event.target.value })} className={`${FIELD} disabled:opacity-60`}>
                <option value="">เลือกแบบสอบถาม</option>
                {targets.map((survey) => <option key={survey.id} value={survey.id}>{optionLabel(survey)}</option>)}
              </select>
            </label>
            {to?.status === "DRAFT" ? (
              <p className="text-sm leading-6 text-slate-700">แบบนี้เป็นฉบับร่าง บันทึกแล้วจะพร้อมส่งเฉพาะคนที่เข้าเงื่อนไข</p>
            ) : null}

            {from && to && rule ? (
              <p aria-live="polite" className="rounded-xl bg-slate-100 px-4 py-3 text-sm leading-6 text-slate-800">
                ทำ <strong>{surveyShortName(from)}</strong> แล้ว<strong className="text-[#0057A8]">{describeLinkRule(rule)}</strong> ให้ทำ <strong>{surveyShortName(to)}</strong> ต่อ
              </p>
            ) : null}
            {error ? <InlineAlert>{error}</InlineAlert> : null}
          </div>
          <div className="flex flex-col-reverse justify-center gap-3 border-t border-slate-100 bg-slate-50 p-5 sm:flex-row">
            {link ? (
              <button type="button" disabled={busy} onClick={() => setConfirmDelete(true)} className={`${UI_DIALOG_CANCEL} !text-red-700`}>ลบเส้นนี้</button>
            ) : (
              <button type="button" disabled={busy} onClick={onClose} className={UI_DIALOG_CANCEL}>ยกเลิก</button>
            )}
            <button type="submit" disabled={busy} className={UI_DIALOG_PRIMARY}>
              <ConfirmSubmitLabel busy={busy}>{link ? "บันทึก" : "เพิ่มเส้น"}</ConfirmSubmitLabel>
            </button>
          </div>
        </form>
      </AppDialogShell>
      <ConfirmDialog
        open={confirmDelete}
        title="ลบเส้นโยงนี้หรือไม่?"
        description={link && from && to
          ? `นักศึกษาที่ทำ ${surveyShortName(byId.get(link.fromSurveyId) ?? from)} จะไม่ได้รับ ${surveyShortName(byId.get(link.toSurveyId) ?? to)} ต่ออีก แบบที่ส่งไปแล้วยังทำได้${byId.get(link.toSurveyId)?.instrumentCode === "Q8" ? " ระบบใช้ 8Q ประเมินความเสี่ยงฆ่าตัวตาย ควรยืนยันกับคณะก่อนลบ" : ""}`
          : undefined}
        confirmLabel="ลบเส้น"
        loading={busy}
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => {
          setConfirmDelete(false);
          void send(() => api.delete<SurveyLinkMap>(`${ENDPOINT}/${encodeURIComponent(link!.id)}`), "ลบเส้นโยงแล้ว", "ลบเส้นโยงไม่สำเร็จ กรุณาลองอีกครั้ง");
        }}
      />
    </>
  );
}
