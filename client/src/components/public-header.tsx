"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { LayoutDashboard, LogIn, LogOut, Phone } from "lucide-react";
import { useAuth } from "@/context/auth.context";
import { AppBrand } from "@/components/app-brand";
import { PUBLIC_NAV_ITEMS, PUBLIC_NAV_LABELS } from "@/components/public-nav-config";
import { StudentAccountMenu } from "@/components/student/student-account-menu";
import { InlineLoader, SkeletonBlock, SkeletonRegion } from "@/components/ui/page-loader";
import { getNameInitials } from "@/lib/name-prefix";
import { MENTAL_HEALTH_HOTLINE } from "@/lib/phone-display";
import { getDefaultRole, getRoleHomePath } from "@/lib/roles";
import navStyles from "./public-nav.module.css";

const formatUserIdentifier = (studentId?: string | null, employeeId?: string | null, email?: string | null): string => {
  if (studentId) {
    if (/^\d{9}-\d$/.test(studentId)) {
      return `รหัสนักศึกษา: ${studentId}`;
    }

    if (/^\d{10}$/.test(studentId)) {
      return `รหัสนักศึกษา: ${studentId.slice(0, 9)}-${studentId.slice(9)}`;
    }

    return `รหัสนักศึกษา: ${studentId}`;
  }

  if (employeeId) {
    return `รหัสบุคลากร: ${employeeId}`;
  }

  return email ?? "-";
};

type PublicHeaderProps = {
  activePath?: "/" | "/activities" | "/videos";
  onLogin?: () => void;
  mobileMenuButtonRef?: RefObject<HTMLButtonElement>;
};

function HotlineLink({ mobile = false }: { mobile?: boolean }) {
  const label = `สายด่วน ${MENTAL_HEALTH_HOTLINE}`;

  return (
    <a
      href={`tel:${MENTAL_HEALTH_HOTLINE}`}
      aria-label={mobile ? label : undefined}
      className={`inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-lg text-sm font-semibold text-red-700 hover:bg-red-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700 ${mobile ? "min-w-11" : "px-3"}`}
    >
      <Phone className="size-4" aria-hidden="true" />
      {!mobile && label}
    </a>
  );
}

export function PublicHeader({ activePath, onLogin, mobileMenuButtonRef }: PublicHeaderProps) {
  const router = useRouter();
  const { user, logout, isAuthenticated, loading } = useAuth();
  const roleHomePath = getRoleHomePath(getDefaultRole(user) ?? "STUDENT");
  const navRef = useRef<HTMLElement>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const localMenuButtonRef = useRef<HTMLButtonElement>(null);
  const menuButtonRef = mobileMenuButtonRef ?? localMenuButtonRef;

  const userInitials = getNameInitials(user?.name ?? "", "NU");
  const userMenuSubtitle = formatUserIdentifier(user?.studentId, user?.employeeId, user?.email);
  const handleLogin = () => {
    setMobileMenuOpen(false);
    if (onLogin) onLogin();
    else router.push("/?auth=login");
  };

  useEffect(() => {
    const nav = navRef.current;
    const onScroll = () => {
      if (!nav) {
        return;
      }

      if (window.scrollY > 10) {
        nav.classList.add("shadow-[0_4px_20px_-10px_rgba(0,0,0,0.14)]");
      } else {
        nav.classList.remove("shadow-[0_4px_20px_-10px_rgba(0,0,0,0.14)]");
      }
    };

    window.addEventListener("scroll", onScroll);
    onScroll();

    return () => {
      window.removeEventListener("scroll", onScroll);
    };
  }, []);

  const handleLogout = async () => {
    await logout();
    setMobileMenuOpen(false);
  };

  return (
    <nav
      ref={navRef}
      aria-label="เมนูหลัก"
      className="fixed inset-x-0 top-0 z-50 w-full border-b border-white/70 bg-white/85 backdrop-blur-md transition-all duration-300"
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        if (mobileMenuOpen) {
          setMobileMenuOpen(false);
          menuButtonRef.current?.focus();
        }
      }}
    >
      <div className="mx-auto max-w-[116rem] px-3 sm:px-4 lg:px-5">
        <div className="flex h-16 items-center justify-between sm:h-20">
          <Link href="/" className="flex items-center gap-2.5 sm:gap-3">
            <AppBrand markPriority />
          </Link>

          <div className="hidden items-center gap-5 lg:flex xl:gap-8">
            {PUBLIC_NAV_ITEMS.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                aria-current={item.href === activePath ? "page" : undefined}
                className="whitespace-nowrap text-sm font-semibold text-slate-600 transition-colors hover:text-blue-700 focus-visible:text-blue-700 aria-[current=page]:text-blue-800"
              >
                <span className={navStyles.label}>{item.label}</span>
              </Link>
            ))}

            {activePath === "/" && <HotlineLink />}
            {loading && (
              <SkeletonRegion label="กำลังตรวจสอบบัญชี">
                <SkeletonBlock className="h-10 w-28" />
              </SkeletonRegion>
            )}
            {!loading && !isAuthenticated && (
              <button
                type="button"
                onClick={handleLogin}
                className="flex items-center gap-2 whitespace-nowrap rounded-lg border border-blue-700 px-4 py-2 text-sm font-semibold text-blue-700 ui-press ui-wave ui-wave-soft hover:bg-blue-50"
              >
                <LogIn aria-hidden className="ui-arrow h-4 w-4" /> {PUBLIC_NAV_LABELS.login}
              </button>
            )}

            {user && (
              <div className="flex items-center border-l border-slate-200 pl-4">
                <StudentAccountMenu
                  name={user.name}
                  initials={userInitials}
                  image={user.image}
                  identifier={userMenuSubtitle}
                  dashboard={{ href: roleHomePath, label: PUBLIC_NAV_LABELS.dashboard }}
                  onLogout={handleLogout}
                />
              </div>
            )}
          </div>

          <div className="flex items-center gap-1 lg:hidden">
            {activePath === "/" && <HotlineLink mobile />}
            <button
              ref={menuButtonRef}
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              className="rounded-lg p-2 text-slate-600 ui-press hover:bg-slate-50 hover:text-blue-700"
              aria-label={mobileMenuOpen ? "ปิดเมนูหลัก" : "เปิดเมนูหลัก"}
              aria-expanded={mobileMenuOpen}
              aria-controls="mobile-public-navigation"
            >
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className={`size-6 ${navStyles.menuIcon}`}>
                <path d="M4 6h16" />
                <path d="M4 12h16" />
                <path d="M4 18h16" />
              </svg>
            </button>
          </div>
        </div>
      </div>

      <div
        id="mobile-public-navigation"
        inert={!mobileMenuOpen}
        className={`overflow-hidden border-t border-slate-100 bg-white transition-all duration-300 lg:hidden ${
          mobileMenuOpen ? "max-h-[420px] pb-4" : "max-h-0"
        }`}
      >
        <div className="space-y-1 px-4 pt-4">
          {PUBLIC_NAV_ITEMS.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              aria-current={item.href === activePath ? "page" : undefined}
              onClick={() => setMobileMenuOpen(false)}
              className="block rounded-lg px-3 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 focus-visible:text-blue-700 aria-[current=page]:text-blue-800"
            >
              <span className={navStyles.label}>{item.label}</span>
            </Link>
          ))}

          {mobileMenuOpen && loading && <InlineLoader label="กำลังตรวจสอบบัญชี" rows={1} />}
          {!loading && !isAuthenticated && (
            <div className="pt-3">
              <button
                type="button"
                onClick={handleLogin}
                className="ui-press ui-wave ui-wave-soft flex w-full items-center justify-center gap-2 rounded-lg border border-blue-700 px-4 py-3 font-semibold text-[15px] text-blue-700"
              >
                <LogIn aria-hidden className="ui-arrow h-5 w-5" /> {PUBLIC_NAV_LABELS.login}
              </button>
            </div>
          )}

          {isAuthenticated && (
            <div className="space-y-3 pt-3">
              <div className="flex items-center gap-3 rounded-[1.25rem] border border-slate-200 bg-slate-50 px-4 py-3 shadow-sm">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-cyan-200 bg-cyan-100 font-bold text-cyan-700">
                  {userInitials}
                </div>
                <div className="min-w-0">
                  <p className="truncate text-base font-bold text-slate-900">{user?.name}</p>
                  <p className="truncate text-xs font-medium text-slate-600">{userMenuSubtitle}</p>
                </div>
              </div>
              <div className="grid grid-cols-1 gap-3">
                <Link
                  href={roleHomePath}
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex items-center justify-center gap-2 rounded-[1.05rem] border border-slate-200 bg-white px-3 py-3 text-sm font-semibold text-slate-800 shadow-sm transition-colors hover:bg-slate-50 hover:text-blue-700"
                >
                  <LayoutDashboard className="h-4.5 w-4.5 text-blue-700" />
                  แดชบอร์ด
                </Link>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="flex w-full items-center justify-center gap-2 rounded-[1.05rem] border border-red-200 bg-red-50/60 px-3 py-3 text-sm font-semibold text-red-600 shadow-sm transition-colors hover:bg-red-50"
                >
                  <LogOut className="h-4 w-4" />
                  ออกจากระบบ
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </nav>
  );
}
