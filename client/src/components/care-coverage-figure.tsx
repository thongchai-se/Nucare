import { CARE_COVERAGE_LABEL, CARE_COVERAGE_NOTE, careCoveragePercent, careCoverageText, type CareCoverage } from "@/lib/care-coverage";

/** ตัวชี้วัด OKR 08 ใช้ร่วมกันบนหน้าแรกของผู้บริหารและในรายงานตามช่วงเวลา */
export function CareCoverageFigure({ coverage, period, className = "" }: { coverage: CareCoverage; period?: string; className?: string }) {
  const width = coverage.students ? (coverage.cared / coverage.students) * 100 : 0;
  return (
    <section aria-label={`OKR 08 ${CARE_COVERAGE_LABEL}`} className={`border-y border-slate-200 py-4 ${className}`}>
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
        <div className="min-w-0 flex-[1_1_16rem]">
          <p className="font-semibold text-slate-900">OKR 08 {CARE_COVERAGE_LABEL}</p>
          <p className="mt-0.5 text-sm text-slate-600">{period ? `${period} · ` : ""}{careCoverageText(coverage)}</p>
        </div>
        <p className="text-3xl font-bold tabular-nums text-slate-900">{careCoveragePercent(coverage)}</p>
      </div>
      <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-200" aria-hidden>
        <div className="h-full rounded-full bg-emerald-600" style={{ width: `${width}%` }} />
      </div>
      <p className="mt-2 text-xs leading-5 text-slate-600">{CARE_COVERAGE_NOTE}</p>
    </section>
  );
}
