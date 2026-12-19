import { CalendarDays, MessageCircle, Phone } from "lucide-react";
import Link from "next/link";
import { studentConsultationPath } from "@/lib/open-consultation";
import { MENTAL_HEALTH_HOTLINE } from "@/lib/phone-display";
const actionLayout = "inline-flex min-h-11 items-center gap-2 rounded-lg px-2.5 text-sm font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-800";

export function ChatSupportCard() {
  return (
    <div role="group" aria-label="ขอความช่วยเหลือตอนนี้" className="ml-10 w-fit max-w-[calc(100%-2.5rem)] rounded-xl bg-white p-1.5 ring-1 ring-inset ring-slate-200">
      <p className="px-2.5 pt-1 text-sm font-semibold text-slate-900">ขอความช่วยเหลือตอนนี้</p>
      <div className="flex flex-wrap items-center gap-1">
        <a href={`tel:${MENTAL_HEALTH_HOTLINE}`} className={`${actionLayout} bg-blue-800 text-white hover:bg-blue-900`}>
          <Phone className="size-4 shrink-0" aria-hidden="true" /> โทรสายด่วน {MENTAL_HEALTH_HOTLINE}
        </a>
        <Link href={studentConsultationPath} className={`${actionLayout} bg-blue-50 text-blue-900 hover:bg-blue-100`}>
          <MessageCircle className="size-4 shrink-0" aria-hidden="true" /> แชทกับผู้เชี่ยวชาญ
        </Link>
        <Link href="/student/advisor?choose=appointment" className={`${actionLayout} text-slate-800 hover:bg-slate-100`}>
          <CalendarDays className="size-4 shrink-0" aria-hidden="true" /> ขอนัดคุย
        </Link>
      </div>
    </div>
  );
}
