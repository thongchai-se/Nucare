"use client";

import { useId, type ComponentPropsWithoutRef } from "react";
import { Mail, Phone } from "lucide-react";
import { formatThaiPhoneDisplay, phoneTelHref } from "@/lib/phone-display";

type PhoneInput = Pick<ComponentPropsWithoutRef<"input">, "value" | "onChange" | "autoComplete" | "autoFocus" | "disabled">;

type StudentContactPanelProps = {
  email?: string | null;
  phone?: string | null;
  guardianPhone?: string | null;
  className?: string;
  compact?: boolean;
  listLayout?: boolean;
  phoneInputs?: { phone: PhoneInput; guardianPhone: PhoneInput };
};

function ContactLine({
  icon: Icon,
  label,
  value,
  href,
  input,
  reserveInputHeight = false,
}: {
  icon: typeof Phone;
  label: string;
  value: string;
  href?: string | null;
  input?: PhoneInput;
  /** จองความสูงเท่าช่องกรอกไว้ตั้งแต่โหมดดู เพื่อไม่ให้หน้าเลื่อนตอนสลับไปแก้ไข */
  reserveInputHeight?: boolean;
}) {
  const inputId = useId();
  const valueHeightClassName = reserveInputHeight ? "min-h-10" : "mt-0.5";
  const labelClassName = "text-[11px] font-semibold text-slate-600";

  if (input) {
    return (
      <div className="min-w-0">
        <label htmlFor={inputId} className={`block ${labelClassName}`}>{label}</label>
        <div className={`flex items-center gap-1.5 ${valueHeightClassName}`}>
          <Icon aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-slate-500" />
          <input
            {...input}
            id={inputId}
            type="tel"
            maxLength={32}
            className="h-10 min-w-0 w-full max-w-56 rounded-lg border border-slate-400 bg-white px-2.5 py-1.5 text-base text-slate-900 focus:border-[#0057a8] disabled:bg-slate-50 sm:text-sm"
          />
        </div>
      </div>
    );
  }

  return (
    <div className="min-w-0">
      <p className={labelClassName}>{label}</p>
      {href && value !== "—" ? (
        <a
          href={href}
          className={`${reserveInputHeight ? "flex w-fit" : "inline-flex"} items-center gap-1.5 text-sm font-bold text-blue-700 hover:underline ${valueHeightClassName}`}
        >
          <Icon aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
          <span className="[overflow-wrap:anywhere]">{value}</span>
        </a>
      ) : (
        <p className={`flex items-center gap-1.5 text-sm font-bold text-slate-800 ${valueHeightClassName}`}>
          <Icon aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-slate-500" />
          <span className="[overflow-wrap:anywhere]">{value}</span>
        </p>
      )}
    </div>
  );
}

/** แผงเบอร์/อีเมลนิสิต — ใช้ในหน้ารายละเอียดทุกบทบาท */
export function StudentContactPanel({
  email,
  phone,
  guardianPhone,
  className = "",
  compact = false,
  listLayout = false,
  phoneInputs,
}: StudentContactPanelProps) {
  const phoneLabel = formatThaiPhoneDisplay(phone);
  const guardianLabel = formatThaiPhoneDisplay(guardianPhone);
  const emailLabel = email?.trim() || "—";
  const panelClassName = listLayout ? "" : `rounded-xl border border-slate-200 bg-slate-50 ${compact ? "p-3" : "p-4"}`;
  const contactsClassName = listLayout
    ? "divide-y divide-slate-200 [&>div]:py-2"
    : `mt-3 grid gap-3 ${compact ? "sm:grid-cols-2" : "sm:grid-cols-2 xl:grid-cols-3"}`;

  return (
    <div className={`${panelClassName} ${className}`.trim()}>
      {!listLayout ? <p className="text-xs font-bold text-slate-700">ช่องทางติดต่อ</p> : null}
      <div className={contactsClassName}>
        <ContactLine icon={Phone} label="เบอร์นักศึกษา" value={phoneLabel} href={phoneTelHref(phone)} input={phoneInputs?.phone} reserveInputHeight={listLayout} />
        <ContactLine
          icon={Phone}
          label="เบอร์ผู้ปกครอง"
          value={guardianLabel}
          href={phoneTelHref(guardianPhone)}
          input={phoneInputs?.guardianPhone}
          reserveInputHeight={listLayout}
        />
        {!compact ? (
          <ContactLine
            icon={Mail}
            label="อีเมล"
            value={emailLabel}
            href={email?.trim() ? `mailto:${email.trim()}` : null}
          />
        ) : null}
      </div>
    </div>
  );
}
