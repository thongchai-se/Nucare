import { Check } from "lucide-react";

/** ลำดับขั้นของเรื่องหรือเคส current คือขั้นที่กำลังทำ เท่ากับจำนวนขั้นเมื่อจบครบแล้ว */
export function StageTrack({ stages, current, label }: { stages: readonly string[]; current: number; label: string }) {
  return (
    <ol className="grid grid-cols-4 gap-2" aria-label={label}>
      {stages.map((stage, index) => {
        const done = index < current;
        const active = index === current;
        return (
          <li key={stage} aria-current={active ? "step" : undefined} className={`border-t-4 pt-2 text-xs sm:text-sm ${done ? "border-emerald-700 text-slate-700" : active ? "border-[#0057A8] font-bold text-slate-900" : "border-slate-200 text-slate-600"}`}>
            {stage}{done ? <><Check className="ml-1 inline size-3.5 text-emerald-700" strokeWidth={3} aria-hidden /><span className="sr-only"> เสร็จแล้ว</span></> : null}
          </li>
        );
      })}
    </ol>
  );
}
