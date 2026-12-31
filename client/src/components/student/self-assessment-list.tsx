"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { InlineAlert } from "@/components/ui/inline-alert";
import { getApiErrorMessage } from "@/lib/api-error";
import api from "@/lib/axios";
import { promptForHealthConsent } from "@/lib/student-privacy";
import { formatThaiDate } from "@/lib/student-dashboard";
import { getStudentSurveyHref } from "@/lib/student-survey";
import { UI_BUTTON_SECONDARY } from "@/lib/ui-classes";
import type { SelfAssessment, SurveyInstrumentCode } from "@/types/survey";

/** แบบประเมินที่นักศึกษาเริ่มเองได้โดยไม่ต้องรอรอบของคณะ */
export function SelfAssessmentList({ items }: { items: SelfAssessment[] }) {
  const router = useRouter();
  const [starting, setStarting] = useState<SurveyInstrumentCode | null>(null);
  const [error, setError] = useState("");

  const start = async (instrument: SurveyInstrumentCode) => {
    setStarting(instrument);
    setError("");
    try {
      const { data } = await api.post<{ waveId: string }>("/api/student/surveys/self-start", { instrument });
      router.push(getStudentSurveyHref({ id: instrument, waveId: data.waveId }));
    } catch (startError) {
      setStarting(null);
      if (!promptForHealthConsent(startError, () => void start(instrument))) {
        setError(getApiErrorMessage(startError, "เปิดแบบประเมินไม่สำเร็จ กรุณาลองอีกครั้ง"));
      }
    }
  };

  return (
    <section aria-labelledby="self-assessment-heading" className="space-y-4">
      <div>
        <h2 id="self-assessment-heading" className="font-display text-xl font-medium text-slate-950 sm:text-[1.7rem] sm:leading-8">ทำแบบประเมินเอง</h2>
        <p className="mt-1 max-w-prose text-sm leading-6 text-slate-700">ทำได้ทุกเมื่อ แบบเดิมทำซ้ำได้เมื่อครบ 1 สัปดาห์</p>
      </div>
      {error ? <InlineAlert>{error}</InlineAlert> : null}
      <ul className="divide-y divide-slate-200 overflow-hidden rounded-2xl border border-slate-200 bg-white">
        {items.map(({ instrument, title, questionCount, availableFrom }) => (
          <li key={instrument} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6 sm:px-5">
            <div className="min-w-0">
              <h3 className="font-semibold leading-snug text-slate-950 [overflow-wrap:anywhere]">{title}</h3>
              <p className="mt-0.5 text-sm text-slate-600">{questionCount} ข้อ</p>
            </div>
            {availableFrom ? (
              <p className="shrink-0 text-sm font-medium text-slate-700">ทำได้อีกครั้ง {formatThaiDate(availableFrom)}</p>
            ) : (
              <button type="button" disabled={starting !== null} onClick={() => void start(instrument)}
                aria-label={`เริ่มทำ ${title}`} className={`${UI_BUTTON_SECONDARY} min-h-11 shrink-0`}>
                {starting === instrument ? <Loader2 className="size-4 shrink-0 animate-spin" aria-hidden="true" /> : null}
                เริ่มทำ
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
