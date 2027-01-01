"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { MoreVertical } from "lucide-react";

const MENU_WIDTH = 208;

/** รายการหนึ่งบรรทัดใน RowMenu */
export const ROW_MENU_ITEM = "flex min-h-11 w-full items-center gap-2 px-3 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60";

/** ตำแหน่งใต้ปุ่ม ชิดขวา และไม่เลยขอบจอ */
function placeBelow(button: HTMLButtonElement | null) {
  if (!button) return null;
  const { bottom, right } = button.getBoundingClientRect();
  return { top: Math.min(bottom + 6, window.innerHeight - 200), left: Math.max(8, right - MENU_WIDTH) };
}

/** เมนูคำสั่งเพิ่มเติมของแถว วาดนอกตารางเพื่อไม่ให้ถูกตัดที่ขอบการ์ด */
export function RowMenu({ label, children }: { label: string; children: ReactNode }) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null);
  const open = position !== null;

  useEffect(() => {
    if (!open) return;
    const close = () => setPosition(null);
    const onPointer = ({ target }: PointerEvent) => {
      if (!menuRef.current?.contains(target as Node) && !buttonRef.current?.contains(target as Node)) close();
    };
    const onKey = ({ key }: KeyboardEvent) => {
      if (key !== "Escape") return;
      close();
      buttonRef.current?.focus();
    };
    // หน้าเลื่อนให้เมนูตามปุ่มไป ไม่ปิดกลางคัน
    const follow = () => setPosition(placeBelow(buttonRef.current));
    menuRef.current?.querySelector("button")?.focus({ preventScroll: true });
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", follow, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", follow, true);
      window.removeEventListener("resize", close);
    };
  }, [open]);

  const toggle = () => {
    setPosition(open ? null : placeBelow(buttonRef.current));
  };

  return (
    <>
      <button ref={buttonRef} type="button" aria-label={label} aria-expanded={open} onClick={toggle}
        className="inline-flex size-11 !flex-none items-center justify-center rounded-full border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0057A8]/40 sm:size-10">
        <MoreVertical className="size-4" aria-hidden />
      </button>
      {position ? createPortal(
        <div ref={menuRef} style={{ ...position, width: MENU_WIDTH }} onClick={() => setPosition(null)}
          className="fixed z-[200] overflow-hidden rounded-xl border border-slate-200 bg-white py-1 text-left shadow-lg">
          {children}
        </div>,
        document.body,
      ) : null}
    </>
  );
}
