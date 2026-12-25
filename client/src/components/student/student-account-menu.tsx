"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { LayoutDashboard, LogOut, UserRoundCog } from "lucide-react";
import { resolveAccountAvatarUrl } from "@/lib/account-avatar";
import { STUDENT_LOGOUT_LABEL } from "@/lib/student-chrome";
import styles from "./student-account-menu.module.css";

type StudentAccountMenuProps = {
  name: string;
  initials: string;
  image: string | null;
  identifier: string;
  dashboard?: { href: string; label: string };
  profile?: { active: boolean; onOpen: () => void };
  /** พอร์ทัลบุคลากรออกจากระบบจากแถบเมนูด้านข้าง จึงไม่ส่งค่านี้ */
  onLogout?: () => void;
};

export function AccountAvatar({ image, initials, className }: Pick<StudentAccountMenuProps, "image" | "initials"> & { className: string }) {
  const [failedImage, setFailedImage] = useState<string | null>(null);
  return (
    <span aria-hidden="true" className={`grid shrink-0 place-items-center overflow-hidden rounded-full bg-blue-100 font-semibold text-blue-800 ${className}`}>
      {image && image !== failedImage ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={resolveAccountAvatarUrl(image)} alt="" onError={() => setFailedImage(image)} className="size-full object-cover" />
      ) : initials}
    </span>
  );
}

export function StudentAccountMenu({ name, initials, image, identifier, dashboard, profile, onLogout }: StudentAccountMenuProps) {
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;

    const closeOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !menuRef.current?.contains(event.target)) {
        setOpen(false);
      }
    };

    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [open]);

  return (
    <div
      ref={menuRef}
      className="relative shrink-0 xl:justify-self-end"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (!open || event.key !== "Escape") return;
        event.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((current) => !current)}
        aria-label="เมนูโปรไฟล์"
        aria-expanded={open}
        aria-controls={panelId}
        className={`grid size-12 place-items-center rounded-full transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 motion-reduce:transition-none ${
          open ? "bg-blue-100" : "hover:bg-slate-100"
        }`}
      >
        <AccountAvatar image={image} initials={initials} className="size-10 text-base" />
      </button>
      <div
        id={panelId}
        aria-hidden={!open}
        data-open={open}
        className={`${styles.panel} absolute right-0 top-full z-50 mt-2 w-80 max-w-[calc(100vw-2.5rem)] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-lg`}
      >
        <div className="flex items-center gap-3 border-b border-blue-100 bg-[#f4f8fc] p-4 sm:p-5">
          <AccountAvatar image={image} initials={initials} className="size-12 text-lg" />
          <div className="min-w-0 flex-1">
            <p className="line-clamp-2 break-words text-base font-bold leading-snug text-slate-900" title={name}>{name}</p>
            <p className="mt-0.5 truncate text-sm leading-5 tabular-nums text-slate-600" title={identifier}>{identifier}</p>
          </div>
        </div>
        <div className="p-1.5">
          {dashboard && (
            <Link
              href={dashboard.href}
              onClick={() => setOpen(false)}
              tabIndex={open ? undefined : -1}
              className="flex min-h-12 items-center gap-3 rounded-lg px-3 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-600 motion-reduce:transition-none"
            >
              <LayoutDashboard className="size-[18px] shrink-0" aria-hidden="true" />
              {dashboard.label}
            </Link>
          )}
          {profile && (
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                triggerRef.current?.focus();
                profile.onOpen();
              }}
              disabled={!open}
              aria-current={profile.active ? "page" : undefined}
              className="flex min-h-12 w-full items-center gap-3 rounded-lg px-3 text-left text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-600 aria-[current=page]:bg-blue-50 aria-[current=page]:text-blue-800 motion-reduce:transition-none"
            >
              <UserRoundCog className="size-[18px] shrink-0" aria-hidden="true" />
              ตั้งค่าโปรไฟล์
            </button>
          )}
          {onLogout && <button
            type="button"
            onClick={onLogout}
            disabled={!open}
            className="flex min-h-12 w-full items-center gap-3 rounded-lg px-3 text-left text-sm font-medium text-red-700 transition-colors hover:bg-red-50 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-red-700 motion-reduce:transition-none"
          >
            <LogOut className="size-[18px] shrink-0" aria-hidden="true" />
            {STUDENT_LOGOUT_LABEL}
          </button>}
        </div>
      </div>
    </div>
  );
}
