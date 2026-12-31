import { CalendarDays, MessageCircle, Phone } from "lucide-react";
import Link from "next/link";
import { EMERGENCY_MEDICAL_HOTLINE } from "@/components/crisis-contacts";
import { studentConsultationPath } from "@/lib/open-consultation";
import { MENTAL_HEALTH_HOTLINE } from "@/lib/phone-display";
import type { ChatCounselor } from "./types";

const action = "inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2.5 text-sm font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-800 motion-reduce:transition-none";
const quiet = `${action} bg-slate-100 text-slate-900 hover:bg-slate-200`;

/** ช่องทางหาคนจริง อยู่เหนือช่องพิมพ์ตลอดโดยไม่แทรกในบทสนทนา */
export function ChatSupportCard({ notified, counselor }: { notified: boolean; counselor: ChatCounselor | null }) {
  return (
    <div role="group" aria-label="คุยกับคนจริงตอนนี้" className="mb-3 space-y-1.5">
      <div className="flex flex-wrap gap-1.5">
        <a href={`tel:${MENTAL_HEALTH_HOTLINE}`} className={`${action} bg-blue-800 text-white hover:bg-blue-900`}>
          <Phone className="size-4 shrink-0" aria-hidden="true" /> {MENTAL_HEALTH_HOTLINE} สายด่วนสุขภาพจิต
        </a>
        <a href={`tel:${EMERGENCY_MEDICAL_HOTLINE}`} className={quiet}>
          <Phone className="size-4 shrink-0" aria-hidden="true" /> {EMERGENCY_MEDICAL_HOTLINE} ฉุกเฉิน
        </a>
        {counselor ? (
          <a href={`tel:${counselor.phone.replace(/[^\d+]/g, "")}`} className={quiet}>
            <Phone className="size-4 shrink-0" aria-hidden="true" />
            <span className="[overflow-wrap:anywhere]">{counselor.phone} {counselor.name || "อาจารย์ให้คำปรึกษา"}</span>
          </a>
        ) : null}
        <Link href={studentConsultationPath} className={quiet}>
          <MessageCircle className="size-4 shrink-0" aria-hidden="true" /> แชทกับผู้เชี่ยวชาญ
        </Link>
        <Link href="/student/advisor?choose=appointment" className={quiet}>
          <CalendarDays className="size-4 shrink-0" aria-hidden="true" /> ขอนัดคุย
        </Link>
      </div>
      {notified ? (
        <p className="text-sm leading-5 text-slate-700">ทีมดูแลของคณะจะติดต่อมาหาคุณ โดยไม่เห็นข้อความที่คุยกันในห้องนี้</p>
      ) : null}
    </div>
  );
}
