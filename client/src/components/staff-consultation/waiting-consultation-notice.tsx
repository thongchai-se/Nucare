import { MessagesSquare } from "lucide-react";
import { UI_ACTION_PRIMARY_COMPACT, UI_CARD } from "@/lib/ui-classes";
import { CONSULTATION_SIDES, type ConsultationSide } from "@/lib/staff-consultation";

/** แถวบนหน้าหลัก แสดงเฉพาะเมื่อมีเรื่องรอตอบ */
export function WaitingConsultationNotice({ side, waiting, onOpen }: { side: ConsultationSide; waiting: number; onOpen: () => void }) {
  if (!waiting) return null;
  return (
    <section className={`${UI_CARD} flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:px-6`}>
      <div className="flex min-w-0 flex-1 items-center gap-3.5">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-[#0057A8] text-white">
          <MessagesSquare className="size-[18px]" aria-hidden />
        </span>
        <p className="text-base font-semibold text-slate-900">
          {CONSULTATION_SIDES[side].peer}รอคุณตอบ {waiting.toLocaleString("th-TH")} เรื่อง
        </p>
      </div>
      <button type="button" onClick={onOpen} className={`${UI_ACTION_PRIMARY_COMPACT} min-h-11 sm:min-h-10 sm:w-36`}>เปิดอ่าน</button>
    </section>
  );
}
