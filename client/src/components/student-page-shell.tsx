"use client";

import { PageLoader } from "@/components/ui/page-loader";
import type { ReactNode } from "react";
import { useEffect } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  ClipboardEdit,
  Contact,
  Home,
  MessageSquare,
} from "lucide-react";
import { FacultyLogo } from "@/components/faculty-logo";
import { facultyFullName } from "@/lib/brand";
import { ProductTourButton } from "@/components/product-tour";
import { StudentEmergencyHelp } from "@/components/student-emergency-help";
import { StudentMobileBottomNav } from "@/components/student-mobile-bottom-nav";
import { StudentNavBadge, StudentUpdatesProvider } from "@/components/student/student-updates";
import { StudentAccountMenu } from "@/components/student/student-account-menu";
import { HealthConsentRequiredDialog } from "@/components/student/health-consent";
import type { PageExitGuardRef } from "@/hooks/use-page-exit-guard";
import { useAuth } from "@/context/auth.context";
import type { Role, User } from "@/types/auth";
import {
  STUDENT_NAV_ADVISOR,
  STUDENT_NAV_ASSESSMENT,
  STUDENT_NAV_HOME,
  STUDENT_NAV_PROFILE,
} from "@/lib/student-chrome";
import { formatStudentIdDisplay, getUserInitials } from "@/lib/student-dashboard";

type StudentAppPage = "home" | "assessment" | "chat" | "advisor" | "profile";

type StudentPageShellContext = {
  identifier: string;
  user: User;
  userInitials: string;
};

type StudentPageShellProps = {
  activePage: StudentAppPage;
  children: (context: StudentPageShellContext) => ReactNode;
  canvasClassName?: string;
  contentClassName?: string;
  focused?: boolean;
  compact?: boolean;
  exitGuardRef?: PageExitGuardRef;
};

const roleRedirects: Partial<Record<Role, string>> = {
  ADMIN: "/admin",
  ADVISOR: "/advisor",
  EXECUTIVE: "/executive",
  INSTRUCTOR: "/advisor",
  MENTAL_HEALTH: "/mental-health",
  STUDENT_DEVELOPMENT: "/student-development",
};

const studentShellNavItems: Array<{
  href: string;
  icon: typeof Home;
  id: Exclude<StudentAppPage, "chat">;
  label: string;
}> = [
  {
    href: "/student",
    icon: Home,
    id: "home",
    label: STUDENT_NAV_HOME,
  },
  {
    href: "/student/assessment",
    icon: ClipboardEdit,
    id: "assessment",
    label: STUDENT_NAV_ASSESSMENT,
  },
  {
    href: "/student/advisor",
    icon: MessageSquare,
    id: "advisor",
    label: STUDENT_NAV_ADVISOR,
  },
  {
    href: "/student/profile",
    icon: Contact,
    id: "profile",
    label: STUDENT_NAV_PROFILE,
  },
];

export function StudentPageShell({
  activePage,
  children,
  canvasClassName = "bg-slate-50",
  contentClassName = "mx-auto max-w-7xl space-y-6",
  focused = false,
  compact = false,
  exitGuardRef,
}: StudentPageShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, isAuthenticated, loading, logout } = useAuth();

  useEffect(() => {
    if (!loading && !isAuthenticated) {
      router.replace("/?auth=login");
    }
  }, [isAuthenticated, loading, router]);

  useEffect(() => {
    if (!loading && user?.role && user.role !== "STUDENT") {
      router.replace(roleRedirects[user.role] || "/");
    }
  }, [loading, router, user?.role]);

  const handleLogout = () => {
    const leave = async () => {
      await logout();
      router.replace("/?auth=login");
    };
    if (exitGuardRef?.current) exitGuardRef.current(leave);
    else void leave();
  };

  if (loading) {
    return <PageLoader />;
  }

  if (user?.role !== "STUDENT") {
    return null;
  }

  const identifier = formatStudentIdDisplay(user.studentId) || user.employeeId || user.email || "-";
  const userInitials = getUserInitials(user.name);

  if (focused) {
    return (
      <main className={`min-h-screen px-4 pb-6 text-slate-800 sm:px-6 lg:px-8 ${canvasClassName}`}>
        <div className={contentClassName}>{children({ identifier, user, userInitials })}</div>
        <HealthConsentRequiredDialog />
      </main>
    );
  }

  return (
    <StudentUpdatesProvider>
    <main className={`flex min-h-screen flex-col text-slate-800 ${canvasClassName}`}>
      <nav className="fixed z-50 w-full border-b border-white/70 bg-white/90 backdrop-blur-md transition-all duration-300">
        <div className="mx-auto max-w-[116rem] px-3 sm:px-4 lg:px-5">
          <div className="flex h-16 items-center justify-between gap-2 sm:h-20 sm:gap-4 xl:grid xl:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
            <Link href="/student" className="flex min-w-0 items-center gap-2.5 sm:gap-3 xl:justify-self-start">
              <FacultyLogo size={40} className="h-9 w-9 sm:h-10 sm:w-10" priority />
              <div className="min-w-0 max-[359px]:sr-only">
                <span className="block text-lg font-bold leading-none text-blue-900 sm:text-xl">
                  Nucare<span className="text-cyan-500">.</span>
                </span>
                <span className="block max-w-[11rem] truncate text-[11px] font-medium leading-4 text-slate-600 sm:max-w-[18rem]">
                  {facultyFullName}
                </span>
              </div>
            </Link>

            <div className="hidden min-w-0 flex-1 items-center justify-center xl:flex">
              <div className="grid grid-cols-4 gap-1 rounded-2xl border border-slate-200 bg-slate-100/70 p-1">
                {studentShellNavItems.map((item) => {
                  const Icon = item.icon;
                  const active = item.id === activePage || pathname === item.href;

                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      aria-current={active ? "page" : undefined}
                      className={`relative inline-flex min-h-10 items-center justify-center gap-2 rounded-xl px-3 text-sm font-bold transition-colors ${
                        active
                          ? "bg-white text-blue-700 shadow-sm"
                          : "text-slate-600 hover:bg-white/70 hover:text-blue-700"
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                      {item.label}
                      {item.id === "home" ? <StudentNavBadge /> : null}
                    </Link>
                  );
                })}
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-0.5 sm:gap-2 xl:justify-self-end">
              <ProductTourButton />
              <StudentEmergencyHelp />
              <StudentAccountMenu
                name={user.name}
                initials={userInitials}
                image={user.image}
                identifier={user.studentId ? `รหัสนักศึกษา: ${identifier}` : identifier}
                onLogout={handleLogout}
              />
            </div>
          </div>
        </div>
      </nav>

      <section className={`flex-1 px-4 sm:px-6 lg:px-8 xl:pb-12 ${compact
        ? "pb-[calc(4.5rem+max(0.65rem,env(safe-area-inset-bottom)))] pt-[4.75rem] sm:pt-[5.75rem] lg:pb-28 lg:pt-28"
        : "pb-28 pt-28"}`}>
        <div className={contentClassName}>{children({ identifier, user, userInitials })}</div>
      </section>

      <StudentMobileBottomNav />
      <HealthConsentRequiredDialog />
    </main>
    </StudentUpdatesProvider>
  );
}
