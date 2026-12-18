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
