import { Phone, ShieldAlert } from "lucide-react";
import type { ScreeningReviewItem } from "@/components/screening-review/screening-review-queue";
import { DashboardPanel } from "@/components/ui/dashboard-panel";
import { InlineAlert } from "@/components/ui/inline-alert";
import { formatThaiPhoneDisplay, phoneTelHref } from "@/lib/phone-display";
import { contactReason, followUpLabel } from "@/lib/screening-follow-up";
import { UI_ACTION_PRIMARY_COMPACT, UI_ACTION_SECONDARY_COMPACT } from "@/lib/ui-classes";

const PREVIEW_COUNT = 5;

/** รายชื่อที่ต้องติดต่อก่อนบนหน้าหลัก ซ่อนเมื่อไม่มีใครค้าง แต่ไม่เงียบเมื่อโหลดไม่สำเร็จ */
export function ContactFirstPanel({ items, failed, onOpen }: {
  items: ScreeningReviewItem[];
  failed: boolean;
  onOpen: () => void;
}) {
  if (failed) {
    return <InlineAlert>โหลดรายชื่อที่ต้องติดต่อก่อนไม่สำเร็จ เปิดเมนูผลที่ควรทบทวนเพื่อตรวจอีกครั้ง</InlineAlert>;
  }
  if (!items.length) return null;

  return (
    <DashboardPanel
      icon={ShieldAlert}
      title={`ต้องติดต่อก่อน (${items.length})`}
      flush
      action={
        <button type="button" onClick={onOpen} className={UI_ACTION_PRIMARY_COMPACT}>
          {items.length > PREVIEW_COUNT ? "ดูทั้งหมดและบันทึก" : "เปิดรายการและบันทึก"}
        </button>
      }
    >
      <ul className="divide-y divide-slate-100">
        {items.slice(0, PREVIEW_COUNT).map((item) => {
          const tel = phoneTelHref(item.phone);
          return (
            <li key={item.responseId} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 sm:px-6">
              <div className="min-w-0 flex-[1_1_16rem]">
                <p className="text-sm font-semibold text-slate-900">{item.studentName}</p>
                <p className="mt-0.5 text-sm text-red-800">{contactReason(item)}</p>
                <p className="mt-0.5 text-xs text-slate-600">
                  ชั้นปี {item.year} · {followUpLabel(item, "staff")}
                </p>
              </div>
              {tel ? (
                <a href={tel} className={UI_ACTION_SECONDARY_COMPACT}>
                  <Phone className="size-3.5" aria-hidden />
                  {formatThaiPhoneDisplay(item.phone)}
                </a>
              ) : <span className="text-xs text-slate-600">ไม่มีเบอร์โทร</span>}
            </li>
          );
        })}
      </ul>
    </DashboardPanel>
  );
}
