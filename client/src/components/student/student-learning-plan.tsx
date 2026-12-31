import { BookOpen, Check } from "lucide-react";
import { STEP_OWNER_LABEL, courseTitle, formatLearningDate, type StudentLearningPlan as LearningPlan } from "@/lib/learning-issues";

/** แผนช่วยเหลือการเรียนที่อาจารย์วางไว้ อ่านอย่างเดียว ไม่แสดงเมื่อไม่มีแผน */
export function StudentLearningPlan({ plans, className = "" }: { plans: readonly LearningPlan[]; className?: string }) {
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
                  <div className="min-w-0">
                    <p className="text-sm leading-6 text-slate-900 [overflow-wrap:anywhere]">{step.title}</p>
                    <p className="text-sm leading-6 text-slate-600">
                      {step.owner === "STUDENT" ? "คุณ" : STEP_OWNER_LABEL[step.owner]}
                      {step.doneAt ? " · เสร็จแล้ว" : step.dueAt ? ` · ภายใน ${formatLearningDate(step.dueAt)}` : ""}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        ))}
      </div>
    </section>
  );
}
