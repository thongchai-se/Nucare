import type { MetadataRoute } from "next";
import { contentPageHref } from "@/lib/content-pages";
import { readContentPageLinks } from "@/lib/content-pages.server";
import { SEO_PAGES } from "@/lib/seo-pages";
import { metadataBase } from "@/lib/site-metadata";

export const dynamic = "force-dynamic";

/** เฉพาะหน้าสาธารณะ รวมหน้าที่แอดมินเผยแพร่ ไม่เปิดเผยเส้นทางหลังเข้าสู่ระบบ */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const pages = await readContentPageLinks();
  return [
    ...SEO_PAGES.map(({ path }) => ({
      url: new URL(path, metadataBase).toString(), changeFrequency: "weekly" as const, priority: path === "/" ? 1 : 0.7,
    })),
    ...pages.map((page) => ({
      url: new URL(contentPageHref(page), metadataBase).toString(), lastModified: page.updatedAt, changeFrequency: "monthly" as const, priority: 0.6,
    })),
  ];
}
