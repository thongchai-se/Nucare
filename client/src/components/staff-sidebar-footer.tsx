"use client";

import { LogOut } from "lucide-react";
import {
  STAFF_SIDEBAR_FOOTER,
  STAFF_SIDEBAR_LOGOUT_BUTTON,
  STAFF_SIDEBAR_NAV_LABEL,
} from "@/lib/ui-classes";

type StaffSidebarFooterProps = {
  onLogout: () => void;
};

export function StaffSidebarFooter({ onLogout }: StaffSidebarFooterProps) {
  return (
    <div className={STAFF_SIDEBAR_FOOTER}>
      <button
        type="button"
        onClick={onLogout}
        className={STAFF_SIDEBAR_LOGOUT_BUTTON}
        title="ออกจากระบบ"
        aria-haspopup="dialog"
      >
        <LogOut size={18} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />
        <span className={STAFF_SIDEBAR_NAV_LABEL}>ออกจากระบบ</span>
      </button>
    </div>
  );
}
