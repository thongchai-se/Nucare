"use client";

import { Menu } from "lucide-react";
import { ProductTourButton } from "@/components/product-tour";
import { StudentAccountMenu } from "@/components/student/student-account-menu";
import { useAuth } from "@/context/auth.context";
import { getNameInitials } from "@/lib/name-prefix";
import { canManageStaffProfile } from "@/lib/roles";
import { STAFF_SIDEBAR_FOCUS, STAFF_TOP_HEADER } from "@/lib/ui-classes";

type StaffTopBarProps = {
  mobileMenuOpen: boolean;
  onOpenMenu: () => void;
  profile: { active: boolean; onOpen: () => void };
};

/**
 * แถบบนพอร์ทัล staff — คงความสูงเส้นขอบกับ sidebar; มือถือมีปุ่มเมนูทางซ้าย
 * เมนูโปรไฟล์อยู่ขวาบน (ไม่แสดงชื่อพอร์ทัล / สถานะตามที่ล็อกไว้)
 */
export function StaffTopBar({ mobileMenuOpen, onOpenMenu, profile }: StaffTopBarProps) {
  const { user } = useAuth();

  return (
    <header className={STAFF_TOP_HEADER}>
      <button
        type="button"
        onClick={onOpenMenu}
        data-tour="menu-button"
        aria-label="เปิดเมนูบุคลากร"
        aria-haspopup="dialog"
        aria-expanded={mobileMenuOpen}
        aria-controls={mobileMenuOpen ? "staff-mobile-menu" : undefined}
        className={`grid size-11 place-items-center rounded-lg text-slate-600 hover:bg-slate-100 lg:hidden ${STAFF_SIDEBAR_FOCUS}`}
      >
        <Menu className="h-5 w-5" aria-hidden />
      </button>
      <div className="ml-auto flex items-center gap-1 sm:gap-2">
        <ProductTourButton />
        {user && canManageStaffProfile(user) ? (
          <StudentAccountMenu
            name={user.name}
            initials={getNameInitials(user.name)}
            image={user.image}
            identifier={user.employeeId ?? user.email ?? ""}
            profile={profile}
          />
        ) : null}
      </div>
    </header>
  );
}
