/**
 * อ่านว่า cookie auth ต้องใช้ Secure หรือไม่
 * production ค่าเริ่มต้น true — ปิดได้เฉพาะเมื่อตั้ง AUTH_COOKIE_ALLOW_INSECURE=true ชัดเจน
 */
export function resolveAuthCookieSecure(
  env: NodeJS.ProcessEnv = process.env
): boolean {
  const configured = env.AUTH_COOKIE_SECURE?.trim().toLowerCase();
  const allowInsecure =
    env.AUTH_COOKIE_ALLOW_INSECURE?.trim().toLowerCase() === "true";

  if (configured === "true") {
    return true;
  }

  if (configured === "false") {
    if (env.NODE_ENV === "production" && !allowInsecure) {
      return true;
    }
    return false;
  }

  return env.NODE_ENV === "production";
}

/** ตรวจ origin และ Secure cookie ของ Compose คณะก่อนเปิด API */
export function assertFacultyAuthTransport(env: NodeJS.ProcessEnv = process.env): void {
  const publicOrigin = env.FACULTY_PUBLIC_APP_ORIGIN?.trim();
  if (publicOrigin === undefined) {
    return;
  }

  const parseOrigin = (value: string): URL => {
    const url = URL.canParse(value) ? new URL(value) : null;
    if (!url || url.origin !== value || !["https:", "http:"].includes(url.protocol)) {
      throw new Error("Faculty deployment requires a valid HTTP or HTTPS origin without a path");
    }
    return url;
  };

  const publicUrl = parseOrigin(publicOrigin);
  const allowedOrigins = (env.CLIENT_ORIGIN || "").split(",").map((origin) => origin.trim()).filter(Boolean);
  if (!allowedOrigins.includes(publicOrigin)) {
    throw new Error("Faculty deployment requires CLIENT_ORIGIN to include FACULTY_PUBLIC_APP_ORIGIN");
  }
  const clientUrls = allowedOrigins.map(parseOrigin);
  const secureCookie = resolveAuthCookieSecure(env);
  const allowInsecure = env.AUTH_COOKIE_ALLOW_INSECURE?.trim().toLowerCase() === "true";

  if (publicUrl.protocol === "https:") {
    if (!secureCookie || allowInsecure || clientUrls.some((url) => url.protocol !== "https:")) {
      throw new Error("Faculty HTTPS deployment requires Secure cookies and HTTPS-only client origins");
    }
    return;
  }

  if (secureCookie || !allowInsecure) {
    throw new Error("Faculty HTTP demo requires AUTH_COOKIE_SECURE=false and AUTH_COOKIE_ALLOW_INSECURE=true");
  }
  const loopbackHosts = new Set(["localhost", "127.0.0.1", "[::1]"]);
  const bindAddress = env.FACULTY_CLIENT_BIND_ADDRESS?.trim() || "127.0.0.1";
  if (
    !["127.0.0.1", "::1", "[::1]"].includes(bindAddress) ||
    clientUrls.some((url) => !loopbackHosts.has(url.hostname))
  ) {
    throw new Error("Faculty HTTP demo requires loopback-only origins and client bind address");
  }
}
