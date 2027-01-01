"use client";

import { useId, type ReactNode } from "react";
import { AppDialogHeader, AppDialogShell } from "@/components/ui/app-dialog-shell";
import { StageTrack } from "@/components/ui/stage-track";
import { ObservationRoadmap, type ObservationRoadmapStep } from "./observation-roadmap";

/** เรื่องที่ส่งให้คนอื่นหนึ่งเรื่อง ตอบสามข้อตามลำดับ: ถึงขั้นไหน เราแจ้งอะไรไว้ และเกิดอะไรขึ้นแล้ว */
export function SentMatterDialog({ studentName, subtitle, stages, stage, now, hint, badges, reasonLabel, reason, steps, formatThaiDateTime, onClose }: {
  studentName: string;
  subtitle: string;
  stages: readonly string[];
  /** ลำดับขั้นที่กำลังอยู่ เท่ากับจำนวนขั้นเมื่อจบแล้ว */
  stage: number;
  now: string;
  hint?: string;
  badges?: ReactNode;
  reasonLabel: string;
  reason: string;
  steps: ObservationRoadmapStep[];
  formatThaiDateTime: (value: string) => string;
  onClose: () => void;
}) {
  const id = useId();
  return (
    <AppDialogShell labelledBy={`${id}-title`} onEscape={onClose} panelClassName="max-w-xl">
      <AppDialogHeader titleId={`${id}-title`} title={studentName} subtitle={subtitle} onClose={onClose} />
      <div className="min-h-0 flex-1 space-y-6 overflow-y-auto p-5 sm:p-6">
        <div className="space-y-4">
          <StageTrack stages={stages} current={stage} label="ขั้นของเรื่อง" />
          <div className="rounded-xl bg-slate-50 p-4">
            <p className="text-base font-bold text-slate-900 [overflow-wrap:anywhere]">{now}</p>
            {hint ? <p className="mt-1 whitespace-pre-wrap text-sm text-slate-700 [overflow-wrap:anywhere]">{hint}</p> : null}
            {badges ? <div className="mt-2 flex flex-wrap items-center gap-2 empty:hidden">{badges}</div> : null}
          </div>
        </div>
        <section>
          <h3 className="text-sm font-bold text-slate-900">{reasonLabel}</h3>
          <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-slate-800 [overflow-wrap:anywhere]">{reason}</p>
        </section>
        <section>
          <h3 className="mb-3 text-sm font-bold text-slate-900">ความคืบหน้า</h3>
          <ObservationRoadmap steps={steps} formatThaiDateTime={formatThaiDateTime} />
        </section>
      </div>
    </AppDialogShell>
  );
}
