import type { Metadata } from "next";
import { createPageMetadata } from "@/lib/site-metadata";

export const metadata: Metadata = createPageMetadata({
  title: "ทีมสุขภาพจิต",
  description: "พื้นที่ทำงานของทีมสุขภาพจิตในระบบ NUCARE",
  path: "/mental-health",
  noIndex: true,
});

export default function RoleLayout({ children }: { children: React.ReactNode }) {
  return children;
}
