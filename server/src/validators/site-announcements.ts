import { z } from "zod";

export const DEFAULT_ANNOUNCEMENT_SNOOZE_DAYS = 1;
const snoozeDays = z.number().int().positive({ message: "กรุณาระบุจำนวนวันเป็นจำนวนเต็มตั้งแต่ 1 วัน" });
const fields = {
  enabled: z.boolean(),
  title: z.string().trim().max(120),
  message: z.string().trim().max(2000),
  snoozeDays,
};

export const studentSurveyModeSchema = z.enum(["legacy", "selected", "off"]);
const surveyIds = z.array(z.string().min(1).max(64)).max(100);
const imageAlt = z.string().trim().max(200);

/** ตรวจค่าตั้งป๊อปอัปแยกตามผู้รับ รวมเงื่อนไขการเลือกแบบสอบถาม */
export const patchAnnouncementSchema = z.discriminatedUnion("audience", [
  z.strictObject({
    ...fields,
    revision: z.string().min(1).max(36),
    audience: z.literal("public"),
    imageAlt: imageAlt.optional(),
    imageDataUrl: z.string().max(2_800_000).nullable().optional(),
  }),
  z.strictObject({
    ...fields,
    revision: z.string().min(1).max(36),
    audience: z.literal("student"),
    surveyMode: studentSurveyModeSchema.optional(),
    surveyIds: surveyIds.optional(),
  }),
  z.strictObject({
    audience: z.literal("surveyReminder"),
    revision: z.string().min(1).max(36),
    surveyMode: studentSurveyModeSchema,
    surveyIds,
    surveySnoozeDays: snoozeDays,
  }),
]).superRefine((value, ctx) => {
  if (value.audience === "student" && value.enabled && !value.title && !value.message) {
    ctx.addIssue({ code: "custom", path: ["title"], message: "กรุณาใส่หัวข้อหรือข้อความประกาศ" });
  }
  if (value.audience !== "public") {
    if ((value.surveyMode === undefined) !== (value.surveyIds === undefined)) {
      ctx.addIssue({ code: "custom", path: ["surveyIds"], message: "กรุณาส่งวิธีเตือนและรายการแบบสอบถามพร้อมกัน" });
    } else if (value.surveyMode === "selected" && !value.surveyIds?.length) {
      ctx.addIssue({ code: "custom", path: ["surveyIds"], message: "กรุณาเลือกแบบสอบถามอย่างน้อยหนึ่งรายการ" });
    }
  }
});

export const storedPublicAnnouncementSchema = z.object({
  ...fields,
  snoozeDays: snoozeDays.default(DEFAULT_ANNOUNCEMENT_SNOOZE_DAYS),
  revision: z.string(),
  // รับทั้งชื่อไฟล์เดิมและชื่อที่จัดเข้าหมวดตามปีและเดือน
  imagePath: z.string().regex(/^(?:[a-z0-9]+-[a-f0-9]{10}|announcements-\d{8}-[a-f0-9]{20})\.(jpg|png|webp)$/).nullable(),
  imageAlt,
});

export const storedStudentAnnouncementSchema = z.object({
  ...fields,
  snoozeDays: snoozeDays.default(DEFAULT_ANNOUNCEMENT_SNOOZE_DAYS),
  revision: z.string(),
  surveyMode: studentSurveyModeSchema,
  surveyIds,
  surveySnoozeDays: snoozeDays.default(DEFAULT_ANNOUNCEMENT_SNOOZE_DAYS),
});

export type PublicAnnouncement = z.infer<typeof storedPublicAnnouncementSchema>;
export type StudentAnnouncement = z.infer<typeof storedStudentAnnouncementSchema>;
export type StudentAnnouncementPatch = Exclude<z.infer<typeof patchAnnouncementSchema>, { audience: "public" }>;
