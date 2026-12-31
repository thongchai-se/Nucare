import { CARE_STATUS, careStatusHint, type StudentCareStatus } from "@/lib/care-level";

/** เรียงจากที่ต้องติดตามถี่ที่สุด */
const STATUSES: readonly StudentCareStatus[] = ["RED", "ORANGE", "YELLOW", "GREEN", "BLUE", "UNSET"];

/** ปุ่มกรองตามสีการติดตาม พร้อมจำนวนของแต่ละสี */
export function CareStatusFilter({ selected, counts, onSelect, statuses = STATUSES }: {
  statuses?: readonly StudentCareStatus[];
  selected: StudentCareStatus | null;
  counts?: Record<StudentCareStatus, number>;
  onSelect: (status: StudentCareStatus) => void;
}) {
  return (
    <div role="group" aria-label="กรองตามสีการติดตาม" className="flex flex-wrap gap-2">
      {statuses.map((status) => {
        const hint = careStatusHint(status);
        return (
          <button
            key={status}
            type="button"
            aria-pressed={selected === status}
            onClick={() => onSelect(status)}
            className={`inline-flex min-h-11 items-center gap-2 rounded-full border px-4 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0057A8]/40 ${
              selected === status ? "border-[#0057A8] bg-blue-50 text-[#0057A8]" : "border-slate-300 bg-white text-slate-800 hover:bg-slate-50"
            }`}
          >
            <span className={`size-3 rounded-full ${CARE_STATUS[status].dot}`} aria-hidden />
            {CARE_STATUS[status].label}
            {hint ? <span className="text-xs font-normal text-slate-600">{hint}</span> : null}
            <span className="tabular-nums">{counts?.[status] ?? 0}</span>
          </button>
        );
      })}
    </div>
  );
}
