import {
  facultyAddress,
  facultyEnglishBanner,
  facultyEnglishFullName,
  facultyFaxDisplay,
  facultyName,
  facultyOfficeHours,
  facultyOfficeHoursLabel,
  facultyPhoneDisplay,
  facultyPhonePrimaryTel,
  universityName,
} from "@/lib/brand";
import type { SeoPages } from "@/lib/seo-pages";
import type { PublicAnnouncement } from "@/lib/site-announcements";

/** ส่วนของหน้าแรกที่แอดมินปิดได้ แถบสายด่วนแสดงเสมอ */
export const HOME_SECTIONS = [
  { value: "banner", label: "ภาพประชาสัมพันธ์" },
  { value: "activities", label: "กิจกรรม" },
  { value: "videos", label: "วิดีโอแนะนำ" },
  { value: "assessment", label: "แบบประเมินสุขภาพใจ" },
  { value: "support", label: "ช่องทางขอคำปรึกษา" },
] as const;
export type HomeSection = (typeof HOME_SECTIONS)[number]["value"];

/** ข้อความหน้าแรกที่แอดมินแก้ได้ พร้อมข้อความเริ่มต้นเมื่อเว้นว่าง */
export const HOME_TEXTS = [
  { key: "heading", label: "หัวข้อใหญ่", text: "ช่วงนี้ใจเป็นยังไงบ้าง?", maxLength: 80 },
  { key: "assessmentTitle", label: "หัวข้อแบบประเมิน", text: "แบบประเมินสุขภาพใจ", maxLength: 80 },
  { key: "assessmentDescription", label: "คำอธิบายแบบประเมิน", text: "เลือกแบบประเมินที่เปิดให้ทำ", maxLength: 200 },
  { key: "supportHeading", label: "หัวข้อช่องทางขอคำปรึกษา", text: "อยากคุยเรื่องที่กังวล?", maxLength: 80 },
] as const;
export type HomeTexts = Record<(typeof HOME_TEXTS)[number]["key"], string>;

export const resolveHomeTexts = (saved?: Partial<HomeTexts>): HomeTexts =>
  Object.fromEntries(HOME_TEXTS.map(({ key, text }) => [key, saved?.[key]?.trim() || text])) as HomeTexts;

export type PublicSiteSettings = {
  announcement: PublicAnnouncement | null;
  executiveDetailsEnabled: boolean;
  studentAiChatEnabled: boolean;
  maintenanceEnabled: boolean;
  maintenanceMessage: string;
  facultyNameTh: string;
  universityNameTh: string;
  facultyEnglishBanner: string;
  facultyEnglishFullName: string;
  contactAddress: string;
  contactPhoneDisplay: string;
  contactPhoneTel: string;
  contactFaxDisplay: string;
  contactOfficeHoursLabel: string;
  contactOfficeHours: string;
  chatEnabled: boolean;
  chatDays: number[];
  chatStart: string;
  chatEnd: string;
  gaMeasurementId?: string;
  seoPages?: SeoPages;
  advisorGuideUrl?: string;
  mentalHealthGuideUrl?: string;
  hiddenHomeSections?: HomeSection[];
  homeTexts?: HomeTexts;
  updatedAt?: string;
};

/** ค่าสำรองเมื่อ API ยังไม่พร้อม — สอดคล้อง brand.ts */
export const PUBLIC_SITE_SETTINGS_FALLBACK: PublicSiteSettings = {
  announcement: null,
  executiveDetailsEnabled: false,
  studentAiChatEnabled: false,
  maintenanceEnabled: false,
  maintenanceMessage: "",
  facultyNameTh: facultyName,
  universityNameTh: universityName,
  facultyEnglishBanner,
  facultyEnglishFullName,
  contactAddress: facultyAddress,
  contactPhoneDisplay: facultyPhoneDisplay,
  contactPhoneTel: facultyPhonePrimaryTel,
  contactFaxDisplay: facultyFaxDisplay,
  contactOfficeHoursLabel: facultyOfficeHoursLabel,
  contactOfficeHours: facultyOfficeHours,
  chatEnabled: true,
  chatDays: [1, 2, 3, 4, 5],
  chatStart: "08:30",
  chatEnd: "16:30",
};
