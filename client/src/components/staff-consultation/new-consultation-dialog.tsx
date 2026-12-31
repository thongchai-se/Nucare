"use client";

import { useEffect, useId, useState, type FormEvent } from "react";
import { StudentSearchPicker, type StudentSearchOption } from "@/components/advisor/student-search-picker";
import { AppDialogHeader, AppDialogShell } from "@/components/ui/app-dialog-shell";
import { ConfirmSubmitLabel } from "@/components/ui/confirm-submit-label";
import { InlineAlert } from "@/components/ui/inline-alert";
import { getApiErrorMessage } from "@/lib/api-error";
import api from "@/lib/axios";
import { CONSULTATION_SIDES, consultationMessage, MESSAGE_LIMIT, type ConsultationSide } from "@/lib/staff-consultation";
import { UI_BUTTON_GHOST, UI_DIALOG_CANCEL, UI_DIALOG_PRIMARY } from "@/lib/ui-classes";

const SEARCH_MIN_CHARS = 2;
const SEARCH_DELAY_MS = 250;
const fieldClass = "w-full rounded-xl border border-slate-300 bg-white p-3 text-base text-slate-900 outline-none placeholder:text-slate-500 focus:ring-2 focus:ring-[#0057A8] sm:text-sm";

type Teacher = { id: string; name: string; isAdvisor: boolean };
export type SearchStudents = (query: string, signal: AbortSignal) => Promise<StudentSearchOption[]>;

/** เลือกอาจารย์ผู้รับ อาจารย์ที่ปรึกษาของนักศึกษาขึ้นก่อน คนอื่นค้นด้วยชื่อ */
function TeacherPicker({ studentId, selected, disabled, onSelect, onError }: {
  studentId: string; selected: Teacher | null; disabled: boolean; onSelect: (teacher: Teacher) => void; onError: (message: string) => void;
}) {
  const id = useId();
  const [query, setQuery] = useState("");
  const [teachers, setTeachers] = useState<Teacher[] | null>(null);

  useEffect(() => {
    const request = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const { data } = await api.get<{ teachers: Teacher[] }>(`${CONSULTATION_SIDES.STUDENT_DEVELOPMENT.path}/teachers`, {
          params: { studentId, search: query.trim() }, signal: request.signal,
        });
        if (!request.signal.aborted) setTeachers(data.teachers);
      } catch (cause) {
        if (!request.signal.aborted) onError(getApiErrorMessage(cause, "โหลดรายชื่ออาจารย์ไม่สำเร็จ กรุณาลองใหม่"));
      }
    }, SEARCH_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
      request.abort();
    };
  }, [onError, query, studentId]);

  // คนที่เลือกไว้ไม่หายไปเมื่อพิมพ์ค้นหาใหม่
  const options = selected && !teachers?.some((teacher) => teacher.id === selected.id) ? [selected, ...(teachers ?? [])] : teachers ?? [];
  return (
    <fieldset className="space-y-2">
      <legend className="mb-1.5 text-sm font-semibold text-slate-700">ส่งถึงอาจารย์</legend>
      <input
        type="search" aria-label="ค้นหาชื่ออาจารย์" placeholder="ค้นหาชื่ออาจารย์" value={query} maxLength={100} disabled={disabled}
        onChange={(event) => setQuery(event.target.value)} className={fieldClass}
      />
      <div className="max-h-52 space-y-2 overflow-y-auto" aria-live="polite">
        {options.map((teacher) => (
          <label key={teacher.id} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border border-slate-200 px-4 py-2.5 hover:bg-slate-50">
            <input
              type="radio" name={`${id}-teacher`} checked={selected?.id === teacher.id} disabled={disabled}
              onChange={() => onSelect(teacher)} className="size-4 shrink-0 accent-[#0057A8]"
            />
            <span className="min-w-0 text-sm">
              <span className="block font-medium text-slate-900 [overflow-wrap:anywhere]">{teacher.name}</span>
              {teacher.isAdvisor ? <span className="block text-xs text-slate-600">อาจารย์ที่ปรึกษาของนักศึกษาคนนี้</span> : null}
            </span>
          </label>
        ))}
        {teachers && !options.length ? (
          <p className="py-2 text-sm text-slate-600">{query.trim() ? "ไม่พบอาจารย์ที่ตรงกับคำค้น" : "ยังไม่มีอาจารย์ที่ปรึกษา ค้นหาอาจารย์คนอื่นได้"}</p>
        ) : null}
      </div>
    </fieldset>
  );
}

/** เริ่มเรื่องใหม่กับอีกฝ่าย ถ้ามีเรื่องของคู่นี้ที่ยังไม่จบ ข้อความจะต่อในเรื่องเดิม */
export function NewConsultationDialog({ side, searchStudents, onClose, onSent }: {
  side: ConsultationSide; searchStudents: SearchStudents; onClose: () => void; onSent: () => void;
}) {
  const id = useId();
  const [query, setQuery] = useState("");
  const [options, setOptions] = useState<StudentSearchOption[]>([]);
  const [searching, setSearching] = useState(false);
  const [student, setStudent] = useState<StudentSearchOption | null>(null);
  const [teacher, setTeacher] = useState<Teacher | null>(null);
  const [message, setMessage] = useState("");
  const [isUrgent, setIsUrgent] = useState(false);
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const toTeacher = side === "STUDENT_DEVELOPMENT";

  useEffect(() => {
    const search = query.trim();
    setOptions([]);
    if (search.length < SEARCH_MIN_CHARS) {
      setSearching(false);
      return;
    }
    setSearching(true);
    const request = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const found = await searchStudents(search, request.signal);
        if (!request.signal.aborted) setOptions(found);
      } catch (cause) {
        if (!request.signal.aborted) setError(getApiErrorMessage(cause, "ค้นหานักศึกษาไม่สำเร็จ กรุณาลองใหม่"));
      } finally {
        if (!request.signal.aborted) setSearching(false);
      }
    }, SEARCH_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
      request.abort();
    };
  }, [query, searchStudents]);

  const selectStudent = (next: StudentSearchOption | null) => {
    setStudent(next);
    setTeacher(null);
    setQuery("");
    setError("");
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (sending) return;
    if (!student) return setError("กรุณาเลือกนักศึกษา");
    if (toTeacher && !teacher) return setError("กรุณาเลือกอาจารย์");
    const text = consultationMessage.safeParse(message);
    if (!text.success) return setError("กรุณาเขียนเรื่องที่อยากคุย");
    setSending(true);
    setError("");
    try {
      await api.post(CONSULTATION_SIDES[side].path, {
        studentId: student.id, message: text.data, isUrgent, ...(toTeacher ? { teacherId: teacher?.id } : {}),
      });
    } catch (cause) {
      setError(getApiErrorMessage(cause, "ส่งเรื่องไม่สำเร็จ กรุณาลองใหม่"));
      setSending(false);
      return;
    }
    onSent();
  };

  return (
    <AppDialogShell labelledBy={`${id}-title`} panelClassName="max-w-lg" onEscape={sending ? undefined : onClose}>
      <AppDialogHeader titleId={`${id}-title`} title={toTeacher ? "ส่งเรื่องถึงอาจารย์" : "ส่งเรื่องถึงงานพัฒนานักศึกษา"} onClose={onClose} busy={sending} />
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
              label="นักศึกษา" hint="ค้นด้วยชื่อหรือรหัส อย่างน้อย 2 ตัวอักษร" query={query} onQueryChange={setQuery}
              options={options} selectedId="" onSelect={selectStudent} isLoading={searching}
              emptyMessage={query.trim().length < SEARCH_MIN_CHARS ? "พิมพ์ชื่อหรือรหัสเพื่อค้นหา" : undefined}
            />
          )}
          {toTeacher && student ? (
            <TeacherPicker key={student.id} studentId={student.id} selected={teacher} disabled={sending} onSelect={setTeacher} onError={setError} />
          ) : null}
          <div>
            <label htmlFor={`${id}-message`} className="mb-1.5 block text-sm font-semibold text-slate-700">เรื่องที่อยากคุย</label>
            <textarea
              id={`${id}-message`} rows={4} maxLength={MESSAGE_LIMIT} required value={message} disabled={sending}
              onChange={(event) => setMessage(event.target.value)} className={fieldClass}
            />
          </div>
          <label className="flex min-h-11 w-fit cursor-pointer items-center gap-3 text-sm font-medium text-slate-800">
            <input type="checkbox" checked={isUrgent} disabled={sending} onChange={(event) => setIsUrgent(event.target.checked)} className="size-4 accent-red-600" />
            เรื่องด่วน
          </label>
          {error ? <InlineAlert>{error}</InlineAlert> : null}
        </div>
        <div className="flex shrink-0 flex-col-reverse justify-center gap-2 border-t border-slate-200 bg-slate-50 p-4 sm:flex-row">
          <button type="button" onClick={onClose} disabled={sending} className={UI_DIALOG_CANCEL}>ยกเลิก</button>
          <button type="submit" disabled={sending} className={UI_DIALOG_PRIMARY}>
            <ConfirmSubmitLabel busy={sending}>{sending ? "กำลังส่ง" : "ส่งเรื่อง"}</ConfirmSubmitLabel>
          </button>
        </div>
      </form>
    </AppDialogShell>
  );
}
