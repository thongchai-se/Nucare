"use client";

import { useEffect, useId, useState, type FormEvent } from "react";
import { AnimatedCheckbox } from "@/components/ui/animated-checkbox";
import { AppDialogHeader, AppDialogShell } from "@/components/ui/app-dialog-shell";
import { ConfirmSubmitLabel } from "@/components/ui/confirm-submit-label";
import { InlineAlert } from "@/components/ui/inline-alert";
import { getApiErrorMessage } from "@/lib/api-error";
import api from "@/lib/axios";
import { buildIntakeRequest, INTAKE_CHANNELS, INTAKE_ORIGINS, type IntakeDestination, type IntakeSource } from "@/lib/case-intake";
import { UI_DIALOG_CANCEL, UI_DIALOG_PRIMARY } from "@/lib/ui-classes";

const MIN_SEARCH = 2;
const choiceClass = "flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 px-3 py-3 text-sm font-semibold text-slate-900 hover:bg-slate-50 has-[:checked]:border-[#0057A8] has-[:checked]:bg-blue-50";
const fieldClass = "w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-base outline-none focus:ring-2 focus:ring-blue-500 sm:text-sm";
const labelClass = "text-sm font-bold text-slate-700";

type StudentOption = { id: string; name: string; studentId: string | null; studyYear: number | null };

/** ค้นหาและเลือกนักศึกษาหนึ่งคน */
function StudentPicker({ selected, onSelect }: { selected: StudentOption | null; onSelect: (student: StudentOption | null) => void }) {
  const inputId = useId();
  const [search, setSearch] = useState("");
  const [students, setStudents] = useState<StudentOption[]>([]);
  const [status, setStatus] = useState("");

  useEffect(() => {
    const keyword = search.trim();
    setStudents([]);
    if (keyword.length < MIN_SEARCH) {
      setStatus("");
      return;
    }
    const request = new AbortController();
    setStatus("กำลังค้นหา…");
    const timer = window.setTimeout(async () => {
      try {
        const { data } = await api.get<{ students: StudentOption[] }>("/api/mental-health/intake-students", {
          params: { search: keyword }, signal: request.signal,
        });
        if (request.signal.aborted) return;
        setStudents(data.students);
        setStatus(data.students.length ? "" : "ไม่พบนักศึกษา");
      } catch (error) {
        if (!request.signal.aborted) setStatus(getApiErrorMessage(error, "ค้นหานักศึกษาไม่สำเร็จ"));
      }
    }, 250);
    return () => {
      window.clearTimeout(timer);
      request.abort();
    };
  }, [search]);

  if (selected) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
        <div className="min-w-0 text-sm">
          <p className="font-semibold text-slate-900 [overflow-wrap:anywhere]">{selected.name}</p>
          <p className="text-xs text-slate-600">{selected.studentId || "ไม่ระบุรหัส"}</p>
        </div>
        <button type="button" className="min-h-10 shrink-0 px-2 text-sm font-semibold text-blue-800 hover:underline" onClick={() => onSelect(null)}>
          เปลี่ยน
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-1">
      <label htmlFor={inputId} className={labelClass}>นักศึกษา</label>
      <input
        id={inputId} type="search" value={search} maxLength={100} autoComplete="off"
        onChange={(event) => setSearch(event.target.value)} placeholder="พิมพ์ชื่อหรือรหัส" className={fieldClass}
      />
      <p role="status" className="text-xs text-slate-600">{status}</p>
      {students.length ? (
        <ul className="max-h-52 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200">
          {students.map((student) => (
            <li key={student.id}>
              <button type="button" onClick={() => onSelect(student)} className="w-full px-4 py-2.5 text-left hover:bg-blue-50 focus-visible:bg-blue-50">
                <span className="block text-sm font-semibold text-slate-900">{student.name}</span>
                <span className="text-xs text-slate-600">
                  {student.studentId || "ไม่ระบุรหัส"}{student.studyYear ? ` · ปี ${student.studyYear}` : ""}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** เปิดเคสให้นักศึกษาที่มาหา โทรมา คุยในห้องสนทนา หรือต่อจากเรื่องที่ระบบแจ้ง ใช้ร่วมกันทั้งผู้เชี่ยวชาญและเจ้าหน้าที่ */
export function CaseIntakeDialog({ source, studentName, initialReason = "", onClose, onCreated }: {
  source: IntakeSource;
  studentName?: string;
  /** ข้อความที่นักศึกษาเขียนไว้แล้ว ผู้เปิดเคสแก้ได้ */
  initialReason?: string;
  onClose: () => void;
  onCreated: (result: { referralId: string; destination: IntakeDestination }) => void;
}) {
  const id = useId();
  const [student, setStudent] = useState<StudentOption | null>(null);
  const [channel, setChannel] = useState<string | null>(null);
  const [destination, setDestination] = useState<IntakeDestination>("SELF");
  const [isUrgent, setIsUrgent] = useState(false);
  const [reason, setReason] = useState(initialReason);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const staff = source.kind === "staff";
  const origin = source.kind === "room" ? undefined : source.origin;

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    const request = buildIntakeRequest(source, { studentId: student?.id, channel, destination, isUrgent, reason });
    if ("error" in request) {
      setError(request.error);
      return;
    }
    setSaving(true);
    setError("");
    try {
      const { data } = await api.post<{ referralId: string }>(request.url, request.body);
      onCreated({ referralId: data.referralId, destination });
    } catch (saveError) {
      setError(getApiErrorMessage(saveError, "เปิดเคสไม่สำเร็จ กรุณาลองใหม่"));
      setSaving(false);
    }
  };

  return (
    <AppDialogShell labelledBy={`${id}-title`} onEscape={saving ? undefined : onClose} panelClassName="max-w-lg">
      <AppDialogHeader titleId={`${id}-title`} title="เปิดเคส" subtitle={studentName} onClose={onClose} busy={saving} />
      <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col" noValidate>
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5 sm:p-6">
          {source.kind === "specialist" && !source.studentId ? <StudentPicker selected={student} onSelect={setStudent} /> : null}
          {staff ? null : <p className="text-sm text-slate-700">คุณจะเป็นผู้ดูแลเคสนี้ทันที แล้วนัดพบและติดตามต่อได้</p>}
          {origin ? <p className="text-sm text-slate-700"><span className="font-bold">ที่มา</span> {INTAKE_ORIGINS[origin]}</p> : null}
          {source.kind !== "room" && !origin ? (
            <fieldset>
              <legend className={`mb-2 ${labelClass}`}>รู้เรื่องนี้จากทางไหน</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {INTAKE_CHANNELS.map((option) => (
                  <label key={option} className={choiceClass}>
                    <input type="radio" name={`${id}-channel`} value={option} checked={channel === option}
                      onChange={() => setChannel(option)} className="size-4 shrink-0 accent-[#0057A8]" />
                    {option}
                  </label>
                ))}
              </div>
            </fieldset>
          ) : null}
          {staff ? (
            <fieldset>
              <legend className={`mb-2 ${labelClass}`}>ใครดูแลต่อ</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {([["SELF", "ฉันดูแลเอง"], ["COUNSELING", "ส่งให้ทีมสุขภาพจิต"]] as const).map(([value, label]) => (
                  <label key={value} className={choiceClass}>
                    <input type="radio" name={`${id}-destination`} value={value} checked={destination === value}
                      onChange={() => setDestination(value)} className="size-4 shrink-0 accent-[#0057A8]" />
                    {label}
                  </label>
                ))}
              </div>
              {destination === "COUNSELING" ? (
                <label className="mt-3 flex items-center gap-2 text-sm font-medium text-slate-700">
                  <AnimatedCheckbox checked={isUrgent} onChange={(event) => setIsUrgent(event.target.checked)} />
                  ต้องการให้ติดต่อเร็ว
                </label>
              ) : null}
            </fieldset>
          ) : null}
          <div className="space-y-1">
            <label htmlFor={`${id}-reason`} className={labelClass}>เรื่องที่ต้องดูแล</label>
            <textarea id={`${id}-reason`} rows={4} maxLength={4000} value={reason} onChange={(event) => setReason(event.target.value)}
              className={fieldClass} aria-describedby={source.kind === "room" ? `${id}-hint` : undefined} />
            {source.kind === "room" ? (
              <p id={`${id}-hint`} className="text-xs text-slate-600">ข้อความในห้องสนทนาจะไม่ถูกเก็บ กรุณาสรุปเท่าที่จำเป็น</p>
            ) : null}
          </div>
          {error ? <InlineAlert>{error}</InlineAlert> : null}
        </div>
        <div className="flex flex-col-reverse justify-center gap-3 border-t border-slate-100 bg-slate-50 p-5 sm:flex-row">
          <button type="button" onClick={onClose} disabled={saving} className={UI_DIALOG_CANCEL}>ยกเลิก</button>
          <button type="submit" disabled={saving} className={UI_DIALOG_PRIMARY}>
            <ConfirmSubmitLabel busy={saving}>เปิดเคส</ConfirmSubmitLabel>
          </button>
        </div>
      </form>
    </AppDialogShell>
  );
}
