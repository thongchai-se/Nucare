import { z } from "zod";

export type ContentPageKind = "COURSE" | "PAGE";
export type PublicPageLink = { kind: ContentPageKind; slug: string; title: string; summary: string; updatedAt: string };
export type PublicContentPage = PublicPageLink & { body: string; metaTitle: string; metaDescription: string };
export type AdminContentPage = PublicContentPage & { id: string; isPublished: boolean; sortOrder: number };

export const CONTENT_PAGES_URL = "/api/admin/content-pages";
export const PAGE_KINDS: Record<ContentPageKind, { label: string; path: string }> = {
  COURSE: { label: "หลักสูตร", path: "/course" },
  PAGE: { label: "ข้อมูลทั่วไป", path: "/pages" },
};
export const contentPageHref = ({ kind, slug }: Pick<PublicPageLink, "kind" | "slug">): string => `${PAGE_KINDS[kind].path}/${slug}`;

/** ตรงกับ contentPageInput ของเซิร์ฟเวอร์ */
export const contentPageSchema = z.object({
  kind: z.enum(["COURSE", "PAGE"]),
  title: z.string().trim().min(1, "กรุณาใส่ชื่อหน้า").max(120),
  slug: z.string().trim().toLowerCase().min(2, "กรุณาใส่ลิงก์อย่างน้อย 2 ตัวอักษร").max(80)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "ลิงก์ใช้ได้เฉพาะ a-z ตัวเลข และขีดกลาง เช่น nursing-4-years"),
  summary: z.string().trim().max(300),
  body: z.string().trim().min(1, "กรุณาใส่เนื้อหา").max(20_000),
  metaTitle: z.string().trim().max(70),
  metaDescription: z.string().trim().max(200),
  isPublished: z.boolean(),
  sortOrder: z.number().int().min(0).max(999),
});
export type ContentPageDraft = z.infer<typeof contentPageSchema>;

export const emptyContentPage = (): ContentPageDraft => ({
  kind: "COURSE", title: "", slug: "", summary: "", body: "", metaTitle: "", metaDescription: "", isPublished: false, sortOrder: 0,
});

export type ContentBlock = { type: "heading" | "paragraph"; text: string } | { type: "list"; items: string[] };

/** แปลงข้อความที่พิมพ์เป็นหัวข้อ (## ) รายการ (- ) และย่อหน้า ไม่รับ HTML จึงแสดงได้อย่างปลอดภัย */
export function parseContentBody(body: string): ContentBlock[] {
  const blocks: ContentBlock[] = [];
  let joinsPrevious = false;
  for (const raw of body.replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.trim();
    const last = blocks.at(-1);
    if (!line) {
      joinsPrevious = false;
      continue;
    }
    if (line.startsWith("## ")) blocks.push({ type: "heading", text: line.slice(3).trim() });
    else if (line.startsWith("- ")) {
      if (joinsPrevious && last?.type === "list") last.items.push(line.slice(2).trim());
      else blocks.push({ type: "list", items: [line.slice(2).trim()] });
    } else if (joinsPrevious && last?.type === "paragraph") last.text += `\n${line}`;
    else blocks.push({ type: "paragraph", text: line });
    joinsPrevious = true;
  }
  return blocks;
}

/** แยกลิงก์ https ออกจากข้อความ เครื่องหมายวรรคตอนท้ายลิงก์ไม่นับเป็นลิงก์ */
export function splitLinks(text: string): { text: string; href?: string }[] {
  return text.split(/(https:\/\/[^\s<>"]+[^\s<>".,;:!?)\]])/g).filter(Boolean)
    .map((part) => /^https:\/\//.test(part) && URL.canParse(part) ? { text: part, href: part } : { text: part });
}
