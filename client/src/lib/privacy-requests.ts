import { z } from "zod";
import { UI_STATUS_DONE, UI_STATUS_NEUTRAL, UI_STATUS_PENDING } from "@/lib/ui-classes";

export const MY_PRIVACY_REQUESTS_URL = "/api/student/me/privacy-requests";
export const ADMIN_PRIVACY_REQUESTS_URL = "/api/admin/privacy-requests";

export type PrivacyRequestKind = "correction" | "erasure";
export type PrivacyRequestStatus = "PENDING" | "APPROVED" | "REJECTED";
export type PrivacyRequestSummary = {
  id: string;
  status: PrivacyRequestStatus;
  createdAt: string;
  reviewedAt: string | null;
  reviewReason: string | null;
};
export type MyPrivacyRequests = Record<PrivacyRequestKind, PrivacyRequestSummary | null>;

/** ข้อความที่นักศึกษาและแอดมินพิมพ์ ใช้เกณฑ์เดียวกับเซิร์ฟเวอร์ */
export const privacyReasonSchema = z.string().trim().min(1).max(500);

export const PRIVACY_STATUS_STYLES: Record<PrivacyRequestStatus, string> = {
  PENDING: UI_STATUS_PENDING,
  APPROVED: UI_STATUS_DONE,
  REJECTED: UI_STATUS_NEUTRAL,
};

/** คำขอแก้ไขไม่มีผลอัตโนมัติ จึงใช้คำว่าดำเนินการแทนอนุมัติ */
export function privacyStatusLabel(kind: PrivacyRequestKind, status: PrivacyRequestStatus): string {
  if (status === "PENDING") return "รอดำเนินการ";
  if (status === "REJECTED") return "ไม่อนุมัติ";
  return kind === "correction" ? "ดำเนินการแล้ว" : "อนุมัติแล้ว";
}
