"use client";

import { ErrorPage } from "@/components/error-page";
import { UI_BUTTON_PRIMARY } from "@/lib/ui-classes";
import { fontVariables } from "./fonts";
import "./globals.css";

/** ใช้เมื่อ root layout พัง จึงต้องมี html และ body ของตัวเอง */
export default function GlobalError() {
  return (
    <html lang="th">
      <body className={`${fontVariables} min-h-screen bg-background font-sans text-foreground antialiased`}>
        <title>เปิดระบบไม่สำเร็จ | NUCARE</title>
        <ErrorPage title="เปิดระบบไม่สำเร็จ" description="ลองโหลดหน้าใหม่ หากยังไม่ได้ ให้แจ้งผู้ดูแลระบบของคณะ">
          <button type="button" onClick={() => window.location.reload()} className={UI_BUTTON_PRIMARY}>โหลดใหม่</button>
        </ErrorPage>
      </body>
    </html>
  );
}
