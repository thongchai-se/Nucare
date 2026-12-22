"use client";

import { Menu } from "lucide-react";
import { STAFF_SIDEBAR_FOCUS, STAFF_TOP_HEADER } from "@/lib/ui-classes";

type StaffTopBarProps = {
  mobileMenuOpen: boolean;
  onOpenMenu: () => void;
};

/**
 * แถบบนพอร์ทัล staff — คงความสูงเส้นขอบกับ sidebar; มือถือมีแค่ปุ่มเมนู
 * (ไม่แสดงชื่อพอร์ทัล / สถานะ / โปรไฟล์ตามที่ล็อกไว้)
 */
export function StaffTopBar({ mobileMenuOpen, onOpenMenu }: StaffTopBarProps) {
  return (
    <header className={STAFF_TOP_HEADER}>
      <button
        type="button"
        onClick={onOpenMenu}
        aria-label="เปิดเมนูบุคลากร"
        aria-haspopup="dialog"
        aria-expanded={mobileMenuOpen}
        aria-controls={mobileMenuOpen ? "staff-mobile-menu" : undefined}
        className={`grid size-11 place-items-center rounded-lg text-slate-600 hover:bg-slate-100 lg:hidden ${STAFF_SIDEBAR_FOCUS}`}
      >
        <Menu className="h-5 w-5" aria-hidden />
      </button>
    </header>
  );
}
