import { NextRequest, NextResponse } from "next/server";
import { getLoginPath, isProtectedPath } from "@/lib/auth-routes";

const decodeJwtPayload = (token: string): { exp?: number } | null => {
  try {
    const payload = token.split(".")[1];
    if (!payload) {
      return null;
    }

    const base64 = payload.replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
    const decoded = atob(padded);
    return JSON.parse(decoded) as { exp?: number };
  } catch {
    return null;
  }
};

const hasValidAccessToken = (token: string | undefined): boolean => {
  if (!token) {
    return false;
  }

  const payload = decodeJwtPayload(token) as { exp?: number; userId?: string } | null;
  if (!payload?.exp || !payload.userId) {
    return false;
  }

  const nowInSeconds = Math.floor(Date.now() / 1000);
  return payload.exp > nowInSeconds;
};

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const accessToken = request.cookies.get("accessToken")?.value;
  const refreshToken = request.cookies.get("refreshToken")?.value;
  const hasValidAccess = hasValidAccessToken(accessToken);
  const hasRefreshSession = Boolean(refreshToken);

  // Only gate protected pages. Do not bounce public auth pages based on cookie shape —
  // that causes infinite flicker when cookies exist but /api/auth/session disagrees.
  if (isProtectedPath(pathname) && !hasValidAccess && !hasRefreshSession) {
    // ใช้ public origin ที่ Compose กำหนด เพราะ URL ฝั่ง Next.js อาจเป็น HTTP upstream
    const publicOrigin = process.env.NEXT_PUBLIC_SITE_URL?.trim();
    const configured = publicOrigin && URL.canParse(publicOrigin) ? new URL(publicOrigin) : null;
    const origin = configured && (configured.protocol === "http:" || configured.protocol === "https:")
      ? configured.origin
      : request.nextUrl.origin;
    const query = new URLSearchParams(request.nextUrl.searchParams);
    query.delete("_rsc");
    const search = query.toString();
    const loginUrl = new URL(getLoginPath(search ? `${pathname}?${search}` : pathname), origin);
    const response = NextResponse.redirect(loginUrl);
    response.cookies.delete("accessToken");
    return response;
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/",
    "/login",
    "/student/:path*",
    "/admin/:path*",
    "/advisor/:path*",
    "/instructor/:path*",
    "/executive/:path*",
    "/mental-health/:path*",
    "/student-development/:path*",
    "/dashboard",
    "/dashboard/:path*",
  ],
};
