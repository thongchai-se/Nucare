"use client";

import { Printer } from "lucide-react";
import { createPortal } from "react-dom";
import { assessmentScoreText } from "@/lib/assessment-score";
import { useAuth } from "@/context/auth.context";
import { usePrintDocument } from "@/hooks/use-print-document";
import { facultyFullName } from "@/lib/brand";
import { UNREACHED_CONTACT, type CareEntry } from "@/lib/care-entries";
import { presentClinicalNote } from "@/lib/clinical-note-display";
import { formatThaiDate } from "@/lib/student-dashboard";
import { UI_ACTION_SECONDARY_COMPACT } from "@/lib/ui-classes";
import { sessionMeta } from "./care-history";
import { careLevelText } from "./case-progress";
import type { MentalHealthCase } from "./types";

type Props = {
  item: MentalHealthCase;
  riskLabel: string;
  entries: readonly CareEntry[];
  appointments: readonly { status: string }[];
  assessments: readonly { surveyTitle: string; totalScore: number | null; maxScore: number | null; symptomScore?: number | null; submittedAt: string | null }[];
};

/** พิมพ์สรุปผลการดูแลของเคสจากข้อมูลที่ผู้ดูแลเห็นอยู่แล้ว ไม่รวมบันทึกลับและบันทึกส่วนตัว */
export function CareSummaryButton({ item, riskLabel, entries, appointments, assessments }: Props) {
  const { user } = useAuth();
  const { printing, print } = usePrintDocument(`care-summary-${item.maskedStudentId}`);
  const met = appointments.filter(({ status }) => status === "COMPLETED").length;
  const missed = appointments.filter(({ status }) => status === "NO_SHOW").length;
  const scored = assessments.filter(({ submittedAt, totalScore }) => submittedAt && totalScore !== null);
  const visits = entries.filter(({ session }) => session).length;
  const calls = entries.filter(({ session, contactType }) => !session && contactType !== UNREACHED_CONTACT).length;
  const facts = [
    ["นักศึกษา", item.name],
    ["รหัสนักศึกษา", `${item.maskedStudentId} · ปี ${item.year}`],
    ["ผู้ดูแลเคส", user?.name ?? "-"],
    ["รับเรื่องเมื่อ", formatThaiDate(item.createdAt)],
    ["ผลประเมินล่าสุด", riskLabel],
    ["ระดับการติดตาม", item.careLevel ? careLevelText(item.careLevel) : "ยังไม่เลือกสี"],
    ["การพบตามนัด", `พบแล้ว ${met} ครั้ง · ไม่มาตามนัด ${missed} ครั้ง`],
    ["การดูแล", `พบหรือให้คำปรึกษา ${visits} ครั้ง · ติดตามอาการ ${calls} ครั้ง`],
  ];

  return (
    <>
      <button type="button" onClick={print} className={UI_ACTION_SECONDARY_COMPACT}>
        <Printer className="size-4 shrink-0" aria-hidden /> พิมพ์สรุปผลการดูแล
      </button>
      {printing ? createPortal(
        <div className="print-report print-portrait text-sm leading-relaxed text-black">
          <p className="text-right font-semibold">ข้อมูลลับ ใช้เพื่อการดูแลเท่านั้น</p>
          <h1 className="mt-2 text-center font-display text-xl font-semibold">สรุปผลการดูแลนักศึกษา</h1>
          <p className="text-center">{facultyFullName}</p>
          <p className="mt-4 text-right">วันที่พิมพ์ {formatThaiDate(new Date().toISOString())}</p>
          <dl className="mt-4 grid grid-cols-[9rem_1fr] gap-y-1">
            {facts.map(([label, value]) => (
              <div key={label} className="contents"><dt className="font-semibold">{label}</dt><dd className="[overflow-wrap:anywhere]">{value}</dd></div>
            ))}
          </dl>
          {scored.length ? (
            <>
              <h2 className="mt-6 font-semibold">ผลประเมิน</h2>
              <ul className="mt-1 list-disc pl-6">
                {scored.map(({ surveyTitle, submittedAt, ...score }, index) => (
                  <li key={index}>{surveyTitle} {assessmentScoreText(score)} คะแนน ({formatThaiDate(submittedAt!)})</li>
                ))}
              </ul>
            </>
          ) : null}
          <h2 className="mt-6 font-semibold">ความก้าวหน้าตามลำดับเวลา</h2>
          {entries.length ? [...entries].reverse().map(({ id, date, contactType, followUp, session }) => (
            <section key={id} className="mt-3 break-inside-avoid border-t border-black pt-2">
              <p className="font-semibold">{[formatThaiDate(date), contactType, session && sessionMeta(session)].filter(Boolean).join(" · ")}</p>
              {session ? (
                <>
                  <p className="mt-1 whitespace-pre-wrap [overflow-wrap:anywhere]">{presentClinicalNote(session.summary)}</p>
                  <p className="mt-1 whitespace-pre-wrap [overflow-wrap:anywhere]">{presentClinicalNote(session.interventionPlan)}</p>
                </>
              ) : [["อาการ", followUp?.symptoms], ["ประเด็นติดตาม", followUp?.issue], ["ผลลัพธ์", followUp?.outcome]].map(([label, value]) => value ? (
                <p key={label} className="mt-1 whitespace-pre-wrap [overflow-wrap:anywhere]">{label}: {value}</p>
              ) : null)}
            </section>
          )) : <p className="mt-1">ยังไม่มีบันทึกการดูแล</p>}
          <section className="mt-12 ml-auto w-64 break-inside-avoid text-center">
            <p className="mt-10 border-b border-black" />
            <p className="mt-1">({user?.name})</p>
          </section>
        </div>,
        document.body,
      ) : null}
    </>
  );
}
