"use client";

import { Filter } from "lucide-react";
import { YEAR_FILTER_OPTIONS } from "@/lib/executive-ui";
import { UI_CHIP_ACTIVE, UI_CHIP_INACTIVE } from "@/lib/ui-classes";
import type { ExecutiveYearFilter } from "@/types/executive";

type ExecutiveYearFilterProps = {
  value: ExecutiveYearFilter;
  onChange: (value: ExecutiveYearFilter) => void;
  className?: string;
  showIcon?: boolean;
};

export function ExecutiveYearFilter({
  value,
  onChange,
  className = "",
  showIcon = true,
}: ExecutiveYearFilterProps) {
  return (
    <div className={`w-full min-w-0 ${className}`}>
      {showIcon ? (
        <div className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-[0.14em] text-slate-600">
          <Filter className="h-3.5 w-3.5" />
          ชั้นปี
        </div>
      ) : null}
      <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:thin] sm:flex-wrap">
        {YEAR_FILTER_OPTIONS.map((option) => {
          const isActive = value === option.value;

          return (
            <button
              key={option.value}
              type="button"
              onClick={() => onChange(option.value)}
              aria-pressed={isActive}
              className={isActive ? UI_CHIP_ACTIVE : UI_CHIP_INACTIVE}
            >
              {option.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
