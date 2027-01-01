import { useCallback } from "react";
import { useViewerName } from "@/context/auth.context";
import { nameOrYou } from "@/lib/name-or-you";

/** คืนฟังก์ชันที่แสดงชื่อเจ้าหน้าที่ โดยใช้ "คุณ" แทนชื่อของผู้ที่เข้าสู่ระบบอยู่ */
export function useNameOrYou() {
  const viewerName = useViewerName();
  return useCallback(<T extends string | null | undefined>(name: T) => nameOrYou(name, viewerName), [viewerName]);
}
