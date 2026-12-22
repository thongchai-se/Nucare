import { z } from "zod";

const elementSchema = z.strictObject({
  tag: z.enum([
    "div", "p", "h2", "h3", "h4", "span", "strong", "em", "u", "s", "br",
    "ul", "ol", "li", "blockquote", "table", "tbody", "tr", "td", "th", "sup", "sub",
  ]),
  style: z.strictObject({
    textAlign: z.enum(["left", "center", "right", "justify"]).optional(),
    marginLeft: z.number().min(0).max(96).optional(),
    marginTop: z.number().min(0).max(96).optional(),
    marginBottom: z.number().min(0).max(96).optional(),
    textIndent: z.number().min(0).max(64).optional(),
    fontSize: z.number().min(10).max(48).optional(),
    lineHeightPx: z.number().min(12).max(96).optional(),
    fontWeight: z.literal("bold").optional(),
    fontStyle: z.literal("italic").optional(),
    textDecoration: z.enum(["underline", "line-through", "underline line-through"]).optional(),
  }).optional(),
  children: z.array(z.unknown()).max(2_000),
});

const storedImageNodeSchema = z.strictObject({
  tag: z.literal("img"),
  photoId: z.number().int().positive().max(2_147_483_647),
  altText: z.string().max(200).optional(),
});

const pendingImageNodeSchema = z.strictObject({
  tag: z.literal("img"),
  imageDataUrl: z.string().min(32).max(3_500_000),
  altText: z.string().max(200).optional(),
});

const articleNodeSchema = z.union([
  z.string().max(50_000), elementSchema, storedImageNodeSchema, pendingImageNodeSchema,
]);

/** จำกัดความลึกและขนาด และอนุญาตเฉพาะโหนดจัดรูปแบบที่เว็บรองรับ */
export const siteMediaArticleSchema = z.array(z.unknown()).min(1).max(2_000)
  .refine((article) => {
    let nodeCount = 0;
    let textLength = 0;
    let imageDataUrlLength = 0;
    let hasText = false;
    let hasImage = false;
    const pending = article.map((node) => ({ node, depth: 1 }));

    while (pending.length) {
      const entry = pending.pop()!;
      if (++nodeCount > 2_000 || entry.depth > 16) return false;
      const result = articleNodeSchema.safeParse(entry.node);
      if (!result.success) return false;

      if (typeof result.data === "string") {
        textLength += result.data.length;
        if (textLength > 50_000 || result.data.includes("\0")) return false;
        hasText ||= Boolean(result.data.trim());
      } else if (result.data.tag === "img" && "imageDataUrl" in result.data) {
        imageDataUrlLength += result.data.imageDataUrl.length;
        if (imageDataUrlLength > 3_500_000) return false;
        hasImage = true;
      } else if (result.data.tag === "img") {
        hasImage = true;
      } else {
        if (nodeCount + pending.length + result.data.children.length > 2_000) return false;
        for (const child of result.data.children) {
          pending.push({ node: child, depth: entry.depth + 1 });
        }
      }
    }

    return hasText || hasImage;
  }, { message: "บทความมีรูปแบบไม่รองรับหรือยาวเกิน 50,000 ตัวอักษร" })
  .transform((article) => article as SiteMediaArticleNode[]);

type SiteMediaArticleNode =
  | string
  | z.infer<typeof storedImageNodeSchema>
  | z.infer<typeof pendingImageNodeSchema>
  | (Omit<z.infer<typeof elementSchema>, "children"> & { children: SiteMediaArticleNode[] });

/** คืนรหัสรูปที่บทความอ้างถึง เพื่อจำกัดการอ้างรูปอยู่ภายในกิจกรรมเดียวกัน */
export function getSiteMediaArticlePhotoIds(article: unknown): number[] {
  const photoIds = new Set<number>();
  const pending = Array.isArray(article) ? [...article].reverse() : [];
  while (pending.length) {
    const node = pending.pop()!;
    if (!node || typeof node !== "object" || Array.isArray(node)) continue;
    const record = node as Record<string, unknown>;
    if (record.tag === "img" && typeof record.photoId === "number" &&
      Number.isSafeInteger(record.photoId) && record.photoId > 0) {
      photoIds.add(record.photoId);
      continue;
    }
    if (Array.isArray(record.children)) pending.push(...record.children.slice().reverse());
  }
  return Array.from(photoIds);
}

/** คืนรหัสภาพของกิจกรรมที่ไม่ถูกอ้างถึงในบทความฉบับถัดไป */
export function getUnreferencedSiteMediaPhotoIds(existingPhotoIds: number[], article: unknown): number[] {
  const referencedIds = new Set(getSiteMediaArticlePhotoIds(article));
  return existingPhotoIds.filter((photoId) => !referencedIds.has(photoId));
}

/** คืน data URL ของรูปที่ยังไม่บันทึก โดยคงลำดับในบทความ */
export function getSiteMediaArticleInlineImages(article: unknown): string[] {
  const imageDataUrls: string[] = [];
  const pending = Array.isArray(article) ? [...article].reverse() : [];
  while (pending.length) {
    const node = pending.pop()!;
    if (!node || typeof node !== "object" || Array.isArray(node)) continue;
    const record = node as Record<string, unknown>;
    if (record.tag === "img" && typeof record.imageDataUrl === "string") {
      imageDataUrls.push(record.imageDataUrl);
      continue;
    }
    if (Array.isArray(record.children)) pending.push(...record.children.slice().reverse());
  }
  return imageDataUrls;
}

/** แทนรูปชั่วคราวด้วยรหัสที่ได้จากการบันทึกรูปในกิจกรรม */
export function persistSiteMediaArticleInlineImages(
  article: SiteMediaArticleNode[],
  photoIdsByDataUrl: ReadonlyMap<string, number>,
): SiteMediaArticleNode[] {
  return article.map((node) => {
    if (typeof node === "string") return node;
    if (node.tag === "img") {
      if (!("imageDataUrl" in node)) return node;
      const photoId = photoIdsByDataUrl.get(node.imageDataUrl);
      if (!photoId) throw new Error("Missing persisted activity photo ID");
      return { tag: "img", photoId, ...(node.altText ? { altText: node.altText } : {}) };
    }
    return {
      ...node,
      children: persistSiteMediaArticleInlineImages(node.children, photoIdsByDataUrl),
    };
  });
}
