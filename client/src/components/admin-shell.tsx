"use client";

import { ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  BarChart3,
  BriefcaseBusiness,
  Database,
  FileText,
  Globe,
  LayoutDashboard,
  Mail,
  Settings,
  ShieldCheck,
  UserPlus,
  UserRoundPen,
  Users,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { StaffSidebar } from "@/components/staff-sidebar";
import { StaffSidebarNavLink } from "@/components/staff-sidebar-nav-item";
import { StaffSidebarSection } from "@/components/staff-sidebar-section";
import { StaffTopBar } from "@/components/staff-top-bar";
import api from "@/lib/axios";
import { AdminPendingContext, NO_ADMIN_PENDING, type AdminPendingCounts } from "@/context/admin-pending.context";
import { ADMIN_ACCESS_REQUESTS_URL } from "@/lib/access-requests";
import { ADMIN_PRIVACY_REQUESTS_URL } from "@/lib/privacy-requests";

export type AdminNavKey =
  | "dashboard"
  | "students"
  | "staff"
  | "import"
  | "access-requests"
  | "privacy-requests"
  | "consent-logs"
  | "email-blasts"
  | "content-pages"
  | "reports"
  | "audit"
  | "settings"
  | "profile";

type HeaderSearchProps = {
  onChange: (value: string) => void;
  placeholder: string;
  value: string;
};

type AdminShellProps = {
  activeNav: AdminNavKey;
  children: ReactNode;
  headerSearch?: HeaderSearchProps;
  onLogout: () => Promise<void> | void;
  /** จำนวนคำขอของเมนูที่เปิดอยู่ ใช้แทนตัวเลขที่เมนูโหลดเอง */
  pendingRequests?: number;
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
    href: "/admin/import",
    icon: <Database size={20} />,
  },
  {
    key: "access-requests",
    label: "คำขอเข้าใช้ระบบ",
    href: "/admin/access-requests",
    icon: <UserPlus size={20} />,
  },
  {
    key: "privacy-requests",
    label: "คำขอข้อมูลส่วนบุคคล",
    href: "/admin/privacy-requests",
    icon: <UserRoundPen size={20} />,
  },
  {
    key: "email-blasts",
    label: "ส่งอีเมลประกาศ",
    href: "/admin/email-blasts",
    icon: <Mail size={20} />,
  },
];

const secondaryNavItems: NavItem[] = [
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
  {
    key: "consent-logs",
    label: "ประวัติความยินยอม",
    href: "/admin/consent-logs",
    icon: <ShieldCheck size={20} />,
  },
];

const settingsNavItems: NavItem[] = [
  {
    key: "content-pages",
    label: "หน้าเว็บไซต์",
    href: "/admin/content-pages",
    icon: <Globe size={20} />,
  },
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
  onLogout,
  pendingRequests,
  title,
}: AdminShellProps) {
  const router = useRouter();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [loadedPending, setLoadedPending] = useState<AdminPendingCounts>(NO_ADMIN_PENDING);
  const shellRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    const load = <T,>(url: string, key: keyof AdminPendingCounts, count: (data: T) => number) =>
      void api.get<T>(`${url}/pending-count`, { signal: controller.signal })
        .then(({ data }) => { if (!controller.signal.aborted) setLoadedPending((current) => ({ ...current, [key]: count(data) })); })
        .catch(() => { /* ตัวเลขบนเมนูเป็นข้อมูลเสริม หน้ารายการแจ้งข้อผิดพลาดเอง */ });
    load<{ pending: { correction: number; erasure: number } }>(ADMIN_PRIVACY_REQUESTS_URL, "privacy-requests", ({ pending }) => pending.correction + pending.erasure);
    load<{ pending: number }>(ADMIN_ACCESS_REQUESTS_URL, "access-requests", ({ pending }) => pending);
    return () => controller.abort();
  }, [activeNav]);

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
        badge={(key === activeNav ? pendingRequests : undefined) ?? (key in loadedPending ? loadedPending[key as keyof AdminPendingCounts] : undefined)}
        href={href}
        icon={icon}
        isActive={activeNav === key}
        label={label}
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
        <StaffTopBar mobileMenuOpen={isMobileMenuOpen} onOpenMenu={() => setIsMobileMenuOpen(true)} profile={{ active: activeNav === "profile", onOpen: () => router.push("/admin?view=profile") }} />

        <main className="flex-1 overflow-y-auto bg-slate-50 p-4 sm:p-6 lg:p-8">
          <div className="mx-auto max-w-7xl">
            <AdminPendingContext.Provider value={loadedPending}>{children}</AdminPendingContext.Provider>
          </div>
        </main>
      </div>
    </div>
  );
}
