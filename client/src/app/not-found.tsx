import type { Metadata } from "next";
import Link from "next/link";
import { ErrorPage } from "@/components/error-page";
import { UI_BUTTON_PRIMARY } from "@/lib/ui-classes";

export const metadata: Metadata = { title: "ไม่พบหน้านี้", robots: { index: false } };

export default function NotFound() {
  return (
    <ErrorPage title="ไม่พบหน้านี้" description="ลิงก์อาจไม่ถูกต้อง หรือหน้านี้ถูกย้ายไปแล้ว">
      <Link href="/" className={UI_BUTTON_PRIMARY}>กลับหน้าแรก</Link>
    </ErrorPage>
  );
}
