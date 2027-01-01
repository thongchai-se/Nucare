import type { ReactNode } from "react";
import { getNameInitials } from "@/lib/name-prefix";

/** แถวงานของหน้าแรกทุกบทบาท: ใคร เรื่องอะไร รอมานานแค่ไหน และปุ่มที่ต้องกด ปุ่มหลักอยู่ขวาสุด */
export function WorkRow({ name, onOpen, badges, code, text, meta, children, actions }: {
  name: string;
  /** มีเมื่อกดชื่อเพื่อเปิดรายละเอียดได้ */
  onOpen?: () => void;
  badges?: ReactNode;
  /** รหัสและชั้นปี */
  code?: string;
  /** เรื่องที่ต้องทำ */
  text?: ReactNode;
  /** สถานะและระยะเวลาที่รอ */
  meta?: ReactNode;
  children?: ReactNode;
  actions: ReactNode;
}) {
  const nameClass = "text-left text-base font-semibold text-slate-900 [overflow-wrap:anywhere]";
  return (
    <li data-tour="work-row" className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:gap-4 sm:px-6">
      <div className="flex min-w-0 flex-1 items-start gap-3.5">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#278ACA]/15 text-sm font-bold text-[#0057A8]" aria-hidden>{getNameInitials(name, "นศ")}</span>
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
            {onOpen ? <button type="button" onClick={onOpen} className={`${nameClass} hover:underline`}>{name}</button> : <span className={nameClass}>{name}</span>}
            {badges}
          </p>
          {code ? <p className="mt-0.5 text-xs text-slate-600">{code}</p> : null}
          {text ? <div className="mt-1 line-clamp-2 text-sm text-slate-800 [overflow-wrap:anywhere]">{text}</div> : null}
          {meta ? <div className="mt-1 text-xs text-slate-600">{meta}</div> : null}
          {children}
        </div>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2 [&>*]:flex-1 sm:max-w-[60%] sm:justify-end sm:[&>*]:flex-none">{actions}</div>
    </li>
  );
}
