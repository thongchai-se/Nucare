import { z } from "zod";

const trimmedString = (max: number) => z.string().trim().min(1).max(max);
const trimmedOptionalEmpty = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((value) => value);

export const CHAT_TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** แปลงเวลา HH:mm เป็นนาทีนับจากเที่ยงคืน คืน null หากรูปแบบไม่ถูกต้อง */
export function parseChatTimeMinutes(value: string): number | null {
  const match = CHAT_TIME_PATTERN.exec(value.trim());
  if (!match) {
    return null;
  }
  return Number(match[1]) * 60 + Number(match[2]);
}

export const chatDaySchema = z.number().int().min(1).max(7);

export const chatDaysSchema = z
  .array(chatDaySchema)
  .max(7)
  .refine((days) => new Set(days).size === days.length, "วันเปิดทำการต้องไม่ซ้ำกัน");

export const chatTimeSchema = z
  .string()
  .trim()
  .regex(CHAT_TIME_PATTERN, "เวลาต้องอยู่ในรูปแบบ HH:mm");

/** ตรวจความถูกต้องของเวลาทำการแชทผู้เชี่ยวชาญ */
export const chatHoursSettingsSchema = z
  .object({
    chatEnabled: z.boolean(),
    chatDays: chatDaysSchema,
    chatStart: chatTimeSchema,
    chatEnd: chatTimeSchema,
  })
  .strict()
  .superRefine((value, ctx) => {
    const start = parseChatTimeMinutes(value.chatStart);
    const end = parseChatTimeMinutes(value.chatEnd);
    if (start !== null && end !== null && start >= end) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["chatEnd"],
        message: "เวลาเริ่มเปิดรับแชทต้องน้อยกว่าเวลาปิดรับแชท",
      });
    }
    if (value.chatEnabled && value.chatDays.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["chatDays"],
        message: "กรุณาเลือกวันเปิดทำการอย่างน้อย 1 วันเมื่อเปิดใช้งานแชท",
      });
    }
  });

/** หน้าสาธารณะที่แอดมินตั้ง Meta Title และ Description ได้ */
export const SEO_PAGE_PATHS = ["/", "/activities", "/videos", "/course"] as const;

/** ค่าว่างหมายถึงใช้ข้อความเริ่มต้นของหน้า */
const seoEntrySchema = z.strictObject({
  title: z.string().trim().max(70, "Meta Title ยาวได้ไม่เกิน 70 ตัวอักษร"),
  description: z.string().trim().max(200, "Meta Description ยาวได้ไม่เกิน 200 ตัวอักษร"),
});

export const seoPagesSchema = z.strictObject({
  "/": seoEntrySchema,
  "/activities": seoEntrySchema,
  "/videos": seoEntrySchema,
  // เพิ่มทีหลัง จึงมีค่าว่างให้เพื่อให้ค่าที่บันทึกไว้ก่อนหน้ายังอ่านได้
  "/course": seoEntrySchema.default({ title: "", description: "" }),
} satisfies Record<(typeof SEO_PAGE_PATHS)[number], z.ZodType>);

export type SeoPages = z.infer<typeof seoPagesSchema>;

/** ส่วนของหน้าแรกที่ปิดได้ สายด่วนต้องแสดงเสมอจึงไม่อยู่ในรายการ */
export const HOME_SECTIONS = ["banner", "activities", "videos", "assessment", "support"] as const;
export type HomeSection = (typeof HOME_SECTIONS)[number];

/** ข้อความบนหน้าแรกที่แอดมินแก้ได้ เว้นว่างคือใช้ข้อความเริ่มต้น */
export const homeTextsSchema = z.strictObject({
  heading: z.string().trim().max(80),
  assessmentTitle: z.string().trim().max(80),
  assessmentDescription: z.string().trim().max(200),
  supportHeading: z.string().trim().max(80),
});
export type HomeTexts = z.infer<typeof homeTextsSchema>;

/** ลิงก์วิดีโอสอนใช้งาน รับเฉพาะ HTTPS หรือเว้นว่าง */
const guideUrlSchema = z.string().trim().max(500).refine((value) => {
  if (!value) return true;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password;
  } catch {
    return false;
  }
}, "ลิงก์วิดีโอต้องขึ้นต้นด้วย https://");

/** แพตช์การตั้งค่าระบบ — ปฏิเสธฟิลด์ที่ไม่รู้จัก */
export const patchSiteSettingsSchema = z
  .object({
    maintenanceEnabled: z.boolean().optional(),
    maintenanceMessage: z.string().trim().max(500).optional(),
    facultyNameTh: trimmedString(120).optional(),
    universityNameTh: trimmedString(120).optional(),
    facultyEnglishBanner: trimmedString(200).optional(),
    contactAddress: trimmedString(500).optional(),
    contactPhoneDisplay: trimmedString(120).optional(),
    contactPhoneTel: z
      .string()
      .trim()
      .min(5)
      .max(40)
      .regex(/^[0-9+()\-\s]+$/, "เบอร์โทรต้องเป็นตัวเลขหรือสัญลักษณ์โทรศัพท์")
      .optional(),
    contactFaxDisplay: trimmedOptionalEmpty(80).optional(),
    contactOfficeHoursLabel: trimmedOptionalEmpty(80).optional(),
    contactOfficeHours: trimmedOptionalEmpty(200).optional(),
    chatEnabled: z.boolean().optional(),
    chatDays: chatDaysSchema.optional(),
    chatStart: chatTimeSchema.optional(),
    chatEnd: chatTimeSchema.optional(),
    counselorName: z.string().trim().max(120).optional(),
    counselorPhone: z
      .string()
      .trim()
      .regex(/^$|^(?=(?:\D*\d){9,15}\D*$)[0-9+()\-\s]{9,40}$/, "เบอร์โทรอาจารย์ไม่ถูกต้อง")
      .optional(),
    gaMeasurementId: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^$|^G-[A-Z0-9]{4,20}$/, "รหัส Google Analytics ต้องอยู่ในรูปแบบ G-XXXXXXXXXX")
      .optional(),
    seoPages: seoPagesSchema.optional(),
    homeTexts: homeTextsSchema.optional(),
    advisorGuideUrl: guideUrlSchema.optional(),
    mentalHealthGuideUrl: guideUrlSchema.optional(),
    hiddenHomeSections: z.array(z.enum(HOME_SECTIONS)).max(HOME_SECTIONS.length)
      .transform((sections) => HOME_SECTIONS.filter((section) => sections.includes(section))).optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.chatStart !== undefined && value.chatEnd !== undefined) {
      const start = parseChatTimeMinutes(value.chatStart);
      const end = parseChatTimeMinutes(value.chatEnd);
      if (start !== null && end !== null && start >= end) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["chatEnd"],
          message: "เวลาเริ่มเปิดรับแชทต้องน้อยกว่าเวลาปิดรับแชท",
        });
      }
    }
    if (value.chatEnabled === true && value.chatDays !== undefined && value.chatDays.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["chatDays"],
        message: "กรุณาเลือกวันเปิดทำการอย่างน้อย 1 วันเมื่อเปิดใช้งานแชท",
      });
    }
  });

export type PatchSiteSettingsInput = z.infer<typeof patchSiteSettingsSchema>;
export type ChatHoursSettingsInput = z.infer<typeof chatHoursSettingsSchema>;

/** ตรวจค่าเวลาทำการแชทหลังรวมแพตช์กับค่าปัจจุบันในฐานข้อมูล */
export function validateMergedChatHours(
  current: Pick<ChatHoursSettingsInput, "chatEnabled" | "chatDays" | "chatStart" | "chatEnd">,
  patch: Pick<PatchSiteSettingsInput, "chatEnabled" | "chatDays" | "chatStart" | "chatEnd">
) {
  return chatHoursSettingsSchema.safeParse({
    chatEnabled: patch.chatEnabled ?? current.chatEnabled,
    chatDays: patch.chatDays ?? current.chatDays,
    chatStart: patch.chatStart ?? current.chatStart,
    chatEnd: patch.chatEnd ?? current.chatEnd,
  });
}
