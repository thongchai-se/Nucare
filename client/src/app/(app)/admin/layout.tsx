import type { Metadata } from "next";
import { createPageMetadata } from "@/lib/site-metadata";

export const metadata: Metadata = createPageMetadata({
  title: "ผู้ดูแลระบบ",
  description: "พื้นที่ทำงานของผู้ดูแลระบบในระบบ NUCARE",
  path: "/admin",
  noIndex: true,
});

export default function RoleLayout({ children }: { children: React.ReactNode }) {
  return children;
}
