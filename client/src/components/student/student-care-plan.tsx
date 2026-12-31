import { Check, HeartHandshake } from "lucide-react";
import type { StudentCarePlanStep } from "@/lib/care-plan";
import { formatThaiDate } from "@/lib/student-dashboard";

/** สิ่งที่ผู้ดูแลชวนให้นักศึกษาทำ อ่านอย่างเดียว ไม่แสดงเมื่อไม่มีรายการ */
export function StudentCarePlan({ steps, className = "" }: { steps: readonly StudentCarePlanStep[]; className?: string }) {
  if (!steps.length) return null;
  return (
    <section id="care-plan" aria-labelledby="home-care-plan" className={`scroll-mt-28 ${className}`}>
      <h2 id="home-care-plan" className="flex items-center gap-2.5 font-display text-lg font-medium text-slate-950">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-emerald-50 text-emerald-800">
          <HeartHandshake className="size-4" aria-hidden="true" />
        </span>
        แผนดูแลของคุณ
      </h2>
      <ol className="mt-4 space-y-3">
        {steps.map((step) => (
          <li key={step.id} className="flex gap-3">
            <span className={`mt-0.5 grid size-5 shrink-0 place-items-center rounded-full ${step.doneAt ? "bg-emerald-700 text-white" : "border-2 border-slate-400"}`}>
              {step.doneAt ? <Check className="size-3.5" strokeWidth={3} aria-hidden="true" /> : null}
              <span className="sr-only">{step.doneAt ? "เสร็จแล้ว" : "ยังไม่เสร็จ"}</span>
            </span>
            <div className="min-w-0">
              <p className="text-sm leading-6 text-slate-900 [overflow-wrap:anywhere]">{step.title}</p>
              <p className="text-sm leading-6 text-slate-600">
                {[step.doneAt ? "เสร็จแล้ว" : step.dueAt ? `ภายใน ${formatThaiDate(step.dueAt)}` : "", step.carerName ? `วางแผนโดย ${step.carerName}` : ""].filter(Boolean).join(" · ")}
              </p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
