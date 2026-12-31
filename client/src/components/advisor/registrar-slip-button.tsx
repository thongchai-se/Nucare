"use client";

import { Printer } from "lucide-react";
import { createPortal } from "react-dom";
import { useAuth } from "@/context/auth.context";
import { usePrintDocument } from "@/hooks/use-print-document";
import { facultyFullName } from "@/lib/brand";
import { LEARNING_TYPE_LABEL, courseTitle, formatLearningDate, type LearningIssue } from "@/lib/learning-issues";
import { formatStudentIdDisplay } from "@/lib/student-id";
import { UI_ACTION_SECONDARY_COMPACT } from "@/lib/ui-classes";

/** พิมพ์ใบประสานงานถึงงานทะเบียน มีเฉพาะข้อมูลที่งานทะเบียนใช้ ไม่มีรายละเอียดที่อาจารย์แจ้ง */
export function RegistrarSlipButton({ issue }: { issue: LearningIssue }) {
  const { user } = useAuth();
  const { student } = issue;
  const { printing, print } = usePrintDocument(`registrar-${student.studentId ?? student.id}`);
  const requests = issue.steps.filter(({ owner, doneAt }) => owner === "REGISTRAR" && !doneAt);
  if (!requests.length) return null;
  const facts = [
    ["นักศึกษา", student.name],
    ["รหัสนักศึกษา", formatStudentIdDisplay(student.studentId)],
    ["ชั้นปี", student.studyYear ? String(student.studyYear) : "-"],
    ["รายวิชา", courseTitle(issue)],
    ["ประเภท", LEARNING_TYPE_LABEL[issue.type]],
    ...(issue.practiceSite ? [["แหล่งฝึก", issue.practiceSite]] : []),
  ];

  return (
    <>
      <button type="button" onClick={print} className={`${UI_ACTION_SECONDARY_COMPACT} min-h-11 sm:min-h-10`}>
        <Printer className="size-4 shrink-0" aria-hidden /> พิมพ์ใบประสานงานทะเบียน
      </button>
      {printing ? createPortal(
        <div className="print-report print-portrait text-sm leading-relaxed text-black">
          <h1 className="text-center font-display text-xl font-semibold">ใบประสานงานทะเบียน</h1>
          <p className="text-center">{facultyFullName}</p>
          <p className="mt-4 text-right">วันที่ {formatLearningDate(new Date())}</p>
          <dl className="mt-4 grid grid-cols-[8rem_1fr] gap-y-1">
            {facts.map(([label, value]) => (
              <div key={label} className="contents"><dt className="font-semibold">{label}</dt><dd className="[overflow-wrap:anywhere]">{value}</dd></div>
            ))}
          </dl>
          <h2 className="mt-6 font-semibold">เรื่องที่ขอให้งานทะเบียนดำเนินการ</h2>
          <ol className="mt-1 list-decimal space-y-1 pl-6">
            {requests.map(({ id, title, dueAt }) => (
              <li key={id} className="[overflow-wrap:anywhere]">{title}{dueAt ? ` (ภายใน ${formatLearningDate(dueAt)})` : ""}</li>
            ))}
          </ol>
          <section className="mt-12 grid grid-cols-2 gap-12">
            <div>
              <p>ผู้ประสาน</p>
              <p className="mt-10 border-b border-black" />
              <p className="mt-1 text-center">({user?.name})</p>
            </div>
            <div>
              <p>งานทะเบียน</p>
              <p className="mt-10 border-b border-black" />
              <p className="mt-1">วันที่</p>
            </div>
          </section>
          <section className="mt-8">
            <p>ผลการดำเนินการ</p>
            <p className="mt-8 border-b border-black" />
            <p className="mt-8 border-b border-black" />
          </section>
        </div>,
        document.body,
      ) : null}
    </>
  );
}
