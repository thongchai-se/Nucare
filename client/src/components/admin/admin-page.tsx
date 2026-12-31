"use client";

import { useEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { AdminShell, type AdminNavKey } from "@/components/admin-shell";
import { InlineAlert } from "@/components/ui/inline-alert";
import { PageLoader } from "@/components/ui/page-loader";
import { useAuth } from "@/context/auth.context";
import { UNAUTHENTICATED_PATH } from "@/lib/auth-routes";
import { hasRole } from "@/lib/roles";
import { UI_PAGE_DESCRIPTION, UI_PAGE_TITLE } from "@/lib/ui-classes";

/** โครงหน้าแอดมินที่ตรวจสิทธิ์ก่อนแสดงเนื้อหา เซิร์ฟเวอร์ตรวจสิทธิ์ซ้ำทุกคำขอ */
export function AdminPage({ nav, title, description, pendingRequests, children }: {
  nav: AdminNavKey;
  title: string;
  description: string;
  pendingRequests?: number;
  children: ReactNode;
}) {
  const router = useRouter();
  const { user, loading, logout } = useAuth();

  useEffect(() => {
    if (!loading && !user) router.replace(UNAUTHENTICATED_PATH);
  }, [loading, router, user]);

  if (loading || !user) return <PageLoader />;
  if (!hasRole(user, "ADMIN")) {
    return <main className="mx-auto max-w-lg p-6"><InlineAlert>หน้านี้สำหรับผู้ดูแลระบบเท่านั้น</InlineAlert></main>;
  }

  return (
    <AdminShell activeNav={nav} title={title} pendingRequests={pendingRequests} onLogout={async () => {
      await logout();
      router.replace(UNAUTHENTICATED_PATH);
    }}>
      <div className="space-y-6">
        <div>
          <h1 className={UI_PAGE_TITLE}>{title}</h1>
          <p className={UI_PAGE_DESCRIPTION}>{description}</p>
        </div>
        {children}
      </div>
    </AdminShell>
  );
}

/** ตัวเลือกมุมมองหลักของหน้า */
export function AdminViewChips<T extends string>({ label, value, options, onChange }: {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      {options.map((option) => (
        <button key={option.value} type="button" aria-pressed={value === option.value} onClick={() => onChange(option.value)}
          className={`min-h-11 rounded-full px-4 text-sm font-semibold ui-press focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0057A8] focus-visible:ring-offset-2 ${
            value === option.value ? "bg-[#0057A8] text-white" : "bg-slate-200 text-slate-800 hover:bg-slate-300"
          }`}>{option.label}</button>
      ))}
    </div>
  );
}
