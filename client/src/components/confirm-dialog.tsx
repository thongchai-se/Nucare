"use client";

import { useId, type ReactNode } from "react";
import { AlertTriangle, CircleCheck, Loader2, X } from "lucide-react";
import { AnimatedDownloadButton } from "@/components/ui/animated-download-button";
import { AppDialogShell } from "@/components/ui/app-dialog-shell";
import { ConfirmSubmitLabel } from "@/components/ui/confirm-submit-label";
import {
  UI_DIALOG_CANCEL,
  UI_DIALOG_CLOSE,
  UI_DIALOG_DANGER,
  UI_DIALOG_PRIMARY,
} from "@/lib/ui-classes";

type ConfirmDialogProps = {
  children?: ReactNode;
  cancelLabel?: string;
  confirmAction?: "download";
  confirmLabel?: string;
  description?: string;
  focusCancel?: boolean;
  loading?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
  open: boolean;
  placement?: "viewport" | "admin-content";
  /** danger = ลบ/ปิดถาวร (แดง), primary = ยืนยันทั่วไป (ฟ้า) */
  tone?: "danger" | "primary";
  title: string;
};

/** กล่องยืนยันร่วม — จัดชั้น icon → หัวข้อ → รายละเอียด → ปุ่ม */
export function ConfirmDialog({
  children,
  cancelLabel = "ยกเลิก",
  confirmAction,
  confirmLabel = "ยืนยัน",
  description,
  focusCancel = false,
  loading = false,
  onCancel,
  onConfirm,
  open,
  tone = "danger",
  title,
}: ConfirmDialogProps) {
  const titleId = useId();
  const descriptionId = useId();

  if (!open) {
    return null;
  }

  const isDanger = tone === "danger";

  return (
    <AppDialogShell
      labelledBy={titleId}
      describedBy={description ? descriptionId : undefined}
      panelClassName="max-w-md"
      zIndexClassName="z-[10001]"
      onEscape={loading ? undefined : onCancel}
    >
      <button
        type="button"
        onClick={onCancel}
        disabled={loading}
        className={UI_DIALOG_CLOSE}
        aria-label="ปิด"
      >
        <X className="h-4 w-4" strokeWidth={2} />
      </button>

      <div className="relative overflow-y-auto px-6 pb-6 pt-8 sm:px-8 sm:pb-7 sm:pt-9">
        <div className="flex flex-col items-center text-center">
          <div
            className={`flex size-12 items-center justify-center rounded-xl bg-slate-50 ${
              isDanger ? "text-red-700" : "text-[#0057A8]"
            }`}
            aria-hidden
          >
            {isDanger ? (
              <AlertTriangle className="size-6" />
            ) : (
              <CircleCheck className="size-6" />
            )}
          </div>

          <h2
            id={titleId}
            className="mt-5 max-w-[20rem] text-lg font-bold leading-snug tracking-tight text-slate-900 sm:text-xl"
          >
            {title}
          </h2>
          {description ? (
            <p id={descriptionId} className="mt-3 max-w-[22rem] text-sm leading-6 text-slate-600 [overflow-wrap:anywhere]">{description}</p>
          ) : null}
        </div>

        {children ? <div className="mt-4">{children}</div> : null}
        <div className="mt-7 flex flex-col gap-2.5 sm:flex-row-reverse sm:justify-center">
          {confirmAction === "download" ? (
            <AnimatedDownloadButton primary className="w-full sm:w-auto" label={confirmLabel} busy={loading} onClick={onConfirm} />
          ) : (
            <button
              type="button"
              onClick={onConfirm}
              disabled={loading}
              className={isDanger ? UI_DIALOG_DANGER : UI_DIALOG_PRIMARY}
            >
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {confirmLabel}
                </>
              ) : tone === "primary" ? (
                <ConfirmSubmitLabel>{confirmLabel}</ConfirmSubmitLabel>
              ) : (
                confirmLabel
              )}
            </button>
          )}
          <button
            type="button"
            onClick={onCancel}
            disabled={loading}
            data-dialog-initial-focus={focusCancel ? "" : undefined}
            className={`${UI_DIALOG_CANCEL} sm:min-w-[7rem]`}
          >
            {cancelLabel}
          </button>
        </div>
      </div>
    </AppDialogShell>
  );
}
