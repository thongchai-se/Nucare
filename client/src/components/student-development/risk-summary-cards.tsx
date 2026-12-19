"use client";

import type { RiskInsightCard } from "./types";

const riskLabelClass: Record<RiskInsightCard["status"], string> = {
  กลุ่มปกติ: "text-emerald-800",
  กลุ่มเสี่ยงปานกลาง: "text-amber-800",
  กลุ่มเสี่ยงสูง: "text-red-800",
};

type RiskSummaryCardsProps = {
  items: RiskInsightCard[];
};

/** การ์ดสรุปกลุ่มเสี่ยง — ชื่อกลุ่ม + จำนวนเท่านั้น */
export function RiskSummaryCards({ items }: RiskSummaryCardsProps) {
  if (items.length === 0) {
    return null;
  }

  return (
    <ul className="grid gap-3 sm:grid-cols-3">
      {items.map((item) => (
        <li key={item.id} className="rounded-xl border border-slate-200 bg-white p-4">
          <p className={`text-xs font-semibold ${riskLabelClass[item.status]}`}>
            {item.status.replace(/^กลุ่ม/, "")}
          </p>
          <p className="mt-2 text-3xl font-semibold tabular-nums tracking-tight text-slate-950">
            {item.registered}
            <span className="ml-1 text-sm font-medium text-slate-600">คน</span>
          </p>
        </li>
      ))}
    </ul>
  );
}
