import type { SiteSettings } from "@prisma/client";
import {
  DEFAULT_ANNOUNCEMENT_SNOOZE_DAYS,
  storedPublicAnnouncementSchema,
  storedStudentAnnouncementSchema,
  type PublicAnnouncement,
  type StudentAnnouncement,
  type StudentAnnouncementPatch,
} from "../validators/site-announcements";
import { toSiteMediaPublicUrl } from "./site-media";

const defaults = {
  enabled: false, title: "", message: "", snoozeDays: DEFAULT_ANNOUNCEMENT_SNOOZE_DAYS, revision: "initial",
} as const;

/** อ่านค่าประกาศหน้าเว็บและรองรับฐานข้อมูลเดิมที่ยังไม่มีการตั้งค่า */
export function readPublicAnnouncement(value: SiteSettings["publicAnnouncement"]): PublicAnnouncement {
  return storedPublicAnnouncementSchema.safeParse(value).data ?? { ...defaults, imagePath: null, imageAlt: "" };
}

/** ใช้เงื่อนไขป๊อปอัปแจ้งเตือนเดิมจนกว่าแอดมินจะเลือกวิธีใหม่ */
export function readStudentAnnouncement(value: SiteSettings["studentAnnouncement"]): StudentAnnouncement {
  return storedStudentAnnouncementSchema.safeParse(value).data ?? {
    ...defaults, surveyMode: "legacy", surveyIds: [], surveySnoozeDays: DEFAULT_ANNOUNCEMENT_SNOOZE_DAYS,
  };
}

/** บันทึกเฉพาะข้อมูลของส่วนที่แก้ และรองรับคำขอเดิมที่ส่งข้อมูลทั้งสองส่วน */
export function applyStudentAnnouncementPatch(current: StudentAnnouncement, patch: StudentAnnouncementPatch): StudentAnnouncement {
  const value = { ...current };
  if (patch.audience === "student") {
    value.enabled = patch.enabled;
    value.title = patch.title;
    value.message = patch.message;
    value.snoozeDays = patch.snoozeDays;
  } else {
    value.surveySnoozeDays = patch.surveySnoozeDays;
  }
  if (patch.surveyMode !== undefined) {
    value.surveyMode = patch.surveyMode;
    value.surveyIds = patch.surveyMode === "selected" ? Array.from(new Set(patch.surveyIds)).sort() : [];
  }
  return value;
}

/** ส่งเฉพาะประกาศที่เปิดใช้ให้ผู้เยี่ยมชม และใช้ URL รูปจากพื้นที่อัปโหลดของระบบ */
export function toPublicAnnouncementDto(value: PublicAnnouncement, includeDraft = false) {
  if (!value.enabled && !includeDraft) return null;
  const { imagePath, ...content } = value;
  return { ...content, imageUrl: imagePath ? toSiteMediaPublicUrl(imagePath) : null };
}

/** ตรวจประกาศสาธารณะกับรูปที่จะใช้งานจริงหลังอัปเดต */
export function validatePublicAnnouncementContent(
  value: Pick<PublicAnnouncement, "enabled" | "title" | "message">,
  hasImage: boolean,
): string | null {
  if (value.enabled && !hasImage && !value.title && !value.message) {
    return "กรุณาใส่รูป หัวข้อ หรือข้อความประกาศ";
  }
  return null;
}

/** เปิดเผยเฉพาะรอบที่นิสิตมีสิทธิ์ทำและยังค้างทำในโหมดเลือกแบบสอบถาม */
export function toStudentAnnouncementDto(
  value: StudentAnnouncement,
  pending: ReadonlyArray<{ id: string; waveId: string }>,
) {
  const { surveyIds, ...content } = value;
  const selected = new Set(surveyIds);
  return {
    ...content,
    title: content.enabled ? content.title : "",
    message: content.enabled ? content.message : "",
    reminderWaveIds: content.surveyMode === "selected"
      ? pending.filter((survey) => selected.has(survey.id)).map((survey) => survey.waveId)
      : [],
  };
}
