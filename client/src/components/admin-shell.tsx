"use client";

import { ReactNode, useLayoutEffect, useRef, useState } from "react";
import {
  BarChart3,
  BriefcaseBusiness,
  Database,
  FileText,
  LayoutDashboard,
  Settings,
  ShieldCheck,
  Users,
} from "lucide-react";
import { StaffSidebar } from "@/components/staff-sidebar";
import { StaffSidebarNavLink } from "@/components/staff-sidebar-nav-item";
import { StaffSidebarSection } from "@/components/staff-sidebar-section";
import { StaffTopBar } from "@/components/staff-top-bar";

type AdminNavKey =
  | "dashboard"
  | "students"
  | "staff"
  | "import"
  | "reports"
  | "audit"
  | "erasure"
  | "settings";

type HeaderSearchProps = {
  onChange: (value: string) => void;
  placeholder: string;
  value: string;
};

type AdminShellProps = {
  activeNav: AdminNavKey;
  children: ReactNode;
  headerSearch?: HeaderSearchProps;
  pendingErasureCount?: number;
  onLogout: () => Promise<void> | void;
  title: string;
};

type NavItem = {
  href: string;
  key: AdminNavKey;
  label: string;
  icon: ReactNode;
};

const overviewNavItems: NavItem[] = [
  {
    key: "dashboard",
    label: "แดชบอร์ดภาพรวม",
    href: "/admin",
    icon: <LayoutDashboard size={20} />,
  },
];

const dataNavItems: NavItem[] = [
  {
    key: "students",
    label: "จัดการนักศึกษา",
    href: "/admin/manage-students",
    icon: <Users size={20} />,
  },
  {
    key: "staff",
    label: "จัดการบุคลากร",
    href: "/admin/manage-staff",
    icon: <BriefcaseBusiness size={20} />,
  },
  {
    key: "import",
    label: "นำเข้าข้อมูล",
    href: "/admin/import-students",
    icon: <Database size={20} />,
  },
];

const secondaryNavItems: NavItem[] = [
  {
    key: "erasure",
    label: "คำขอลบข้อมูล",
    href: "/admin/erasure-requests",
    icon: <ShieldCheck size={20} />,
  },
  {
    key: "reports",
    label: "สถิติและรายงาน",
    href: "/admin?view=reports",
    icon: <BarChart3 size={20} />,
  },
  {
    key: "audit",
    label: "บันทึกระบบ (Audit Logs)",
    href: "/admin?view=audit",
    icon: <FileText size={20} />,
  },
];

const settingsNavItems: NavItem[] = [
  {
    key: "settings",
    label: "ตั้งค่าระบบ",
    href: "/admin?view=settings",
    icon: <Settings size={20} />,
  },
];

export function AdminShell({
  activeNav,
  children,
  headerSearch: _headerSearch,
  pendingErasureCount,
  onLogout,
  title,
}: AdminShellProps) {
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const shellRef = useRef<HTMLDivElement>(null);
  // เมื่อย้อนหรือเดินหน้าระหว่างเมนูใน URL เดียวกัน แผงมือถือจะปิดพร้อมกับการเปลี่ยนมุมมอง
  useLayoutEffect(() => {
    setIsMobileMenuOpen(false);

    const link = shellRef.current?.querySelector<HTMLAnchorElement>('#staff-desktop-menu a[aria-current="page"]');
    const nav = link?.closest("nav");
    if (!link || !nav?.clientHeight) return;

    // เลื่อนเฉพาะรายการเมนูเพื่อให้เห็นเมนูที่เลือกบนจอเตี้ย
    const item = link.getBoundingClientRect();
    const bounds = nav.getBoundingClientRect();
    const offset = item.top < bounds.top ? item.top - bounds.top : Math.max(0, item.bottom - bounds.bottom);
    if (offset) nav.scrollBy({ top: offset, behavior: "instant" });
  }, [activeNav]);
  void _headerSearch;
  void title;

  const closeMobileMenu = () => {
    setIsMobileMenuOpen(false);
  };

  const renderNavLinks = (items: NavItem[]) =>
    items.map(({ key, href, icon, label }) => (
      <StaffSidebarNavLink
        key={key}
        href={href}
        icon={icon}
        isActive={activeNav === key}
        label={label}
        badge={key === "erasure" ? pendingErasureCount : undefined}
        onClick={closeMobileMenu}
      />
    ));

  const navSections = (
    <>
      <StaffSidebarSection title="งานหลัก">{renderNavLinks(overviewNavItems)}</StaffSidebarSection>
      <StaffSidebarSection title="จัดการข้อมูล">{renderNavLinks(dataNavItems)}</StaffSidebarSection>
      <StaffSidebarSection title="รายงานและตรวจสอบ">{renderNavLinks(secondaryNavItems)}</StaffSidebarSection>
      <StaffSidebarSection title="ระบบ">{renderNavLinks(settingsNavItems)}</StaffSidebarSection>
    </>
  );

  return (
    <div ref={shellRef} className="flex h-screen overflow-hidden bg-[#F4F7FB] font-sans text-slate-800">
      <StaffSidebar
        mobileOpen={isMobileMenuOpen}
        onMobileOpenChange={setIsMobileMenuOpen}
        onLogout={onLogout}
      >
        {navSections}
      </StaffSidebar>

      <div className="flex min-w-0 flex-1 flex-col">
        <StaffTopBar mobileMenuOpen={isMobileMenuOpen} onOpenMenu={() => setIsMobileMenuOpen(true)} />

        <main className="flex-1 overflow-y-auto bg-slate-50 p-4 sm:p-6 lg:p-8">
          <div className="mx-auto max-w-7xl">{children}</div>
        </main>
      </div>
    </div>
  );
}
