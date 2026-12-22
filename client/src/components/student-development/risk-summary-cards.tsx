"use client";

import { RISK_GROUP_BY_STATUS, type RiskGroup, type RiskInsightCard } from "./types";

const riskLabelClass: Record<RiskInsightCard["status"], string> = {
  กลุ่มปกติ: "text-emerald-800",
  กลุ่มเสี่ยงปานกลาง: "text-amber-800",
  กลุ่มเสี่ยงสูง: "text-red-800",
};

type RiskSummaryCardsProps = {
  items: RiskInsightCard[];
  onSelect: (group: RiskGroup) => void;
};

/** การ์ดสรุปกลุ่มเสี่ยง — กดเพื่อดูรายชื่อในกลุ่ม */
export function RiskSummaryCards({ items, onSelect }: RiskSummaryCardsProps) {
  if (items.length === 0) {
    return null;
  }

  return (
    <ul className="grid gap-3 sm:grid-cols-3">
      {items.map((item) => (
        <li key={item.id}>
          <button
            type="button"
            onClick={() => onSelect(RISK_GROUP_BY_STATUS[item.status])}
            className="w-full rounded-xl border border-slate-200 bg-white p-4 text-left transition-colors hover:border-[#0057A8]/40 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0057A8]/40"
          >
            <span className={`block text-xs font-semibold ${riskLabelClass[item.status]}`}>
              {item.status.replace(/^กลุ่ม/, "")}
            </span>
            <span className="mt-2 flex flex-wrap items-baseline justify-between gap-x-3">
              <span className="text-3xl font-semibold tabular-nums tracking-tight text-slate-950">
                {item.registered}
                <span className="ml-1 text-sm font-medium text-slate-600">คน</span>
              </span>
              <span className="text-sm font-semibold text-[#0057A8]">ดูรายชื่อ</span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
