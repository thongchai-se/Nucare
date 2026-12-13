import { isAxiosError } from "axios";
import { z } from "zod";

export const HEALTH_CONSENT_URL = "/api/student/me/health-consent";
export const ERASURE_REQUEST_URL = "/api/student/me/erasure-request";
export const HEALTH_CONSENT_REQUIRED_EVENT = "nucare:health-consent-required";
export const erasureReasonSchema = z.string().trim().min(1).max(500);

export type HealthConsentState = {
  version: string;
  granted: boolean;
  latest: { version: string; granted: boolean; createdAt: string } | null;
};

export type ErasureStatus = "PENDING" | "APPROVED" | "REJECTED";

export type ErasureRequestSummary = {
  id: string;
  status: ErasureStatus;
  createdAt: string;
  reviewedAt: string | null;
  reviewReason: string | null;
};

export const ERASURE_STATUS_LABELS: Record<ErasureStatus, string> = {
  PENDING: "รอพิจารณา",
  APPROVED: "อนุมัติ",
  REJECTED: "ไม่อนุมัติ",
};

/** เปิดกล่องความยินยอมเมื่อเซิร์ฟเวอร์ปฏิเสธคำขอเพราะประกาศฉบับล่าสุด */
export function promptForHealthConsent(error: unknown) {
  if (!isAxiosError<{ code?: string; version?: string }>(error) || error.response?.status !== 403) return false;
  const { code, version } = error.response.data ?? {};
  if (code !== "HEALTH_DATA_CONSENT_REQUIRED" || typeof version !== "string") return false;
  window.dispatchEvent(new CustomEvent(HEALTH_CONSENT_REQUIRED_EVENT, { detail: version }));
  return true;
}
