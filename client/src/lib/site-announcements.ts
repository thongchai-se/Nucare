import { z } from "zod";

export const DEFAULT_ANNOUNCEMENT_SNOOZE_DAYS = 1;
const snoozeDays = z.number().int().positive();

export const announcementContentSchema = z.object({
  enabled: z.boolean(),
  title: z.string().trim().max(120),
  message: z.string().trim().max(2000),
  snoozeDays,
});
export const announcementFieldsSchema = announcementContentSchema.extend({
  revision: z.string(),
});
export const surveyReminderFieldsSchema = z.object({
  surveyMode: z.enum(["legacy", "selected", "off"]),
  surveyIds: z.array(z.string().min(1).max(64)).max(100),
  surveySnoozeDays: snoozeDays,
});

export type AnnouncementContent = z.infer<typeof announcementContentSchema>;
export type AnnouncementFields = z.infer<typeof announcementFieldsSchema>;
export type PublicAnnouncement = AnnouncementFields & { imageUrl: string | null; imageAlt: string };
export type SurveyReminderFields = z.infer<typeof surveyReminderFieldsSchema>;
export type StudentAnnouncement = AnnouncementFields & SurveyReminderFields;
export type StudentAnnouncementView = Omit<StudentAnnouncement, "surveyIds"> & { reminderWaveIds: string[] };

/** ใช้เวลาพักของแบบสอบถามเมื่อป๊อปอัปมีแบบสอบถามรอทำ */
export function getStudentPopupSnoozeDays(settings: StudentAnnouncementView | undefined, hasSurveys: boolean): number {
  return (hasSurveys ? settings?.surveySnoozeDays : settings?.snoozeDays) ?? DEFAULT_ANNOUNCEMENT_SNOOZE_DAYS;
}

const snoozeSchema = z.object({ revision: z.string(), until: z.number() });

/** ตรวจว่าป๊อปอัปฉบับนี้ยังอยู่ในช่วงพักการแสดงบนเบราว์เซอร์เดิมหรือไม่ */
export function isAnnouncementSnoozed(raw: string | null, revision: string, now: number): boolean {
  if (!raw) return false;
  try {
    const record = snoozeSchema.safeParse(JSON.parse(raw)).data;
    return record?.revision === revision && record.until > now;
  } catch {
    return false;
  }
}

/** สร้างค่าพักการแสดงตามจำนวนวันจากเวลาที่กด */
export function makeAnnouncementSnooze(revision: string, days: number, now: number): string {
  return JSON.stringify({ revision, until: now + days * 24 * 60 * 60 * 1000 });
}
