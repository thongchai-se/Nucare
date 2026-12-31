import type { MetadataRoute } from "next";
import { SEO_PAGES } from "@/lib/seo-pages";
import { metadataBase } from "@/lib/site-metadata";

/** เฉพาะหน้าสาธารณะ ไม่เปิดเผยเส้นทางหลังเข้าสู่ระบบ */
export default function sitemap(): MetadataRoute.Sitemap {
  return SEO_PAGES.map(({ path }) => ({
    url: new URL(path, metadataBase).toString(), changeFrequency: "weekly", priority: path === "/" ? 1 : 0.7,
  }));
}
