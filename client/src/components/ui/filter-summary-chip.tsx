"use client";

type FilterSummaryChipProps = {
  label: string;
  /** จำนวนรายการในกลุ่ม ไม่ใส่เมื่อไม่มีตัวเลขให้แสดง */
  value?: number;
  selected?: boolean;
  onClick: () => void;
};

/** กลุ่มของชิปกรอง อยู่เหนือการ์ดตารางเสมอ */
export const FILTER_CHIP_GROUP = "flex flex-wrap gap-2";

/** ชิปกรองกลุ่มเหนือตาราง มีแบบเดียวทั้งระบบ ใช้ภายใน role="tablist" */
export function FilterSummaryChip({ label, value, selected = false, onClick }: FilterSummaryChipProps) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={selected}
      onClick={onClick}
      className={`inline-flex min-h-9 min-w-0 items-center justify-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0057A8]/40 ${
        selected
          ? "bg-[#0057A8] text-white shadow-sm"
          : "bg-white text-slate-700 ring-1 ring-inset ring-slate-200 hover:bg-slate-50 hover:text-slate-900"
      }`}
    >
      <span className="truncate">{label}</span>
      {value === undefined ? null : (
        <span className={`inline-flex min-w-5 shrink-0 items-center justify-center rounded-full px-1.5 text-xs font-bold tabular-nums ${selected ? "bg-white text-[#0057A8]" : "bg-slate-100 text-slate-800"}`}>
          {value.toLocaleString("th-TH")}
        </span>
      )}
    </button>
  );
}
