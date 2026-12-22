"use client";

import type { ReactNode } from "react";
import { AppDialogShell } from "@/components/ui/app-dialog-shell";

type StaffModalOverlayProps = {
  children: ReactNode;
  /** ความกว้างแผง modal เช่น max-w-xl / max-w-2xl */
  panelClassName?: string;
  onEscape?: () => void;
  /** id ของหัวข้อในแผง เมื่อกำหนดแล้วแผงจะเป็น dialog ให้โปรแกรมอ่านหน้าจอ */
  labelledBy?: string;
};

/**
 * Overlay modal ผ่าน portal — ใช้โครงป๊อปอัปร่วมของระบบ
 * ส่ง labelledBy เสมอ ยกเว้นลูกตั้ง role=dialog เอง
 */
export function StaffModalOverlay({
  children,
  panelClassName = "max-w-2xl",
  onEscape,
  labelledBy,
}: StaffModalOverlayProps) {
  return (
    <AppDialogShell
      panelClassName={panelClassName}
      onEscape={onEscape}
      labelledBy={labelledBy}
    >
      {children}
    </AppDialogShell>
  );
}
