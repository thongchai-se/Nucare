import { isAxiosError } from "axios";

export const HEALTH_CONSENT_URL = "/api/student/me/health-consent";
export const HEALTH_CONSENT_REQUIRED_EVENT = "nucare:health-consent-required";

export type HealthConsentState = {
  version: string;
  granted: boolean;
  latest: { version: string; granted: boolean; createdAt: string } | null;
};

/** เปิดกล่องความยินยอมเมื่อเซิร์ฟเวอร์ปฏิเสธคำขอเพราะประกาศฉบับล่าสุด */
export function promptForHealthConsent(error: unknown) {
  if (!isAxiosError<{ code?: string; version?: string }>(error) || error.response?.status !== 403) return false;
  const { code, version } = error.response.data ?? {};
  if (code !== "HEALTH_DATA_CONSENT_REQUIRED" || typeof version !== "string") return false;
  window.dispatchEvent(new CustomEvent(HEALTH_CONSENT_REQUIRED_EVENT, { detail: version }));
  return true;
}
