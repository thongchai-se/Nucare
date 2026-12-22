"use client";

import { useId, useState, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { z } from "zod";
import { AppBrand } from "@/components/app-brand";
import { InlineAlert } from "@/components/ui/inline-alert";
import { useAuth } from "@/context/auth.context";
import { getLoginPath } from "@/lib/auth-routes";
import api from "@/lib/axios";
import { getApiErrorMessage } from "@/lib/api-error";

const fieldsSchema = z.object({
  currentPassword: z.string().min(8, "กรุณากรอกรหัสผ่านปัจจุบัน").max(128),
  newPassword: z.string().min(12, "รหัสผ่านใหม่ต้องมีอย่างน้อย 12 ตัวอักษร").refine(
    (value) => value === value.trim() && new TextEncoder().encode(value).length <= 72,
    "รหัสใหม่ต้องไม่เกิน 72 ไบต์ และไม่มีช่องว่างที่ต้นหรือท้าย"
  ),
  confirmation: z.string(),
}).refine((fields) => fields.newPassword === fields.confirmation, "รหัสผ่านใหม่ทั้งสองช่องต้องตรงกัน");

const inputClass = "block min-h-11 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600";

/** ให้เจ้าของบัญชีตั้งรหัสผ่านก่อนเข้า dashboard เมื่อใช้ credential ชั่วคราว */
export function CredentialGate({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  return user?.mustChangePassword ? <ChangePasswordForm key={user.id} /> : <>{children}</>;
}

function ChangePasswordForm() {
  const router = useRouter();
  const { logout } = useAuth();
  const prefix = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  /** ส่งผู้ใช้กลับไปล็อกอินหลังเปลี่ยนรหัส โดยจำหน้าที่เปิดฟอร์มนี้ไว้ */
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const fields = fieldsSchema.safeParse(Object.fromEntries(new FormData(event.currentTarget)));
    if (!fields.success) {
      setError(fields.error.issues[0]?.message || "กรุณาตรวจสอบรหัสผ่าน");
      return;
    }
    setError("");
    setBusy(true);
    try {
      await api.post("/api/auth/change-password", {
        currentPassword: fields.data.currentPassword,
        newPassword: fields.data.newPassword,
      });
      const { pathname, search, hash } = window.location;
      window.location.replace(getLoginPath(`${pathname}${search}${hash}`));
    } catch (err) {
      setError(getApiErrorMessage(err, "เปลี่ยนรหัสผ่านไม่สำเร็จ กรุณาลองใหม่"));
    } finally {
      setBusy(false);
    }
  };

  const cancel = async () => {
    setBusy(true);
    try {
      await logout();
    } catch {
      setError("ระบบออกจากระบบไม่สำเร็จ กรุณาลองใหม่");
    } finally {
      setBusy(false);
      router.replace("/?auth=login");
    }
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-100 px-4 py-8">
      <section className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <AppBrand size="compact" />
        <h1 className="mt-5 text-xl font-bold text-slate-900">ตั้งรหัสผ่านใหม่</h1>
        <p className="mt-2 text-sm leading-6 text-slate-600">ใช้รหัสชั่วคราวเป็นรหัสปัจจุบัน แล้วตั้งรหัสใหม่อย่างน้อย 12 ตัวอักษร</p>
        <form onSubmit={submit} className="mt-5 space-y-4">
          {error && <InlineAlert>{error}</InlineAlert>}
          {[
            { name: "currentPassword", label: "รหัสผ่านปัจจุบัน", autocomplete: "current-password", maxLength: 128 },
            { name: "newPassword", label: "รหัสผ่านใหม่", autocomplete: "new-password", maxLength: 72 },
            { name: "confirmation", label: "ยืนยันรหัสผ่านใหม่", autocomplete: "new-password", maxLength: 72 },
          ].map(({ name, label, autocomplete, maxLength }) => (
            <div key={name}>
              <label className="mb-1 block text-sm font-medium text-slate-800" htmlFor={prefix + name}>{label}</label>
              <input id={prefix + name} name={name} type="password" required maxLength={maxLength}
                autoComplete={autocomplete} className={inputClass} disabled={busy} />
            </div>
          ))}
          <div className="flex flex-wrap gap-3 pt-1">
            <button type="submit" disabled={busy} className="min-h-11 rounded-xl bg-blue-700 px-4 text-sm font-semibold text-white disabled:opacity-60">
              {busy ? "กำลังดำเนินการ…" : "บันทึกรหัสผ่านใหม่"}
            </button>
            <button type="button" onClick={() => void cancel()} disabled={busy} className="min-h-11 rounded-xl border border-slate-300 px-4 text-sm font-medium text-slate-700">
              ออกจากระบบ
            </button>
          </div>
        </form>
      </section>
    </main>
  );
}
