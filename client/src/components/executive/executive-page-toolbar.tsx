"use client";

import type { ReactNode } from "react";
import { ExecutiveYearFilter } from "@/components/executive/executive-year-filter";
import type { ExecutiveYearFilter as ExecutiveYearFilterValue } from "@/types/executive";
import { UI_PAGE_DESCRIPTION, UI_PAGE_TITLE } from "@/lib/ui-classes";

type ExecutivePageToolbarProps = {
  title: string;
  subtitle?: string;
  bucketLabel?: string;
  yearFilter: ExecutiveYearFilterValue;
  onYearFilterChange: (value: ExecutiveYearFilterValue) => void;
  actions?: ReactNode;
};

export function ExecutivePageToolbar({
  title,
  subtitle,
  bucketLabel,
  yearFilter,
  onYearFilterChange,
  actions,
}: ExecutivePageToolbarProps) {
  return (
    <div className="flex flex-col gap-4 2xl:flex-row 2xl:items-end 2xl:justify-between">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className={UI_PAGE_TITLE}>{title}</h1>
          {bucketLabel ? (
            <span className="rounded-md border border-[#278ACA]/25 bg-[#278ACA]/10 px-2.5 py-1 text-[11px] font-semibold text-[#0057A8]">
              {bucketLabel}
            </span>
          ) : null}
        </div>
        {subtitle ? <p className={UI_PAGE_DESCRIPTION}>{subtitle}</p> : null}
      </div>

      <div className="flex w-full flex-col gap-3 sm:w-auto sm:min-w-[280px] lg:min-w-[320px]">
        <ExecutiveYearFilter value={yearFilter} onChange={onYearFilterChange} showIcon={false} />
        {actions ? <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">{actions}</div> : null}
      </div>
    </div>
  );
}
