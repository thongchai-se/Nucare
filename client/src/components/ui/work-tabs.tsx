import type { LucideIcon } from "lucide-react";

export type WorkTab<Id extends string> = { id: Id; label: string; icon: LucideIcon; tone: string; count: number };

/** การ์ดจำนวนงานที่กดเลือกกลุ่มได้ กลุ่มที่ไม่มีงานเป็นสีเทาและกดไม่ได้ */
export function WorkTabs<Id extends string>({ tabs, active, unit, label, idPrefix, onSelect }: {
  tabs: readonly WorkTab<Id>[];
  active: Id | null;
  unit: string;
  label: string;
  /** รหัสแท็บคือ {idPrefix}-tab-{id} และแผงคือ {idPrefix}-panel */
  idPrefix: string;
  onSelect: (id: Id) => void;
}) {
  return (
    <div role="tablist" aria-label={label} data-tour="work-tabs" className="grid grid-cols-2 gap-3 min-[1440px]:grid-cols-4">
      {tabs.map(({ id, label: name, icon: Icon, tone, count }) => {
        const selected = id === active;
        return (
          <button
            key={id}
            type="button"
            role="tab"
            id={`${idPrefix}-tab-${id}`}
            aria-selected={selected}
            aria-controls={`${idPrefix}-panel`}
            disabled={!count}
            onClick={() => onSelect(id)}
            className={`flex items-center gap-3 rounded-2xl border p-3.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0057A8]/40 sm:p-4 ${
              selected ? "border-[#0057A8] bg-[#0057A8]/5" : count ? "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50" : "border-slate-200 bg-white"
            }`}
          >
            <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-white ${count ? tone : "bg-slate-400"}`}>
              <Icon className="h-[18px] w-[18px]" aria-hidden />
            </span>
            <span className="min-w-0">
              <span className={`block text-2xl font-semibold leading-none tabular-nums ${count ? "text-slate-950" : "text-slate-600"}`}>{count.toLocaleString("th-TH")} <span className="text-sm font-medium text-slate-600">{unit}</span></span>
              <span className={`mt-1 block text-xs font-medium sm:text-sm ${selected ? "text-[#0057A8]" : "text-slate-600"}`}>{name}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
