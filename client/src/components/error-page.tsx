import type { ReactNode } from "react";
import { BrandLockup } from "@/components/brand-lockup";
import { CrisisContacts } from "@/components/crisis-contacts";

/** หน้าแจ้งข้อผิดพลาดร่วม ไม่พึ่ง context หรือ API เพื่อให้แสดงได้แม้ส่วนอื่นพัง และคงสายด่วนไว้เสมอ */
export function ErrorPage({ title, description, children }: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <main id="main-content" className="flex min-h-screen items-center justify-center bg-slate-100 px-4 py-10">
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm sm:p-8">
        <BrandLockup compact />
        <h1 className="mt-7 text-xl font-bold text-slate-900">{title}</h1>
        <p className="mt-3 text-sm leading-6 text-slate-600">{description}</p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">{children}</div>
        <div className="mt-8 border-t border-slate-100 pt-5">
          <CrisisContacts compact className="justify-center" />
        </div>
      </div>
    </main>
  );
}
