"use client";

import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { DialogBackdrop } from "@/components/ui/dialog-backdrop";
import { useBodyScrollLock } from "@/hooks/use-body-scroll-lock";
import { useDialogFocus } from "@/hooks/use-dialog-focus";
import {
  UI_DIALOG_CLOSE,
  UI_DIALOG_PANEL,
} from "@/lib/ui-classes";

export function AppDialogHeader({ titleId, title, subtitle, onClose, closeLabel = "ปิด", busy = false }: {
  titleId: string;
  title: string;
  subtitle?: string;
  onClose: () => void;
  closeLabel?: string;
  busy?: boolean;
}) {
  return (
    <header className="relative shrink-0 border-b border-slate-200 bg-white px-5 py-4 pr-16 sm:px-6 sm:pr-16">
      <h2 id={titleId} className="break-words text-lg font-bold text-slate-950">{title}</h2>
      {subtitle ? <p className="mt-1 break-words text-sm text-slate-600">{subtitle}</p> : null}
      <button type="button" className={UI_DIALOG_CLOSE} onClick={onClose} disabled={busy} aria-label={closeLabel}>
        <X className="size-4" aria-hidden />
      </button>
    </header>
  );
}

type AppDialogShellProps = {
  children: ReactNode;
  /** ปิดด้วย Escape เมื่อกำหนดไว้ */
  onEscape?: () => void;
  /** ความกว้างแผง เช่น max-w-md / max-w-2xl */
  panelClassName?: string;
  /** ใช้ขนาดตามเนื้อหาและแสดงโดยไม่มีพื้นหลังหรือกรอบของแผง */
  unframed?: boolean;
  /** คลาส z-index ของชั้นนอก — ค่าเริ่มต้น z-[220] */
  zIndexClassName?: string;
  labelledBy?: string;
  describedBy?: string;
  /** ตัวเปิดที่ใช้คืนโฟกัสเมื่อเบราว์เซอร์ทำโฟกัสเดิมหลุด */
  fallbackFocusRef?: RefObject<HTMLElement | null>;
  /** true = แผงเป็น dialog (confirm ฯลฯ) · false = ให้ลูกเป็นคนตั้ง role */
  asDialog?: boolean;
  /** ถ้าระบบ lock scroll ภายนอกแล้ว ตั้ง false */
  lockBodyScroll?: boolean;
};

/**
 * โครงป๊อปอัปร่วมของระบบ — พื้นหลัง + แผง + แอนิเมชันเข้า
 * ใช้กับ confirm / staff modal / แจ้งเตือนนิสิต ให้จังหวะจัดวางสอดคล้องกัน
 */
export function AppDialogShell({
  children,
  onEscape,
  panelClassName,
  unframed = false,
  zIndexClassName = "z-[220]",
  labelledBy,
  describedBy,
  fallbackFocusRef,
  asDialog = Boolean(labelledBy),
  lockBodyScroll = true,
}: AppDialogShellProps) {
  const [mounted, setMounted] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  useBodyScrollLock(lockBodyScroll && mounted);
  useDialogFocus(panelRef, mounted, onEscape, fallbackFocusRef);

  if (!mounted) {
    return null;
  }

  return createPortal(
    <div
      className={`fixed inset-0 flex items-center justify-center overflow-hidden p-4 sm:p-6 ${zIndexClassName}`}
    >
      <DialogBackdrop />
      <div
        ref={panelRef}
        tabIndex={-1}
        role={asDialog ? "dialog" : undefined}
        aria-modal={asDialog ? true : undefined}
        aria-labelledby={labelledBy}
        aria-describedby={describedBy}
        className={`ui-dialog-enter relative flex min-h-0 max-h-[calc(100dvh-2rem)] flex-col outline-none ${
          unframed ? "w-fit" : `w-full overflow-hidden ${UI_DIALOG_PANEL}`
        } ${panelClassName ?? (unframed ? "max-w-full" : "max-w-md")}`}
      >
        {children}
      </div>
    </div>,
    document.body
  );
}
