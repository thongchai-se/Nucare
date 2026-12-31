"use client";

import Link from "next/link";
import { ReactNode } from "react";
import { CirclePlay } from "lucide-react";
import {
  STAFF_SIDEBAR_NAV_ITEM_ACTIVE,
  STAFF_SIDEBAR_NAV_ITEM_BASE,
  STAFF_SIDEBAR_NAV_ITEM_INACTIVE,
  STAFF_SIDEBAR_NAV_LABEL,
} from "@/lib/ui-classes";

type StaffSidebarNavItemContentProps = {
  badge?: number;
  icon: ReactNode;
  label: string;
};

function StaffSidebarNavItemContent({ badge, icon, label }: StaffSidebarNavItemContentProps) {
  return (
    <>
      <span aria-hidden="true" className="shrink-0 [&>svg]:size-[18px] [&>svg]:stroke-[1.75]">{icon}</span>
      <span className={STAFF_SIDEBAR_NAV_LABEL}>{label}</span>
      {badge ? (
        <span className="inline-grid aspect-square min-w-5 shrink-0 place-items-center rounded-full bg-red-700 p-1 text-xs font-bold leading-none text-white tabular-nums group-data-[collapsed]/sidebar:absolute group-data-[collapsed]/sidebar:right-0 group-data-[collapsed]/sidebar:top-0 group-data-[collapsed]/sidebar:text-[10px]">
          {badge}
        </span>
      ) : null}
    </>
  );
}

function getNavItemClassName(isActive: boolean) {
  return `${STAFF_SIDEBAR_NAV_ITEM_BASE} ${
    isActive ? STAFF_SIDEBAR_NAV_ITEM_ACTIVE : STAFF_SIDEBAR_NAV_ITEM_INACTIVE
  }`;
}

type StaffSidebarNavButtonProps = {
  active: boolean;
  badge?: number;
  icon: ReactNode;
  label: string;
  onClick: () => void;
};

export function StaffSidebarNavButton({ active, badge, icon, label, onClick }: StaffSidebarNavButtonProps) {
  return (
    <button type="button" onClick={onClick} className={getNavItemClassName(active)} aria-current={active ? "page" : undefined} title={label}>
      <StaffSidebarNavItemContent badge={badge} icon={icon} label={label} />
    </button>
  );
}

/** วิดีโอสอนใช้งานที่แอดมินตั้งไว้ ซ่อนเมื่อยังไม่มีลิงก์ */
export function StaffSidebarGuideLink({ url }: { url?: string }) {
  if (!url) return null;
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" className={getNavItemClassName(false)} title="วิดีโอสอนใช้งาน">
      <StaffSidebarNavItemContent icon={<CirclePlay size={20} />} label="วิดีโอสอนใช้งาน" />
      <span className="sr-only">(เปิดในแท็บใหม่)</span>
    </a>
  );
}

type StaffSidebarNavLinkProps = {
  badge?: number;
  href: string;
  icon: ReactNode;
  isActive: boolean;
  label: string;
  onClick?: () => void;
};

export function StaffSidebarNavLink({ badge, href, icon, isActive, label, onClick }: StaffSidebarNavLinkProps) {
  return (
    <Link
      href={href}
      onClick={onClick}
      className={getNavItemClassName(isActive)}
      aria-current={isActive ? "page" : undefined}
      title={label}
    >
      <StaffSidebarNavItemContent badge={badge} icon={icon} label={label} />
    </Link>
  );
}
