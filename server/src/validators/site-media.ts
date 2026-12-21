import { SiteMediaSlot } from "@prisma/client";
import { z } from "zod";
import { sanitizeMediaHref, sanitizeYoutubeWatchUrl } from "../lib/site-media";
import { siteMediaArticleSchema } from "./site-media-article";

const mediaTitleSchema = z.string().trim().max(120);

/** แปลง validation issue เป็นข้อความที่ระบุฟิลด์ให้ผู้ใช้แก้ไขได้ */
export function getSiteMediaValidationMessage(error: z.ZodError): string {
  const issue = error.issues[0];
  if (!issue) return "ข้อมูลไม่ถูกต้อง";

  const fieldLabels: Record<string, string> = {
    slot: "หมวด",
    title: "ชื่อ",
    articleContent: "เนื้อหากิจกรรม",
    altText: "คำอธิบายภาพ",
    imageDataUrl: "รูปภาพ",
    href: "ลิงก์",
    ctaLabel: "ข้อความปุ่ม",
    tag: "ป้ายกำกับ",
    summary: "คำอธิบาย",
    isActive: "สถานะ",
  };
  const field = typeof issue.path[0] === "string" ? issue.path[0] : "";
  const label = fieldLabels[field] ?? "ข้อมูล";
  return `${label}: ${issue.message}`;
}

/** ตรวจข้อมูลที่ขึ้นกับช่องเดิมทั้งตอนสร้างและแก้ไข */
export function getSiteMediaSlotIssue(
  slot: SiteMediaSlot,
  data: { title?: string; articleContent?: unknown },
) {
  if (slot === SiteMediaSlot.STUDENT_ACTIVITY && data.title === "") {
    return { path: ["title"], message: "กรุณาระบุชื่อภาพกิจกรรมนักศึกษา" };
  }
  if (slot !== SiteMediaSlot.HOME_GALLERY && data.articleContent != null) {
    return { path: ["articleContent"], message: "เพิ่มบทความได้เฉพาะภาพในแกลเลอรีหน้าแรก" };
  }
  return null;
}

const optionalHref = z
  .string()
  .trim()
  .max(500)
  .optional()
  .nullable()
  .transform((value, ctx) => {
    if (value === undefined) return undefined;
    if (value == null) return null;
    const next = value.trim();
    if (!next) return null;
    const safe = sanitizeMediaHref(next);
    if (!safe) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "ลิงก์ต้องเป็น path ในแอปหรือ URL แบบ http/https เท่านั้น",
      });
      return z.NEVER;
    }
    return safe;
  });

/** ระบุค่าชัดเจน — ไม่พึ่ง Prisma enum ที่อาจค้างใน process เก่าหลัง migrate */
export const siteMediaSlotSchema = z.enum([
  "HOME_HERO",
  "HOME_GALLERY",
  "HOME_VIDEO",
  "STUDENT_ACTIVITY",
]);

export const createSiteMediaSchema = z
  .object({
    slot: siteMediaSlotSchema,
    title: mediaTitleSchema.default(""),
    articleContent: siteMediaArticleSchema.nullish(),
    altText: z.string().trim().max(200).optional().default(""),
    imageDataUrl: z.string().min(32).max(3_500_000).optional(),
    href: z.string().trim().max(500).optional().nullable(),
    ctaLabel: z
      .string()
      .trim()
      .max(40)
      .optional()
      .nullable()
      .transform((value) => {
        if (value == null) return null;
        const next = value.trim();
        return next.length > 0 ? next : null;
      }),
    tag: z
      .string()
      .trim()
      .max(40)
      .optional()
      .nullable()
      .transform((value) => {
        if (value == null) return null;
        const next = value.trim();
        return next.length > 0 ? next : null;
      }),
    summary: z
      .string()
      .trim()
      .max(280)
      .optional()
      .nullable()
      .transform((value) => {
        if (value == null) return null;
        const next = value.trim();
        return next.length > 0 ? next : null;
      }),
    sortOrder: z.number().int().min(0).max(9999).optional().default(0),
    isActive: z.boolean().optional().default(true),
  })
  .strict()
  .superRefine((data, ctx) => {
    const slotIssue = getSiteMediaSlotIssue(data.slot, data);
    if (slotIssue) ctx.addIssue({ code: "custom", ...slotIssue });

    if (data.slot === SiteMediaSlot.HOME_VIDEO) {
      const youtube = sanitizeYoutubeWatchUrl(data.href);
      if (!youtube) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["href"],
          message: "กรุณาใส่ลิงก์ YouTube ที่ถูกต้อง",
        });
      }
      return;
    }

    if (!data.imageDataUrl) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["imageDataUrl"],
        message: "กรุณาเลือกรูปภาพ",
      });
    }

    if (data.href != null && data.href.trim()) {
      const safe = sanitizeMediaHref(data.href);
      if (!safe) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["href"],
          message: "ลิงก์ต้องเป็น path ในแอปหรือ URL แบบ http/https เท่านั้น",
        });
      }
    }
  })
  .transform((data) => {
    if (data.slot === SiteMediaSlot.HOME_VIDEO) {
      return {
        ...data,
        href: sanitizeYoutubeWatchUrl(data.href),
        imageDataUrl: undefined,
      };
    }

    return {
      ...data,
      href:
        data.href == null || !String(data.href).trim()
          ? null
          : sanitizeMediaHref(data.href),
    };
  });

export const updateSiteMediaSchema = z
  .object({
    title: mediaTitleSchema.optional(),
    articleContent: siteMediaArticleSchema.nullish(),
    altText: z.string().trim().max(200).optional(),
    imageDataUrl: z.string().min(32).max(3_500_000).optional(),
    href: optionalHref,
    ctaLabel: z
      .string()
      .trim()
      .max(40)
      .optional()
      .nullable()
      .transform((value) => {
        if (value === undefined) return undefined;
        if (value == null) return null;
        const next = value.trim();
        return next.length > 0 ? next : null;
      }),
    tag: z
      .string()
      .trim()
      .max(40)
      .optional()
      .nullable()
      .transform((value) => {
        if (value === undefined) return undefined;
        if (value == null) return null;
        const next = value.trim();
        return next.length > 0 ? next : null;
      }),
    summary: z
      .string()
      .trim()
      .max(280)
      .optional()
      .nullable()
      .transform((value) => {
        if (value === undefined) return undefined;
        if (value == null) return null;
        const next = value.trim();
        return next.length > 0 ? next : null;
      }),
    sortOrder: z.number().int().min(0).max(9999).optional(),
    isActive: z.boolean().optional(),
  })
  .strict()
  .refine((body) => Object.keys(body).length > 0, { message: "ไม่มีข้อมูลให้อัปเดต" });

export const publicSiteMediaQuerySchema = z.object({
  slot: siteMediaSlotSchema.optional(),
  view: z.literal("home").optional(),
}).strict().refine(({ view, slot }) => !view || slot === "HOME_GALLERY" || slot === "HOME_VIDEO", {
  message: "ตัวอย่างหน้าแรกรองรับเฉพาะกิจกรรมและวิดีโอ",
});

export const listSiteMediaQuerySchema = z
  .object({
    slot: siteMediaSlotSchema.optional(),
    includeInactive: z
      .union([z.literal("1"), z.literal("true"), z.literal("0"), z.literal("false")])
      .optional()
      .transform((value) => value === "1" || value === "true"),
  })
  .strict();

export const reorderSiteMediaSchema = z
  .object({
    slot: siteMediaSlotSchema,
    orderedIds: z
      .array(z.string().trim().min(1).max(128))
      .min(1)
      .max(200)
      .refine((ids) => new Set(ids).size === ids.length, {
        message: "รายการรหัสซ้ำกันไม่ได้",
      }),
  })
  .strict();
