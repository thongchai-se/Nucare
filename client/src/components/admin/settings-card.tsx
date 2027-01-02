import type { ComponentPropsWithoutRef, FormEvent, ReactNode } from "react";
import { InlineAlert } from "@/components/ui/inline-alert";
import { UI_CARD } from "@/lib/ui-classes";

export const SETTINGS_LABEL = "block text-sm font-medium text-slate-800";
export const SETTINGS_INPUT =
  "mt-1.5 min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 placeholder:text-slate-500 focus:border-[#0057A8] focus:outline-none focus:ring-2 focus:ring-[#0057A8]/30 disabled:bg-slate-100 sm:text-sm";

/** กรอบของทุกหัวข้อในหน้าตั้งค่า หัวข้อ คำอธิบาย ข้อผิดพลาด และปุ่มอยู่ตำแหน่งเดียวกันทุกการ์ด */
export function SettingsCard({ id, title, description, action, error, footer, onSubmit, children }: {
  id: string;
  title: string;
  description?: ReactNode;
  /** ปุ่มหรือสถานะข้างหัวข้อ */
  action?: ReactNode;
  error?: string | null;
  /** ปุ่มของการ์ด ปุ่มหลักอยู่ท้ายสุด */
  footer?: ReactNode;
  onSubmit?: () => void;
  children?: ReactNode;
}) {
  const body = (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id={`${id}-title`} className="text-lg font-semibold text-slate-950">{title}</h2>
          {description ? <div className="mt-1 max-w-prose text-sm leading-6 text-slate-700">{description}</div> : null}
        </div>
        {action}
      </div>
      {children ? <div className="mt-4">{children}</div> : null}
      {error ? <InlineAlert className="mt-4">{error}</InlineAlert> : null}
      {footer ? <div className="mt-5 flex flex-wrap items-center justify-center gap-3 border-t border-slate-200 pt-4">{footer}</div> : null}
    </>
  );
  const shared = { id, "aria-labelledby": `${id}-title`, className: `${UI_CARD} p-4 sm:p-5` };
  return onSubmit
    ? <form {...shared} noValidate onSubmit={(event: FormEvent) => { event.preventDefault(); onSubmit(); }}>{body}</form>
    : <section {...shared}>{body}</section>;
}

/** ช่องกรอกข้อความหนึ่งช่องพร้อมคำอธิบายที่โปรแกรมอ่านหน้าจออ่านได้ */
export function SettingsField({ id, label, hint, onChange, className = "", ...input }: {
  id: string;
  label: string;
  hint?: string;
  onChange: (value: string) => void;
  className?: string;
} & Omit<ComponentPropsWithoutRef<"input">, "id" | "onChange" | "className">) {
  return (
    <div className={className}>
      <label htmlFor={id} className={SETTINGS_LABEL}>{label}</label>
      <input {...input} id={id} aria-describedby={hint ? `${id}-hint` : undefined} className={SETTINGS_INPUT} onChange={(event) => onChange(event.target.value)} />
      {hint ? <p id={`${id}-hint`} className="mt-1 text-sm leading-6 text-slate-600">{hint}</p> : null}
    </div>
  );
}
