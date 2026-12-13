import { getAssignedRoles, getRoleHomePath } from "./roles";
import type { User } from "../types/auth";

/** Where to send users when the client decides they are logged out. */
export const UNAUTHENTICATED_PATH = "/?auth=login";

/** Authenticated app route prefixes (no `/dashboard` wrapper). */
export const PROTECTED_PATH_PREFIXES = [
  "/student",
  "/admin",
  "/advisor",
  "/instructor",
  "/executive",
  "/mental-health",
  "/student-development",
] as const;

export const isProtectedPath = (pathname: string): boolean =>
  PROTECTED_PATH_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));

const REDIRECT_ORIGIN = "https://nucare.invalid";

/** ตรวจปลายทางภายในระบบและเก็บ query กับตำแหน่งในหน้าไว้หลังเข้าสู่ระบบ */
export const getSafeNextPath = (rawNext: string | null | undefined): string | null => {
  if (!rawNext || !rawNext.startsWith("/") || rawNext.startsWith("//")) {
    return null;
  }

  let target: URL;
  try {
    target = new URL(rawNext, REDIRECT_ORIGIN);
  } catch {
    return null;
  }

  if (target.origin !== REDIRECT_ORIGIN) {
    return null;
  }

  const pathname = target.pathname.startsWith("/dashboard/")
    ? target.pathname.slice("/dashboard".length)
    : target.pathname;

  return isProtectedPath(pathname) ? `${pathname}${target.search}${target.hash}` : null;
};

/** สร้างลิงก์ล็อกอินพร้อมปลายทางที่ผ่านการตรวจแล้ว */
export const getLoginPath = (rawNext?: string): string => {
  const next = getSafeNextPath(rawNext);
  return next ? `${UNAUTHENTICATED_PATH}&${new URLSearchParams({ next }).toString()}` : UNAUTHENTICATED_PATH;
};

/** เลือกปลายทางตามบทบาทของบัญชี หรือใช้หน้าแดชบอร์ดตามบทบาทหลัก */
export const getPostLoginPath = (rawNext: string | null, user: Pick<User, "role" | "roles">): string => {
  const next = getSafeNextPath(rawNext);
  const roles = getAssignedRoles(user);
  if (next) {
    const pathname = next.split(/[?#]/, 1)[0];
    const matchesRole = roles.some((role) => {
      const home = getRoleHomePath(role);
      return pathname === home || pathname.startsWith(`${home}/`) ||
        (role === "ADVISOR" && (pathname === "/instructor" || pathname.startsWith("/instructor/")));
    });
    if (matchesRole) return next;
  }

  return getRoleHomePath(roles[0] ?? "STUDENT");
};
