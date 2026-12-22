/**
 * ตรวจ Origin / Sec-Fetch-Site ของคำขอที่เปลี่ยนสถานะ — กัน CSRF จากโดเมนอื่น
 * production: ต้องมี Origin ใน allowlist หรือ Sec-Fetch-Site เป็น same-origin/same-site
 */
export function isUnsafeMethodOriginAllowed(input: {
  method: string;
  origin: string | undefined;
  secFetchSite: string | undefined;
  allowedOrigins: ReadonlySet<string>;
  isProduction: boolean;
}): boolean {
  const method = input.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
    return true;
  }

  const origin = input.origin?.trim();
  if (origin) {
    return input.allowedOrigins.has(origin);
  }

  if (!input.isProduction) {
    // local tools / curl ใน dev อนุญาตเมื่อไม่มี Origin
    return true;
  }

  const site = (input.secFetchSite || "").toLowerCase();
  return site === "same-origin" || site === "same-site";
}

/** แยก CLIENT_ORIGIN ที่คั่นด้วย comma เป็นรายการ origin ที่ตัดช่องว่างและเครื่องหมาย / ท้ายแล้ว */
export function parseAllowedClientOrigins(
  raw: string | undefined = process.env.CLIENT_ORIGIN,
  fallback = "http://localhost:3000"
): string[] {
  const parsed = (raw || "")
    .split(",")
    .map((origin) => origin.trim().replace(/\/+$/, ""))
    .filter(Boolean);
  return parsed.length > 0 ? parsed : [fallback];
}

/** คืน origin แรกจาก CLIENT_ORIGIN สำหรับสร้างลิงก์ในอีเมลและการแจ้งเตือน */
export function getPrimaryClientOrigin(
  raw: string | undefined = process.env.CLIENT_ORIGIN,
  fallback = "http://localhost:3000"
): string {
  return parseAllowedClientOrigins(raw, fallback)[0];
}
