import type { Metadata } from "next";
import { createPageMetadata } from "@/lib/site-metadata";

export const metadata: Metadata = createPageMetadata({
  title: "อาจารย์ผู้สอน",
  description: "พื้นที่ทำงานของอาจารย์ผู้สอนในระบบ NUCARE",
  path: "/instructor",
  noIndex: true,
});

export default function RoleLayout({ children }: { children: React.ReactNode }) {
  return children;
}
