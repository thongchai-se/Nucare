import { PhoneCall } from "lucide-react";
import { MENTAL_HEALTH_HOTLINE } from "@/lib/phone-display";

/** อยู่ในแถบบนที่เดียวทุกหน้าและทุกขนาดจอ เพราะปุ่มลอยบังปุ่มหลักของหน้า */
export function StudentEmergencyHelp() {
  return (
    <a
      href={`tel:${MENTAL_HEALTH_HOTLINE}`}
      className="inline-flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-red-200 bg-red-50 px-2.5 text-sm font-semibold text-red-800 transition-colors hover:bg-red-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-red-700 active:bg-red-200 motion-reduce:transition-none"
    >
      <PhoneCall className="hidden size-4 shrink-0 min-[360px]:block" aria-hidden="true" />
      <span>สายด่วน<span className="sr-only">สุขภาพจิต</span> <span className="tabular-nums">{MENTAL_HEALTH_HOTLINE}</span></span>
    </a>
  );
}
