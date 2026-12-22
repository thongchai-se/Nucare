import { isAxiosError } from "axios";

export const HEALTH_CONSENT_URL = "/api/student/me/health-consent";
export const HEALTH_CONSENT_REQUIRED_EVENT = "nucare:health-consent-required";

export type HealthConsentState = {
  version: string;
  granted: boolean;
  latest: { version: string; granted: boolean; createdAt: string } | null;
};

export type HealthConsentRequest = { version: string; onGranted?: () => void };

/** เปิดกล่องความยินยอมเมื่อเซิร์ฟเวอร์ปฏิเสธคำขอเพราะประกาศฉบับล่าสุด แล้วทำคำขอเดิมต่อด้วย onGranted เมื่อยินยอม */
export function promptForHealthConsent(error: unknown, onGranted?: () => void) {
  if (!isAxiosError<{ code?: string; version?: string }>(error) || error.response?.status !== 403) return false;
  const { code, version } = error.response.data ?? {};
  if (code !== "HEALTH_DATA_CONSENT_REQUIRED" || typeof version !== "string") return false;
  window.dispatchEvent(new CustomEvent<HealthConsentRequest>(HEALTH_CONSENT_REQUIRED_EVENT, { detail: { version, onGranted } }));
  return true;
}
