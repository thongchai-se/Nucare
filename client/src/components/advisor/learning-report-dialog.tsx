"use client";

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { AppDialogHeader, AppDialogShell } from "@/components/ui/app-dialog-shell";
import { ConfirmSubmitLabel } from "@/components/ui/confirm-submit-label";
import { InlineAlert } from "@/components/ui/inline-alert";
import { getApiErrorMessage } from "@/lib/api-error";
import api from "@/lib/axios";
import {
  LEARNING_CATEGORIES, LEARNING_TYPE_LABEL, learningReportFormSchema, type LearningIssue, type LearningIssueCategory, type LearningIssueType,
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

/** ฟอร์มแจ้งปัญหาการเรียนรายวิชาหรือการฝึกปฏิบัติ ใช้ได้กับนักศึกษาทุกคนรวมถึงในที่ปรึกษาของตนเอง */
export function LearningReportDialog({ onClose, onSaved }: {
  onClose: () => void;
  onSaved: (result: { id: string; message: string; issues: LearningIssue[] }) => void;
}) {
  const today = localDateInputValue();
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [student, setStudent] = useState<StudentSearchOption | null>(null);
  const [form, setForm] = useState({
    type: "COURSE" as LearningIssueType, category: "" as LearningIssueCategory | "", absenceCount: "", courseCode: "", courseName: "",
    practiceSite: "", occurredAt: today, details: "",
  });
  const search = useStudentSearch(setError);

  const set = (changed: Partial<typeof form>) => {
    setForm((current) => ({ ...current, ...changed }));
    setError("");
  };
  const setType = (type: LearningIssueType) =>
    set({ type, category: LEARNING_CATEGORIES[type].some(({ value }) => value === form.category) ? form.category : "" });

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    const parsed = learningReportFormSchema.safeParse({ ...form, studentId: student?.id ?? "" });
    if (!parsed.success || form.occurredAt > today) {
      setError(parsed.success ? "วันที่พบต้องไม่เกินวันนี้" : parsed.error.issues[0].message);
      return;
    }
    setSaving(true);
    setError("");
    try {
      const { data } = await api.post<{ id: string; message: string; issues: LearningIssue[] }>("/api/advisor/learning-issues", parsed.data);
      onSaved(data);
    } catch (cause) {
      setError(getApiErrorMessage(cause, "บันทึกไม่สำเร็จ กรุณาลองใหม่"));
      setSaving(false);
    }
  };

  return (
    <AppDialogShell labelledBy="learning-report-title" onEscape={saving ? undefined : onClose} panelClassName="max-w-lg">
      <AppDialogHeader titleId="learning-report-title" title="แจ้งปัญหาการเรียนหรือการฝึก" onClose={onClose} busy={saving} />
      <form onSubmit={submit} noValidate className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5 sm:p-6">
          <StudentSearchPicker
            query={search.query} onQueryChange={search.setQuery} options={search.options} isLoading={search.loading}
            selectedId={student?.id ?? ""} selectedStudent={student}
            onSelect={(next) => { setStudent(next); setError(""); if (next) search.setQuery(""); }}
            emptyMessage={search.query.trim().length < 2 ? "พิมพ์ชื่อหรือรหัสอย่างน้อย 2 ตัว" : "ไม่พบนักศึกษาที่ค้นหา"}
          />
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
          {form.category === "ABSENCE" ? (
            <Field id="learning-absence" label="จำนวนครั้งที่ขาด">
              <input
                id="learning-absence" type="number" inputMode="numeric" min={1} max={200} value={form.absenceCount}
                onChange={(event) => set({ absenceCount: event.target.value })} className={`${FIELD} max-w-32 tabular-nums`}
              />
            </Field>
          ) : null}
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
          <Field id="learning-date" label="วันที่พบ">
            <input
              id="learning-date" type="date" max={today} value={form.occurredAt} onChange={(event) => set({ occurredAt: event.target.value })}
              className={`${FIELD} max-w-52`}
            />
          </Field>
          <Field id="learning-details" label="รายละเอียด">
            <textarea id="learning-details" rows={4} maxLength={2000} value={form.details} onChange={(event) => set({ details: event.target.value })} className={FIELD} />
            <p className="text-xs text-slate-600">เห็นเฉพาะคุณและอาจารย์ที่ปรึกษาของนักศึกษา นักศึกษาไม่เห็นข้อความนี้</p>
          </Field>
          {error ? <InlineAlert>{error}</InlineAlert> : null}
        </div>
        <div className="flex flex-col-reverse justify-center gap-3 border-t border-slate-100 bg-slate-50 p-5 sm:flex-row">
          <button type="button" onClick={onClose} disabled={saving} className={UI_DIALOG_CANCEL}>ยกเลิก</button>
          <button type="submit" disabled={saving} className={UI_DIALOG_PRIMARY}><ConfirmSubmitLabel busy={saving}>บันทึก</ConfirmSubmitLabel></button>
        </div>
      </form>
    </AppDialogShell>
  );
}
