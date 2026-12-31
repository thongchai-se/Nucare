"use client";

import { useEffect, useId, useMemo, useState, type FormEvent, type RefObject } from "react";
import { availableReferralTargets } from "@/components/advisor/referral-active";
import { StudentSearchPicker, type StudentSearchOption } from "@/components/advisor/student-search-picker";
import type { OtherActiveReferral, ReferralTarget } from "@/components/advisor/types";
import { AppDialogHeader, AppDialogShell } from "@/components/ui/app-dialog-shell";
import { ConfirmSubmitLabel } from "@/components/ui/confirm-submit-label";
import { InlineAlert } from "@/components/ui/inline-alert";
import { getApiErrorMessage } from "@/lib/api-error";
import api from "@/lib/axios";
import { buildConsultationRequest, filterAdvisees, type OutsideRecipient } from "@/lib/home-care";
import { REFERRAL_TARGET_LABEL } from "@/lib/referral-labels";
import { localDateInputValue } from "@/lib/schedule-datetime";
import { UI_BUTTON_GHOST, UI_BUTTON_PRIMARY } from "@/lib/ui-classes";

export type ConsultationAdvisee = StudentSearchOption & { otherActiveReferrals?: OtherActiveReferral[] };

const TARGETS: readonly ReferralTarget[] = ["COUNSELING_CENTER", "STUDENT_DEVELOPMENT"];
const OUTSIDE_RECIPIENTS: ReadonlyArray<{ value: OutsideRecipient; label: string }> = [
  { value: "STUDENT_DEVELOPMENT", label: "งานพัฒนานักศึกษา" },
  { value: "ADVISOR", label: "อาจารย์ที่ปรึกษาของนักศึกษาคนนี้" },
];
const choiceClass = "flex min-h-11 items-center gap-3 rounded-xl border border-slate-200 px-4 py-2.5";
const SEARCH_MIN_CHARS = 2;
const LIST_MAX = 20;

type HomeConsultationDialogProps = {
  advisees: readonly ConsultationAdvisee[];
  fallbackFocusRef: RefObject<HTMLElement | null>;
  onClose: () => void;
  onSent: (message: string) => void;
};

/** ฟอร์มขอปรึกษาจากหน้าแรก ปลายทางขึ้นกับว่านักศึกษาอยู่ในที่ปรึกษาของผู้ส่งหรือไม่ */
export function HomeConsultationDialog({ advisees, fallbackFocusRef, onClose, onSent }: HomeConsultationDialogProps) {
  const id = useId();
  const [query, setQuery] = useState("");
  const [others, setOthers] = useState<StudentSearchOption[]>([]);
  const [searching, setSearching] = useState(false);
  const [student, setStudent] = useState<StudentSearchOption | null>(null);
  const [target, setTarget] = useState<ReferralTarget>("COUNSELING_CENTER");
  const [outsideRecipient, setOutsideRecipient] = useState<OutsideRecipient>("STUDENT_DEVELOPMENT");
  const [detail, setDetail] = useState("");
  const [isUrgent, setIsUrgent] = useState(false);
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);

  const adviseeById = useMemo(() => new Map(advisees.map((item) => [item.id, item])), [advisees]);
  const own = student ? adviseeById.get(student.id) : undefined;
  const openTargets = availableReferralTargets(own?.otherActiveReferrals);
  const options = useMemo(
    () => [...filterAdvisees(advisees, query), ...others].slice(0, LIST_MAX),
    [advisees, others, query],
  );

  useEffect(() => {
    const search = query.trim();
    setOthers([]);
    if (search.length < SEARCH_MIN_CHARS) {
      setSearching(false);
      return;
    }
    setSearching(true);
    const request = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const { data } = await api.get<{ students: StudentSearchOption[] }>("/api/advisor/observation-students", {
          params: { search }, signal: request.signal,
        });
        setOthers(data.students);
      } catch (cause) {
        if (!request.signal.aborted) setError(getApiErrorMessage(cause, "ค้นหานักศึกษาไม่สำเร็จ กรุณาลองใหม่"));
      } finally {
        if (!request.signal.aborted) setSearching(false);
      }
    }, 250);
    return () => {
      window.clearTimeout(timer);
      request.abort();
    };
  }, [query]);

  const selectStudent = (next: StudentSearchOption | null) => {
    setStudent(next);
    setError("");
    if (!next) return;
    setQuery("");
    const available = availableReferralTargets(adviseeById.get(next.id)?.otherActiveReferrals);
    if (available.length && !available.includes(target)) setTarget(available[0]);
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!student) return setError("กรุณาเลือกนักศึกษา");
    if (own && !openTargets.includes(target)) return setError("นักศึกษาคนนี้มีเรื่องที่ทั้งสองทีมอยู่แล้ว");
    if (!detail.trim()) return setError("กรุณาเขียนเรื่องที่อยากปรึกษา");

    setSending(true);
    setError("");
    try {
      const request = buildConsultationRequest(
        { studentId: student.id, ownAdvisee: Boolean(own), target, outsideRecipient, detail, isUrgent }, localDateInputValue(),
      );
      const { data } = await api.post<{ message: string; notifiedAdvisorCount?: number }>(request.url, request.body);
      if (own) onSent(`ส่งเรื่องถึง${REFERRAL_TARGET_LABEL[target]}แล้ว`);
      else if (outsideRecipient === "STUDENT_DEVELOPMENT") onSent(data.message);
      // นักศึกษาที่ยังไม่มีที่ปรึกษา ใช้ข้อความจากเซิร์ฟเวอร์ที่บอกผู้รับจริง
      else onSent(data.notifiedAdvisorCount ? "ส่งเรื่องถึงอาจารย์ที่ปรึกษาของนักศึกษาแล้ว" : data.message);
    } catch (cause) {
      setError(getApiErrorMessage(cause, "ส่งเรื่องไม่สำเร็จ กรุณาลองใหม่"));
      setSending(false);
    }
  };

  return (
    <AppDialogShell
      labelledBy={`${id}-title`}
      panelClassName="max-w-lg"
      onEscape={sending ? undefined : onClose}
      fallbackFocusRef={fallbackFocusRef}
    >
      <AppDialogHeader titleId={`${id}-title`} title="ขอปรึกษาการดูแลนักศึกษา" onClose={onClose} busy={sending} />
      <form onSubmit={submit} noValidate className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5 sm:px-6">
          {student ? (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
              <div className="min-w-0">
                <p className="break-words font-semibold text-slate-900">{student.name}</p>
                <p className="text-sm text-slate-600">{student.studentId || "ไม่มีรหัสนักศึกษา"}</p>
              </div>
              <button type="button" onClick={() => selectStudent(null)} disabled={sending} className={`${UI_BUTTON_GHOST} shrink-0`}>เปลี่ยน</button>
            </div>
          ) : (
            <StudentSearchPicker
              label="นักศึกษา"
              hint="ค้นด้วยชื่อหรือรหัส อย่างน้อย 2 ตัวอักษร"
              query={query}
              onQueryChange={setQuery}
              options={options}
              selectedId=""
              onSelect={selectStudent}
              isLoading={searching}
              emptyMessage={query.trim().length < SEARCH_MIN_CHARS ? "พิมพ์ชื่อหรือรหัสเพื่อค้นหา" : undefined}
            />
          )}

          {own ? (
            <fieldset className="space-y-2">
              <legend className="mb-2 text-sm font-semibold text-slate-700">ปรึกษาใคร</legend>
              {TARGETS.map((value) => {
                const available = openTargets.includes(value);
                return (
                  <label
                    key={value}
                    className={`${choiceClass} ${available ? "cursor-pointer hover:bg-slate-50" : "cursor-not-allowed bg-slate-50 text-slate-600"}`}
                  >
                    <input
                      type="radio" name={`${id}-target`} value={value} className="size-4 shrink-0 accent-[#0057A8]"
                      checked={available && target === value} disabled={!available || sending} onChange={() => setTarget(value)}
                    />
                    <span className="text-sm font-medium">
                      {REFERRAL_TARGET_LABEL[value]}{available ? "" : " · มีเรื่องที่ยังไม่ปิดอยู่แล้ว"}
                    </span>
                  </label>
                );
              })}
            </fieldset>
          ) : student ? (
            <fieldset className="space-y-2">
              <legend className="mb-2 text-sm font-semibold text-slate-700">ปรึกษาใคร</legend>
              {OUTSIDE_RECIPIENTS.map(({ value, label }) => (
                <label key={value} className={`${choiceClass} cursor-pointer hover:bg-slate-50`}>
                  <input
                    type="radio" name={`${id}-recipient`} value={value} className="size-4 shrink-0 accent-[#0057A8]"
                    checked={outsideRecipient === value} disabled={sending} onChange={() => setOutsideRecipient(value)}
                  />
                  <span className="text-sm font-medium">{label}</span>
                </label>
              ))}
            </fieldset>
          ) : null}

          <div>
            <label htmlFor={`${id}-detail`} className="mb-1.5 block text-sm font-semibold text-slate-700">เรื่องที่อยากปรึกษา</label>
            <textarea
              id={`${id}-detail`} rows={4} maxLength={4000} required value={detail} disabled={sending}
              onChange={(event) => setDetail(event.target.value)}
              placeholder="เช่น พบอะไร คุยกันแล้วเป็นอย่างไร อยากให้ช่วยเรื่องไหน"
              className="w-full rounded-xl border border-slate-300 bg-white p-3 text-sm text-slate-900 outline-none transition placeholder:text-slate-500 focus:ring-2 focus:ring-[#0057A8]"
            />
          </div>

          <label className="flex min-h-11 w-fit cursor-pointer items-center gap-3 text-sm font-medium text-slate-800">
            <input
              type="checkbox" checked={isUrgent} disabled={sending} onChange={(event) => setIsUrgent(event.target.checked)}
              className="size-4 accent-red-600"
            />
            เรื่องด่วน
          </label>

          {error ? <InlineAlert>{error}</InlineAlert> : null}
        </div>
        <div className="flex shrink-0 flex-col-reverse justify-center gap-2 border-t border-slate-200 bg-slate-50 p-4 sm:flex-row">
          <button type="button" onClick={onClose} disabled={sending} className={`${UI_BUTTON_GHOST} min-h-11 w-full sm:w-auto`}>ยกเลิก</button>
          <button type="submit" disabled={sending} className={`${UI_BUTTON_PRIMARY} min-h-11 w-full sm:w-auto`}>
            <ConfirmSubmitLabel busy={sending}>{sending ? "กำลังส่ง" : "ส่งเรื่อง"}</ConfirmSubmitLabel>
          </button>
        </div>
      </form>
    </AppDialogShell>
  );
}
