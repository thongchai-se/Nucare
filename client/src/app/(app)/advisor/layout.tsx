import type { Metadata } from "next";
import { createPageMetadata } from "@/lib/site-metadata";

export const metadata: Metadata = createPageMetadata({
  title: "อาจารย์ที่ปรึกษา",
  description: "พื้นที่ทำงานของอาจารย์ที่ปรึกษาในระบบ NUCARE",
  path: "/advisor",
  noIndex: true,
});

export default function RoleLayout({ children }: { children: React.ReactNode }) {
  return children;
}
