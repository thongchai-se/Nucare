"use client";

import { useState } from "react";
import { BookOpen, Check } from "lucide-react";
import { FinishStepButton } from "./finish-step-button";
import { RoleToast } from "@/components/role-toast";
import {
  STEP_OWNER_LABEL, courseTitle, formatLearningDate, isStepOverdue, type StudentLearningPlan as LearningPlan,
} from "@/lib/learning-issues";

/** แผนช่วยเหลือการเรียนที่อาจารย์วางไว้ นักศึกษากดได้เฉพาะขั้นตอนของตน ไม่แสดงเมื่อไม่มีแผน */
export function StudentLearningPlan({ plans: loaded, className = "" }: { plans: readonly LearningPlan[]; className?: string }) {
  const [updated, setUpdated] = useState<readonly LearningPlan[]>();
  const [notice, setNotice] = useState("");
  const plans = updated ?? loaded;
  const now = new Date();

  if (!plans.length) return null;
  return (
    <section id="learning-plan" aria-labelledby="home-learning-plan" className={`scroll-mt-28 ${className}`}>
      <h2 id="home-learning-plan" className="flex items-center gap-2.5 font-display text-lg font-medium text-slate-950">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-emerald-50 text-emerald-800">
          <BookOpen className="size-4" aria-hidden="true" />
        </span>
        แผนช่วยเหลือการเรียน
      </h2>
      <div className="mt-2 divide-y divide-slate-200">
        {plans.map((plan) => (
          <div key={plan.id} className="py-4 last:pb-0">
            <h3 className="font-semibold leading-6 text-slate-950 [overflow-wrap:anywhere]">{courseTitle(plan)}</h3>
            <ol className="mt-3 space-y-3">
              {plan.steps.map((step) => (
                <li key={step.id} className="flex gap-3">
                  <span className={`mt-0.5 grid size-5 shrink-0 place-items-center rounded-full ${step.doneAt ? "bg-emerald-700 text-white" : "border-2 border-slate-400"}`}>
                    {step.doneAt ? <Check className="size-3.5" strokeWidth={3} aria-hidden="true" /> : null}
                    <span className="sr-only">{step.doneAt ? "เสร็จแล้ว" : "ยังไม่เสร็จ"}</span>
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm leading-6 text-slate-900 [overflow-wrap:anywhere]">{step.title}</p>
                    <p className="text-sm leading-6 text-slate-600">
                      {step.owner === "STUDENT" ? "คุณ" : STEP_OWNER_LABEL[step.owner]}
                      {step.doneAt ? " · เสร็จแล้ว" : step.dueAt ? ` · ${isStepOverdue(step, now) ? "เลยกำหนด" : "ภายใน"} ${formatLearningDate(step.dueAt)}` : ""}
                    </p>
                  </div>
                  {step.owner === "STUDENT" && !step.doneAt ? (
                    <FinishStepButton<{ message: string; learningPlans: LearningPlan[] }>
                      title={step.title} url={`/api/student/learning-plans/${encodeURIComponent(plan.id)}/steps/${encodeURIComponent(step.id)}/done`}
                      onDone={({ message, learningPlans }) => { setUpdated(learningPlans); setNotice(message); }}
                    />
                  ) : null}
                </li>
              ))}
            </ol>
          </div>
        ))}
      </div>
      <RoleToast open={Boolean(notice)} title={notice} onClose={() => setNotice("")} />
    </section>
  );
}
