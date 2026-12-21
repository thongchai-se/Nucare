"use client";

import Link from "next/link";
import { PanelLeftClose, PanelLeftOpen, UserRound, X } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { AppBrand } from "@/components/app-brand";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { RoleToast } from "@/components/role-toast";
import { StaffRoleSwitcher } from "@/components/staff-role-switcher";
import { StaffSidebarFooter } from "@/components/staff-sidebar-footer";
import { StaffSidebarNavButton } from "@/components/staff-sidebar-nav-item";
import { StaffSidebarSection } from "@/components/staff-sidebar-section";
import { useAuth } from "@/context/auth.context";
import { DialogBackdrop } from "@/components/ui/dialog-backdrop";
import { useBodyScrollLock } from "@/hooks/use-body-scroll-lock";
import { useDialogFocus } from "@/hooks/use-dialog-focus";
import { getStaffSidebarCollapsed, setStaffSidebarCollapsed, subscribeStaffSidebar } from "@/lib/staff-sidebar-preference";
import { hasRole } from "@/lib/roles";
import {
  STAFF_SIDEBAR_ASIDE,
  STAFF_SIDEBAR_FOCUS,
  STAFF_SIDEBAR_HEADER,
  STAFF_SIDEBAR_NAV_SCROLL,
} from "@/lib/ui-classes";

const headerButtonClass = `grid size-11 shrink-0 place-items-center rounded-lg text-slate-600 ui-press hover:bg-slate-100 hover:text-slate-950 ${STAFF_SIDEBAR_FOCUS}`;

type StaffSidebarProps = {
  brandHref?: string;
  children: ReactNode;
  mobileOpen: boolean;
  onMobileOpenChange: (open: boolean) => void;
  onLogout: () => Promise<void> | void;
  profile?: { active: boolean; onOpen: () => void };
};

function StaffMobileDrawer({ children, onClose }: { children: ReactNode; onClose: () => void }) {
  const panelRef = useRef<HTMLDivElement>(null);
  useBodyScrollLock(true);
  useDialogFocus(panelRef, true, onClose);

  return (
    <div className="fixed inset-0 z-40 lg:hidden">
      <DialogBackdrop className="absolute inset-0 bg-slate-950/40" />
      <div
        id="staff-mobile-menu"
        ref={panelRef}
        role="dialog"
        aria-label="เมนูบุคลากร"
        aria-modal="true"
        tabIndex={-1}
        className="relative flex h-full w-72 max-w-[calc(100%-1.5rem)] flex-col bg-white shadow-xl outline-none"
      >
        <div className={STAFF_SIDEBAR_HEADER}>
          <AppBrand size="compact" showDivider={false} />
          <button type="button" onClick={onClose} className={headerButtonClass} aria-label="ปิดเมนู" data-dialog-initial-focus>
            <X size={20} aria-hidden="true" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function StaffSidebar({ brandHref, children, mobileOpen, onMobileOpenChange, onLogout, profile }: StaffSidebarProps) {
  const { user } = useAuth();
  const navigation = (
    <>
      {children}
      {profile && user && !hasRole(user, "ADMIN") && user.role !== "STUDENT" ? (
        <StaffSidebarSection title="บัญชี">
          <StaffSidebarNavButton active={profile.active} icon={<UserRound />} label="โปรไฟล์" onClick={profile.onOpen} />
        </StaffSidebarSection>
      ) : null}
    </>
  );
  const collapsed = useSyncExternalStore(subscribeStaffSidebar, getStaffSidebarCollapsed, () => false);
  const [hasToggled, setHasToggled] = useState(false);
  const [logoutOpen, setLogoutOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutFailed, setLogoutFailed] = useState(false);

  useEffect(() => {
    if (!mobileOpen) return;
    const desktop = window.matchMedia("(min-width: 1024px)");
    const closeOnDesktop = () => {
      if (desktop.matches) onMobileOpenChange(false);
    };
    closeOnDesktop();
    desktop.addEventListener("change", closeOnDesktop);
    return () => desktop.removeEventListener("change", closeOnDesktop);
  }, [mobileOpen, onMobileOpenChange]);

  function toggleSidebar() {
    setHasToggled(true);
    setStaffSidebarCollapsed(!getStaffSidebarCollapsed());
  }

  /** ยืนยันก่อนเรียกขั้นตอนออกจากระบบ และป้องกันการส่งซ้ำระหว่างรอ */
  async function confirmLogout() {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await onLogout();
    } catch {
      setLogoutFailed(true);
    } finally {
      setLoggingOut(false);
      setLogoutOpen(false);
    }
  }

  const closeMobile = () => onMobileOpenChange(false);
  const toggleLabel = collapsed ? "ขยายเมนูด้านข้าง" : "พับเมนูด้านข้าง";
  const brand = <AppBrand size="compact" showDivider={false} showWordmark={!collapsed} />;
  const openLogout = () => setLogoutOpen(true);

  return (
    <>
      <aside
        className={STAFF_SIDEBAR_ASIDE}
        data-collapsed={collapsed ? "" : undefined}
        data-interactive={hasToggled ? "" : undefined}
      >
        <div className={`${STAFF_SIDEBAR_HEADER} relative overflow-hidden bg-white`}>
          <div className="w-44 shrink-0">
            {brandHref && !collapsed ? <Link href={brandHref}>{brand}</Link> : brand}
          </div>
          <button
            type="button"
            className={`${headerButtonClass} group/toggle absolute inset-y-0 my-auto ${collapsed ? "left-3.5 focus-visible:bg-slate-100" : "right-4"}`}
            aria-label={toggleLabel}
            title={toggleLabel}
            aria-expanded={!collapsed}
            aria-controls="staff-desktop-menu"
            onClick={toggleSidebar}
          >
            {collapsed ? (
              <PanelLeftOpen
                size={20}
                className="opacity-0 motion-safe:transition-opacity group-hover/toggle:opacity-100 group-focus-visible/toggle:opacity-100"
                aria-hidden="true"
              />
            ) : (
              <PanelLeftClose size={20} aria-hidden="true" />
            )}
          </button>
        </div>
        <div id="staff-desktop-menu" className="flex min-h-0 flex-1 flex-col">
          <StaffRoleSwitcher />
          <nav aria-label="เมนูบุคลากร" className={STAFF_SIDEBAR_NAV_SCROLL}>{navigation}</nav>
          <StaffSidebarFooter onLogout={openLogout} />
        </div>
      </aside>

      {mobileOpen && (
        <StaffMobileDrawer onClose={closeMobile}>
          <StaffRoleSwitcher onRoleSelect={closeMobile} />
          <nav aria-label="เมนูบุคลากร" className={STAFF_SIDEBAR_NAV_SCROLL}>{navigation}</nav>
          <StaffSidebarFooter onLogout={openLogout} />
        </StaffMobileDrawer>
      )}

      <ConfirmDialog
        open={logoutOpen}
        loading={loggingOut}
        focusCancel
        title="ออกจากระบบหรือไม่?"
        description="คุณต้องเข้าสู่ระบบอีกครั้งเพื่อใช้งาน NUCare"
        confirmLabel={loggingOut ? "กำลังออกจากระบบ" : "ออกจากระบบ"}
        cancelLabel="ยกเลิก"
        onCancel={() => setLogoutOpen(false)}
        onConfirm={() => void confirmLogout()}
      />
      <RoleToast open={logoutFailed} tone="error" title="ออกจากระบบไม่สำเร็จ" onClose={() => setLogoutFailed(false)} />
    </>
  );
}
