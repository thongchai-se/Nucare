"use client";

import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { X } from "lucide-react";
import { AppDialogHeader, AppDialogShell } from "@/components/ui/app-dialog-shell";
import { ConfirmSubmitLabel } from "@/components/ui/confirm-submit-label";
import { InlineAlert } from "@/components/ui/inline-alert";
import { getApiErrorMessage } from "@/lib/api-error";
import api from "@/lib/axios";
import {
  LEARNING_CATEGORIES, LEARNING_TYPE_LABEL, MAX_REPORTED_STUDENTS, learningReportFormSchema, type LearningIssue, type LearningIssueCategory, type LearningIssueType,
} from "@/lib/learning-issues";
import { localDateInputValue } from "@/lib/schedule-datetime";
import { UI_DIALOG_CANCEL, UI_DIALOG_PRIMARY } from "@/lib/ui-classes";
import { StudentSearchPicker, type StudentSearchOption } from "./student-search-picker";

const FIELD = "min-h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-blue-500";
const OPTION = "flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 px-3 py-3 text-sm font-semibold text-slate-900 hover:bg-slate-50 has-[:checked]:border-[#0057A8] has-[:checked]:bg-blue-50 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-blue-500";
const TYPES = Object.keys(LEARNING_TYPE_LABEL) as LearningIssueType[];

/** ค้นนักศึกษาหลังหยุดพิมพ์ชั่วครู่ คำค้นเก่าถูกยกเลิก */
function useStudentSearch(onError: (message: string) => void) {
  const [query, setQuery] = useState("");
  const [options, setOptions] = useState<StudentSearchOption[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const search = query.trim();
    if (search.length < 2) {
      setOptions([]);
      setLoading(false);
      return;
    }
    const request = new AbortController();
    setLoading(true);
    const timer = window.setTimeout(() => {
      api.get<{ students: StudentSearchOption[] }>("/api/advisor/learning-issues/students", { params: { search }, signal: request.signal })
        .then(({ data }) => { setOptions(data.students); setLoading(false); })
        .catch((cause: unknown) => {
          if (request.signal.aborted) return;
          setLoading(false);
          onError(getApiErrorMessage(cause, "ค้นหานักศึกษาไม่สำเร็จ"));
        });
    }, 280);
    return () => {
      request.abort();
      window.clearTimeout(timer);
    };
  }, [onError, query]);

  return { query, setQuery, options, loading };
}

function Choice({ name, label, checked, onChange }: { name: string; label: string; checked: boolean; onChange: () => void }) {
  return (
    <label className={OPTION}>
      <input type="radio" name={name} checked={checked} onChange={onChange} className="size-4 shrink-0 accent-[#0057A8]" />
      {label}
    </label>
  );
}

function Field({ id, label, optional = false, children }: { id: string; label: string; optional?: boolean; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-sm font-bold text-slate-700">{label}{optional ? <span className="font-normal text-slate-600"> (ไม่บังคับ)</span> : null}</label>
      {children}
    </div>
  );
}

/** บอกว่าเรื่องจะไปถึงใคร ที่ปรึกษาของนักศึกษาแต่ละคนอาจไม่ใช่คนเดียวกัน */
function destinationText(total: number, mine: number): string {
  if (mine === total) {
    return total === 1
      ? "คุณเป็นที่ปรึกษาของนักศึกษาคนนี้ บันทึกแล้ววางแผนช่วยและเลือกอาจารย์ผู้สอนที่จะประสานได้ต่อ"
      : "ทุกคนอยู่ในที่ปรึกษาของคุณ บันทึกแล้ววางแผนช่วยต่อได้ทีละคน";
  }
  const sent = total === 1 ? "เรื่องนี้จะส่งถึงอาจารย์ที่ปรึกษาของนักศึกษา" : "ระบบแยกเป็นคนละเรื่อง และส่งถึงอาจารย์ที่ปรึกษาของแต่ละคน";
  return `${sent}${mine ? ` ยกเว้น ${mine} คนที่อยู่ในที่ปรึกษาของคุณ คุณวางแผนช่วยเอง` : ""}`;
}

/** ฟอร์มแจ้งปัญหาการเรียนรายวิชาหรือการฝึกปฏิบัติ แจ้งเรื่องเดียวกันของหลายคนได้ในครั้งเดียว ใช้ได้กับนักศึกษาทุกคนรวมถึงในที่ปรึกษาของตนเอง */
export function LearningReportDialog({ isAdvisee, onClose, onSaved }: {
  /** นักศึกษาที่เลือกอยู่ในที่ปรึกษาของผู้ใช้ จึงวางแผนต่อเองแทนการส่งให้คนอื่น */
  isAdvisee: (studentId: string) => boolean;
  onClose: () => void;
  onSaved: (result: { ids: string[]; message: string; issues: LearningIssue[] }) => void;
}) {
  const today = localDateInputValue();
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [students, setStudents] = useState<StudentSearchOption[]>([]);
  const [absences, setAbsences] = useState<Record<string, string>>({});
  const [form, setForm] = useState({
    type: "COURSE" as LearningIssueType, category: "" as LearningIssueCategory | "", courseCode: "", courseName: "",
    practiceSite: "", occurredAt: today, details: "",
  });
  const search = useStudentSearch(setError);
  const mineCount = students.filter(({ id }) => isAdvisee(id)).length;
  const allMine = students.length > 0 && mineCount === students.length;
  const choices = useMemo(() => search.options.filter(({ id }) => !students.some((student) => student.id === id)), [search.options, students]);
  const askAbsence = form.category === "ABSENCE";

  const addStudent = (student: StudentSearchOption | null) => {
    if (!student) return;
    if (students.length >= MAX_REPORTED_STUDENTS) return setError(`แจ้งได้ครั้งละไม่เกิน ${MAX_REPORTED_STUDENTS} คน`);
    setStudents((current) => [...current, student]);
    search.setQuery("");
    setError("");
  };

  const set = (changed: Partial<typeof form>) => {
    setForm((current) => ({ ...current, ...changed }));
    setError("");
  };
  const setType = (type: LearningIssueType) =>
    set({ type, category: LEARNING_CATEGORIES[type].some(({ value }) => value === form.category) ? form.category : "" });

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    const parsed = learningReportFormSchema.safeParse({
      ...form, students: students.map(({ id }) => ({ studentId: id, absenceCount: absences[id] ?? "" })),
    });
    if (!parsed.success || form.occurredAt > today) {
      setError(parsed.success ? "วันที่พบต้องไม่เกินวันนี้" : parsed.error.issues[0].message);
      return;
    }
    setSaving(true);
    setError("");
    try {
      const { data } = await api.post<{ ids: string[]; message: string; issues: LearningIssue[] }>("/api/advisor/learning-issues", parsed.data);
      onSaved(data);
    } catch (cause) {
      setError(getApiErrorMessage(cause, "บันทึกไม่สำเร็จ กรุณาลองใหม่"));
      setSaving(false);
    }
  };

  return (
    <AppDialogShell labelledBy="learning-report-title" onEscape={saving ? undefined : onClose} panelClassName="max-w-lg">
      <AppDialogHeader titleId="learning-report-title" title={allMine ? "บันทึกปัญหาการเรียนหรือการฝึก" : "แจ้งปัญหาการเรียนหรือการฝึก"} onClose={onClose} busy={saving} />
      <form onSubmit={submit} noValidate className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5 sm:p-6">
          <fieldset>
            <legend className="mb-2 text-sm font-bold text-slate-700">เกี่ยวกับ</legend>
            <div className="grid grid-cols-2 gap-2">
              {TYPES.map((type) => <Choice key={type} name="learning-type" label={LEARNING_TYPE_LABEL[type]} checked={form.type === type} onChange={() => setType(type)} />)}
            </div>
          </fieldset>
          <fieldset>
            <legend className="mb-2 text-sm font-bold text-slate-700">ปัญหาที่พบ</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {LEARNING_CATEGORIES[form.type].map(({ value, label }) => (
                <Choice key={value} name="learning-category" label={label} checked={form.category === value} onChange={() => set({ category: value })} />
              ))}
            </div>
          </fieldset>
          <div className="grid gap-4 sm:grid-cols-[9rem_minmax(0,1fr)]">
            <Field id="learning-code" label="รหัสวิชา" optional>
              <input id="learning-code" value={form.courseCode} maxLength={20} onChange={(event) => set({ courseCode: event.target.value })} className={FIELD} />
            </Field>
            <Field id="learning-course" label="ชื่อวิชา">
              <input id="learning-course" value={form.courseName} maxLength={200} onChange={(event) => set({ courseName: event.target.value })} className={FIELD} />
            </Field>
          </div>
          {form.type === "PRACTICE" ? (
            <Field id="learning-site" label="แหล่งฝึก" optional>
              <input id="learning-site" value={form.practiceSite} maxLength={200} onChange={(event) => set({ practiceSite: event.target.value })} className={FIELD} />
            </Field>
          ) : null}
          <div className="space-y-3">
            <StudentSearchPicker
              label="นักศึกษา (เลือกได้หลายคน)" hint="พิมพ์ชื่อหรือรหัส แล้วกดชื่อเพื่อเพิ่ม"
              query={search.query} onQueryChange={search.setQuery} options={choices} isLoading={search.loading} selectedId="" onSelect={addStudent}
              emptyMessage={search.query.trim().length < 2 ? "พิมพ์ชื่อหรือรหัสอย่างน้อย 2 ตัว" : search.options.length ? "เลือกคนที่พบไว้แล้ว" : "ไม่พบนักศึกษาที่ค้นหา"}
            />
            {students.length ? (
              <div>
                <p className="text-sm font-bold text-slate-700">เลือกแล้ว {students.length.toLocaleString("th-TH")} คน</p>
                <ul className="mt-2 divide-y divide-slate-100 rounded-xl border border-slate-200">
                  {students.map(({ id, name, studentId }) => (
                    <li key={id} className="flex items-center gap-3 py-2 pl-3 pr-1">
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium text-slate-900 [overflow-wrap:anywhere]">{name}</span>
                        <span className="block text-xs text-slate-600">{studentId ?? "ไม่มีรหัสนักศึกษา"}{isAdvisee(id) ? " · ในที่ปรึกษาของคุณ" : ""}</span>
                      </span>
                      {askAbsence ? (
                        <label className="flex shrink-0 items-center gap-2 text-sm text-slate-700">
                          <span>ขาด<span className="sr-only"> ของ {name}</span></span>
                          <input
                            type="number" inputMode="numeric" min={1} max={200} value={absences[id] ?? ""}
                            onChange={(event) => { const { value } = event.target; setAbsences((current) => ({ ...current, [id]: value })); setError(""); }}
                            className="min-h-11 w-16 rounded-xl border border-slate-200 bg-slate-50 px-2 text-center text-sm tabular-nums outline-none focus:ring-2 focus:ring-blue-500"
                          />
                          ครั้ง
                        </label>
                      ) : null}
                      <button
                        type="button" aria-label={`เอา ${name} ออก`} onClick={() => setStudents((current) => current.filter((student) => student.id !== id))}
                        className="grid size-11 shrink-0 place-items-center rounded-full text-slate-600 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                      >
                        <X className="size-4" aria-hidden />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {students.length ? <InlineAlert tone="info">{destinationText(students.length, mineCount)}</InlineAlert> : null}
          </div>
          <Field id="learning-date" label="วันที่พบ">
            <input
              id="learning-date" type="date" max={today} value={form.occurredAt} onChange={(event) => set({ occurredAt: event.target.value })}
              className={`${FIELD} max-w-52`}
            />
          </Field>
          <Field id="learning-details" label="รายละเอียด">
            <textarea id="learning-details" rows={4} maxLength={2000} value={form.details} onChange={(event) => set({ details: event.target.value })} className={FIELD} />
            <p className="text-xs text-slate-600">{students.length > 1
              ? "ใช้ข้อความเดียวกันทุกคน อย่าใส่ชื่อนักศึกษา เพราะที่ปรึกษาของคนอื่นจะเห็นด้วย"
              : "อาจารย์ที่เกี่ยวข้องอ่านข้อความนี้ นักศึกษาไม่เห็น"}</p>
          </Field>
          {error ? <InlineAlert>{error}</InlineAlert> : null}
        </div>
        <div className="flex flex-col-reverse justify-center gap-3 border-t border-slate-100 bg-slate-50 p-5 sm:flex-row">
          <button type="button" onClick={onClose} disabled={saving} className={UI_DIALOG_CANCEL}>ยกเลิก</button>
          <button type="submit" disabled={saving} className={UI_DIALOG_PRIMARY}><ConfirmSubmitLabel busy={saving}>{students.length > 1 ? `${allMine ? "บันทึก" : "แจ้ง"} ${students.length.toLocaleString("th-TH")} คน` : allMine ? "บันทึกและวางแผน" : "ส่งให้ที่ปรึกษา"}</ConfirmSubmitLabel></button>
        </div>
      </form>
    </AppDialogShell>
  );
}
