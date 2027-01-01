"use client";

import { useNameOrYou } from "@/hooks/use-name-or-you";
import { useMemo } from "react";
import { prepareRoadmapSteps } from "./observation-roadmap-prepare";

export type ObservationRoadmapStepKind =
  | "reported"
  | "acknowledged"
  | "closed"
  | "referred"
  | "sent"
  | "accepted"
  | "care";

export type ObservationRoadmapStep = {
  key: string;
  label: string;
  at: string;
  actorName?: string;
  detail?: string;
  kind?: ObservationRoadmapStepKind;
};

/** ขั้นที่รายละเอียดซ้ำกับชื่อขั้นและชื่อผู้ทำอยู่แล้ว */
const PLAIN_STEPS: ReadonlySet<ObservationRoadmapStepKind> = new Set(["reported", "sent", "acknowledged", "accepted"]);

/** เหตุการณ์ที่เกิดขึ้นแล้วตามลำดับเวลา อ่านได้ครบโดยไม่ต้องกด */
export function ObservationRoadmap({ steps, formatThaiDateTime }: {
  steps: ObservationRoadmapStep[];
  formatThaiDateTime: (value: string) => string;
}) {
  const nameOrYou = useNameOrYou();
  const shown = useMemo(() => prepareRoadmapSteps(steps), [steps]);
  if (!shown.length) return null;
  return (
    <ol className="space-y-4">
      {shown.map((step, index) => {
        const detail = step.kind && PLAIN_STEPS.has(step.kind) ? "" : step.detail?.trim();
        return (
          <li key={step.key} className="relative flex gap-3">
            {index < shown.length - 1 ? <span className="absolute bottom-[-1.25rem] left-[5px] top-4 w-0.5 bg-slate-200" aria-hidden /> : null}
            <span className={`relative mt-1.5 size-3 shrink-0 rounded-full ${index === shown.length - 1 ? "bg-[#0057A8]" : "bg-slate-300"}`} aria-hidden />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-900 [overflow-wrap:anywhere]">{step.label.replace("\n", "ให้")}</p>
              <p className="mt-0.5 text-xs text-slate-600">{[step.actorName ? nameOrYou(step.actorName) : "", formatThaiDateTime(step.at)].filter(Boolean).join(" · ")}</p>
              {detail ? <p className="mt-1 whitespace-pre-wrap text-sm text-slate-800 [overflow-wrap:anywhere]">{detail}</p> : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
