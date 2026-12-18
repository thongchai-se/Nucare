import { Phone } from "lucide-react";
import { MENTAL_HEALTH_HOTLINE } from "@/lib/phone-display";

export const EMERGENCY_MEDICAL_HOTLINE = "1669";

const focusBlue =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-800";
const focusRed =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-800";

export function CrisisContacts({
  compact = false,
  className = "",
}: {
  compact?: boolean;
  className?: string;
}) {
  if (compact) {
    return (
      <div
        role="group"
        aria-label="สายด่วนช่วยเหลือฉุกเฉิน"
        className={`flex min-w-0 flex-wrap items-center gap-1.5 sm:gap-2 ${className}`.trim()}
      >
        <a
          href={`tel:${MENTAL_HEALTH_HOTLINE}`}
          className={`inline-flex min-h-10 max-w-full items-center gap-1.5 rounded-lg bg-blue-50 px-2.5 py-1.5 text-xs font-semibold text-blue-950 ring-1 ring-inset ring-blue-200 transition-colors hover:bg-blue-100 sm:text-sm ${focusBlue}`}
        >
          <Phone className="size-3.5 shrink-0" aria-hidden="true" />
          <span className="tabular-nums">{MENTAL_HEALTH_HOTLINE}</span>
          <span className="min-w-0 break-words">สายด่วนสุขภาพจิต (24 ชั่วโมง)</span>
        </a>
        <a
          href={`tel:${EMERGENCY_MEDICAL_HOTLINE}`}
          className={`inline-flex min-h-10 max-w-full items-center gap-1.5 rounded-lg bg-red-50 px-2.5 py-1.5 text-xs font-semibold text-red-900 ring-1 ring-inset ring-red-200 transition-colors hover:bg-red-100 sm:text-sm ${focusRed}`}
        >
          <Phone className="size-3.5 shrink-0" aria-hidden="true" />
          <span className="tabular-nums">{EMERGENCY_MEDICAL_HOTLINE}</span>
          <span className="min-w-0 break-words">เจ็บป่วยฉุกเฉินหรืออันตรายทันที</span>
        </a>
      </div>
    );
  }

  return (
    <div
      role="group"
      aria-label="สายด่วนช่วยเหลือฉุกเฉิน"
      className={`min-w-0 rounded-xl border border-slate-200 bg-slate-50 p-3 sm:p-4 ${className}`.trim()}
    >
      <p className="text-xs font-semibold text-slate-700">ช่องทางช่วยเหลือด่วน</p>
      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        <a
          href={`tel:${MENTAL_HEALTH_HOTLINE}`}
          className={`flex min-h-12 min-w-0 items-center gap-3 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-left transition-colors hover:border-blue-300 hover:bg-blue-50/40 ${focusBlue}`}
        >
          <span
            className="grid size-9 shrink-0 place-items-center rounded-lg bg-blue-50 text-blue-900"
            aria-hidden="true"
          >
            <Phone className="size-4" />
          </span>
          <span className="min-w-0">
            <span className="block text-sm font-semibold text-slate-950">
              โทร <span className="tabular-nums">{MENTAL_HEALTH_HOTLINE}</span> · สายด่วนสุขภาพจิต
            </span>
            <span className="block text-xs text-slate-600">24 ชั่วโมง</span>
          </span>
        </a>
        <a
          href={`tel:${EMERGENCY_MEDICAL_HOTLINE}`}
          className={`flex min-h-12 min-w-0 items-center gap-3 rounded-xl border border-red-200 bg-white px-3.5 py-2.5 text-left transition-colors hover:bg-red-50/50 ${focusRed}`}
        >
          <span
            className="grid size-9 shrink-0 place-items-center rounded-lg bg-red-50 text-red-800"
            aria-hidden="true"
          >
            <Phone className="size-4" />
          </span>
          <span className="min-w-0">
            <span className="block text-sm font-semibold text-red-900">
              โทร <span className="tabular-nums">{EMERGENCY_MEDICAL_HOTLINE}</span>
            </span>
            <span className="block break-words text-xs text-slate-700">
              เจ็บป่วยฉุกเฉินหรืออันตรายทันที
            </span>
          </span>
        </a>
      </div>
    </div>
  );
}
