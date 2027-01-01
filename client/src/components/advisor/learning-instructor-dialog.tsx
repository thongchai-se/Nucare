"use client";

import { useState, type FormEvent } from "react";
import { TeacherPicker, type TeacherOption } from "@/components/teacher-picker";
import { AppDialogHeader, AppDialogShell } from "@/components/ui/app-dialog-shell";
import { ConfirmSubmitLabel } from "@/components/ui/confirm-submit-label";
import { InlineAlert } from "@/components/ui/inline-alert";
import { UI_DIALOG_CANCEL, UI_DIALOG_PRIMARY } from "@/lib/ui-classes";

export const LEARNING_TEACHERS_PATH = "/api/advisor/learning-issues/teachers";

/** ที่ปรึกษาเลือกหรือเปลี่ยนอาจารย์ผู้สอนที่จะช่วยเรื่องนี้ */
export function LearningInstructorDialog({ studentName, currentName, busy, error, onSave, onClose }: {
  studentName: string;
  currentName: string | null;
  busy: boolean;
  /** ข้อผิดพลาดจากการบันทึก */
  error: string;
  onSave: (teacherId: string) => void;
  onClose: () => void;
}) {
  const [teacher, setTeacher] = useState<TeacherOption | null>(null);
  const [problem, setProblem] = useState("");

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    if (!teacher) return setProblem("กรุณาเลือกอาจารย์");
    setProblem("");
    onSave(teacher.id);
  };

  return (
    <AppDialogShell labelledBy="learning-instructor-title" onEscape={busy ? undefined : onClose} panelClassName="max-w-lg">
      <AppDialogHeader titleId="learning-instructor-title" title={currentName ? "เปลี่ยนอาจารย์ผู้สอน" : "เลือกอาจารย์ผู้สอน"} subtitle={studentName} onClose={onClose} busy={busy} />
      <form onSubmit={submit} noValidate className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5 sm:p-6">
          <TeacherPicker
            path={LEARNING_TEACHERS_PATH} legend="ให้อาจารย์คนไหนช่วย" idleMessage="พิมพ์ชื่ออาจารย์เพื่อค้นหา" selected={teacher} disabled={busy}
            onSelect={(next) => { setTeacher(next); setProblem(""); }} onError={setProblem}
          />
          <p className="text-sm text-slate-700">อาจารย์คนนี้จะเห็นเรื่องและแผนนี้ และได้รับอีเมล{currentName ? ` ขั้นตอนของ ${currentName} ที่ยังไม่เสร็จจะเป็นของคนใหม่` : ""}</p>
          {problem || error ? <InlineAlert>{problem || error}</InlineAlert> : null}
        </div>
        <div className="flex flex-col-reverse justify-center gap-3 border-t border-slate-100 bg-slate-50 p-5 sm:flex-row">
          <button type="button" onClick={onClose} disabled={busy} className={UI_DIALOG_CANCEL}>ยกเลิก</button>
          <button type="submit" disabled={busy} className={UI_DIALOG_PRIMARY}><ConfirmSubmitLabel busy={busy}>บันทึก</ConfirmSubmitLabel></button>
        </div>
      </form>
    </AppDialogShell>
  );
}
