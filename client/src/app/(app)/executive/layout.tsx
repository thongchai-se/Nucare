import type { Metadata } from "next";
import { createPageMetadata } from "@/lib/site-metadata";

export const metadata: Metadata = createPageMetadata({
  title: "ผู้บริหาร",
  description: "พื้นที่ทำงานของผู้บริหารในระบบ NUCARE",
  path: "/executive",
  noIndex: true,
});

export default function RoleLayout({ children }: { children: React.ReactNode }) {
  return children;
}
