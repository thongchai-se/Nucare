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
