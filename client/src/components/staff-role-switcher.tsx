"use client";

import Link from "next/link";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { ChevronsUpDown, ShieldCheck } from "lucide-react";
import { usePathname } from "next/navigation";
import { useAuth } from "@/context/auth.context";
import { getAssignedRoles, getRoleHomePath, roleHomePathMap, roleLabelMap } from "@/lib/roles";
import {
  STAFF_SIDEBAR_FOCUS,
  STAFF_SIDEBAR_NAV_ITEM_BASE,
  STAFF_SIDEBAR_NAV_ITEM_INACTIVE,
  STAFF_SIDEBAR_NAV_LABEL,
} from "@/lib/ui-classes";
import type { Role } from "@/types/auth";

const getCurrentViewRole = (pathname: string, fallbackRole: Role): Role => {
  const matchedRole = (Object.entries(roleHomePathMap) as Array<[Role, string]>).find(([, homePath]) =>
    pathname.startsWith(homePath)
  )?.[0];

  return matchedRole || fallbackRole;
};

type StaffRoleSwitcherProps = {
  onRoleSelect?: () => void;
};

export function StaffRoleSwitcher({ onRoleSelect }: StaffRoleSwitcherProps) {
  const pathname = usePathname();
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  const availableRoles = useMemo(
    () => getAssignedRoles(user).filter((role) => role !== "STUDENT"),
    [user]
  );

  const currentRole = useMemo(() => {
    if (!user) {
      return null;
    }

    return getCurrentViewRole(pathname, user.role);
  }, [pathname, user]);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  if (!user || availableRoles.length < 2 || !currentRole) {
    return null;
  }

  // วางไว้บนสุดของเมนู ใต้โลโก้ ให้ผู้มีหลายบทบาทเห็นทันทีว่ากำลังใช้งานในฐานะอะไร
  return (
    <div
      className="relative px-3 pt-3"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !open) return;
        event.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((current) => !current)}
        aria-label={`สลับบทบาท ปัจจุบัน ${roleLabelMap[currentRole]}`}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        title="สลับบทบาท"
        className={`${STAFF_SIDEBAR_NAV_ITEM_BASE} border border-slate-200 ${open ? "bg-slate-100 text-slate-950" : `bg-white ${STAFF_SIDEBAR_NAV_ITEM_INACTIVE}`}`}
      >
        <ShieldCheck size={18} strokeWidth={1.75} className="shrink-0 text-[#0057A8]" aria-hidden="true" />
        <span className={`${STAFF_SIDEBAR_NAV_LABEL} leading-tight`}>
          <span className="block text-[11px] font-normal text-slate-500">ใช้งานในฐานะ</span>
          <span className="block truncate font-semibold text-slate-900">{roleLabelMap[currentRole]}</span>
        </span>
        <ChevronsUpDown size={16} className="shrink-0 text-slate-500 group-data-[collapsed]/sidebar:hidden" aria-hidden="true" />
      </button>

      {open && (
        <div id={panelId} className="absolute inset-x-3 top-full z-40 mt-1 max-h-[50dvh] space-y-0.5 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg group-data-[collapsed]/sidebar:inset-x-auto group-data-[collapsed]/sidebar:left-full group-data-[collapsed]/sidebar:top-3 group-data-[collapsed]/sidebar:mt-0 group-data-[collapsed]/sidebar:ml-2 group-data-[collapsed]/sidebar:w-56">
          {availableRoles.map((role) => {
            const isCurrent = role === currentRole;

            return (
              <Link
                key={role}
                href={getRoleHomePath(role)}
                aria-current={isCurrent ? "page" : undefined}
                onClick={() => {
                  setOpen(false);
                  onRoleSelect?.();
                }}
                className={`flex min-h-11 items-center rounded-lg px-3 py-2 text-sm transition-colors ${STAFF_SIDEBAR_FOCUS} ${
                  isCurrent ? "bg-blue-50 font-semibold text-blue-700" : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                }`}
              >
                {roleLabelMap[role]}
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
