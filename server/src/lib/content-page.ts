import { ContentPageKind, Prisma } from "@prisma/client";
import { z } from "zod";

/** ที่อยู่ลิงก์ใช้ตัวพิมพ์เล็กภาษาอังกฤษ ตัวเลข และขีดกลาง เช่น nursing-specialty-4m */
export const slugSchema = z.string().trim().toLowerCase().min(2).max(80).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);

export const contentPageInput = z.strictObject({
  kind: z.enum(ContentPageKind),
  slug: slugSchema,
  title: z.string().trim().min(1).max(120),
  summary: z.string().trim().max(300),
  body: z.string().trim().min(1).max(20_000),
  metaTitle: z.string().trim().max(70),
  metaDescription: z.string().trim().max(200),
  isPublished: z.boolean(),
  sortOrder: z.number().int().min(0).max(999),
});
export type ContentPageInput = z.infer<typeof contentPageInput>;
export const contentPageUpdate = contentPageInput.extend({ updatedAt: z.iso.datetime() });

export const publicPageQuery = z.object({ kind: z.enum(ContentPageKind), slug: slugSchema });

export const contentPageOrder = [{ kind: "asc" }, { sortOrder: "asc" }, { title: "asc" }] satisfies Prisma.ContentPageOrderByWithRelationInput[];
/** หน้าสาธารณะไม่เห็นผู้แก้ไขและฉบับร่าง */
export const publicPageSelect = {
  kind: true, slug: true, title: true, summary: true, body: true, metaTitle: true, metaDescription: true, updatedAt: true,
} satisfies Prisma.ContentPageSelect;

export const isDuplicateSlug = (error: unknown): boolean =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
