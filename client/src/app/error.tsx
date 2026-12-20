"use client";

import { ErrorPage } from "@/components/error-page";
import { UI_BUTTON_PRIMARY, UI_BUTTON_SECONDARY } from "@/lib/ui-classes";

/** รับข้อผิดพลาดระหว่างแสดงหน้า ใช้ลิงก์ปกติเพื่อโหลดใหม่ทั้งหน้าเมื่อกลับหน้าแรก */
export default function AppError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <ErrorPage title="เปิดหน้านี้ไม่สำเร็จ" description="ลองใหม่อีกครั้ง หากยังไม่ได้ ให้แจ้งผู้ดูแลระบบของคณะ ข้อมูลที่ยังไม่ได้บันทึกอาจหายไป">
      <button type="button" onClick={reset} className={UI_BUTTON_PRIMARY}>ลองใหม่</button>
      {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
      <a href="/" className={UI_BUTTON_SECONDARY}>กลับหน้าแรก</a>
    </ErrorPage>
  );
}
