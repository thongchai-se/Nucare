import type { MetadataRoute } from "next";
import { SEO_PAGES } from "@/lib/seo-pages";
import { metadataBase } from "@/lib/site-metadata";

/** ปิดทุกหน้าเป็นค่าเริ่มต้น แล้วเปิดเฉพาะหน้าสาธารณะและไฟล์ที่ใช้แสดงผล */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: [...SEO_PAGES.map(({ path }) => `${path}$`), "/course/", "/pages/", "/_next/", "/brand/", "/home-gallery/", "/home-media/", "/api/uploads/site-media/", "/sitemap.xml"],
      disallow: "/",
    },
    sitemap: new URL("/sitemap.xml", metadataBase).toString(),
  };
}
