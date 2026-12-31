import type { Prisma, SiteSettings } from "@prisma/client";
import { prisma } from "./prisma";
import { readPilotFeatures } from "./pilot-features";
import { readPublicAnnouncement, toPublicAnnouncementDto } from "./site-announcements";
import { HOME_SECTIONS, homeTextsSchema, parseChatTimeMinutes, seoPagesSchema, type HomeSection, type HomeTexts, type SeoPages } from "../validators/site-settings";

export const SITE_SETTINGS_ID = "default";
const BANGKOK_OFFSET_MS = 7 * 60 * 60 * 1000;

export type ChatHoursSettings = {
  chatEnabled: boolean;
  chatDays: number[];
  chatStart: string;
  chatEnd: string;
};

export type ChatHoursStatus = {
  open: boolean;
  nextOpensAt: string | null;
};

/** ค่าเริ่มต้นแบรนด์/ติดต่อคณะและเวลาทำการแชท (สอดคล้อง client/src/lib/brand.ts) */
export const SITE_SETTINGS_DEFAULTS = {
  maintenanceEnabled: false,
  maintenanceMessage: "",
  facultyNameTh: "คณะพยาบาลศาสตร์",
  universityNameTh: "มหาวิทยาลัยขอนแก่น",
  facultyEnglishBanner: "FACULTY OF NURSING, KHON KAEN UNIVERSITY",
  contactAddress:
    "คณะพยาบาลศาสตร์ มหาวิทยาลัยขอนแก่น 123 หมู่ 16 ถ.มิตรภาพ ต.ในเมือง อ.เมือง จ.ขอนแก่น 40002",
  contactPhoneDisplay: "043-202-407 และ 043-202-149",
  contactPhoneTel: "043202407",
  contactFaxDisplay: "043-424-809",
  contactOfficeHoursLabel: "วัน-เวลา ปฏิบัติงาน",
  contactOfficeHours: "วันจันทร์ – ศุกร์ เวลา 08.30น. – 16.30น.",
  chatEnabled: true,
  chatDays: [1, 2, 3, 4, 5] as readonly number[],
  chatStart: "08:30",
  chatEnd: "16:30",
} as const;

const EMPTY_SEO_PAGES: SeoPages = {
  "/": { title: "", description: "" },
  "/activities": { title: "", description: "" },
  "/videos": { title: "", description: "" },
  "/course": { title: "", description: "" },
};

/** อ่านข้อความ SEO ที่บันทึกไว้ ข้อมูลที่ไม่ครบหรือผิดรูปแบบจะใช้ค่าว่าง */
export function readSeoPages(value: Prisma.JsonValue | undefined): SeoPages {
  const parsed = seoPagesSchema.safeParse(value);
  return parsed.success ? parsed.data : EMPTY_SEO_PAGES;
}

/** อ่านข้อความหน้าแรกที่บันทึกไว้ ข้อมูลผิดรูปแบบจะใช้ข้อความเริ่มต้นของเว็บ */
export function readHomeTexts(value: Prisma.JsonValue | undefined): HomeTexts {
  const parsed = homeTextsSchema.safeParse(value);
  return parsed.success ? parsed.data : { heading: "", assessmentTitle: "", assessmentDescription: "", supportHeading: "" };
}

export type SiteSettingsPublicDto = {
  announcement: ReturnType<typeof toPublicAnnouncementDto>;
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
  gaMeasurementId: string;
  seoPages: SeoPages;
  homeTexts: HomeTexts;
  advisorGuideUrl: string;
  mentalHealthGuideUrl: string;
  hiddenHomeSections: HomeSection[];
  updatedAt: string;
};

export type SiteSettingsAdminDto = SiteSettingsPublicDto & {
  counselorName: string;
  counselorPhone: string;
  updatedByUserId: string | null;
};

export type SiteSettingsPatchInput = {
  maintenanceEnabled?: boolean;
  maintenanceMessage?: string;
  facultyNameTh?: string;
  universityNameTh?: string;
  facultyEnglishBanner?: string;
  contactAddress?: string;
  contactPhoneDisplay?: string;
  contactPhoneTel?: string;
  contactFaxDisplay?: string;
  contactOfficeHoursLabel?: string;
  contactOfficeHours?: string;
  chatEnabled?: boolean;
  chatDays?: number[];
  chatStart?: string;
  chatEnd?: string;
  counselorName?: string;
  counselorPhone?: string;
  gaMeasurementId?: string;
  seoPages?: SeoPages;
  homeTexts?: HomeTexts;
  advisorGuideUrl?: string;
  mentalHealthGuideUrl?: string;
  hiddenHomeSections?: HomeSection[];
};

/** จัดเรียงและตัดค่าซ้ำของวันเปิดทำการแชทให้อยู่ในช่วง 1..7 (จันทร์..อาทิตย์) */
export function normalizeChatDays(days: readonly number[] | null | undefined): number[] {
  if (!Array.isArray(days)) {
    return [...SITE_SETTINGS_DEFAULTS.chatDays];
  }
  return Array.from(
    new Set(days.filter((day) => Number.isInteger(day) && day >= 1 && day <= 7))
  ).sort((left, right) => left - right);
}

/** คำนวณสถานะเปิดให้บริการแชทและเวลาเปิดครั้งถัดไปตามเขตเวลา Asia/Bangkok */
export function evaluateChatHours(
  settings: Pick<ChatHoursSettings, "chatEnabled" | "chatStart" | "chatEnd"> & {
    chatDays: readonly number[];
  },
  now: Date = new Date()
): ChatHoursStatus {
  if (!settings.chatEnabled || Number.isNaN(now.getTime())) {
    return { open: false, nextOpensAt: null };
  }

  const startMinutes = parseChatTimeMinutes(settings.chatStart);
  const endMinutes = parseChatTimeMinutes(settings.chatEnd);
  if (startMinutes === null || endMinutes === null || startMinutes >= endMinutes) {
    return { open: false, nextOpensAt: null };
  }

  const daySet = new Set(
    settings.chatDays.filter((day) => Number.isInteger(day) && day >= 1 && day <= 7)
  );
  if (daySet.size === 0) {
    return { open: false, nextOpensAt: null };
  }

  const bangkok = new Date(now.getTime() + BANGKOK_OFFSET_MS);
  const year = bangkok.getUTCFullYear();
  const month = bangkok.getUTCMonth();
  const dayOfMonth = bangkok.getUTCDate();
  const utcDay = bangkok.getUTCDay();
  const isoDay = utcDay === 0 ? 7 : utcDay;
  const currentMsOfDay =
    ((bangkok.getUTCHours() * 60 + bangkok.getUTCMinutes()) * 60 + bangkok.getUTCSeconds()) *
      1000 +
    bangkok.getUTCMilliseconds();
  const startMs = startMinutes * 60_000;
  const endMs = endMinutes * 60_000;

  if (daySet.has(isoDay) && currentMsOfDay >= startMs && currentMsOfDay < endMs) {
    return { open: true, nextOpensAt: null };
  }

  const startOffset = daySet.has(isoDay) && currentMsOfDay < startMs ? 0 : 1;
  const startHour = Math.floor(startMinutes / 60);
  const startMinute = startMinutes % 60;

  for (let offsetDays = startOffset; offsetDays <= 7; offsetDays += 1) {
    const candidateIsoDay = ((isoDay - 1 + offsetDays) % 7) + 1;
    if (daySet.has(candidateIsoDay)) {
      const shiftedOpen = new Date(
        Date.UTC(year, month, dayOfMonth + offsetDays, startHour, startMinute, 0, 0)
      );
      return {
        open: false,
        nextOpensAt: `${shiftedOpen.toISOString().slice(0, 19)}+07:00`,
      };
    }
  }

  return { open: false, nextOpensAt: null };
}

/** สร้างชื่ออังกฤษเต็มจากแบนเนอร์ (ตัด comma แล้วเว้นวรรค) */
export function deriveFacultyEnglishFullName(banner: string): string {
  const trimmed = banner.trim();
  if (!trimmed) {
    return "Faculty of Nursing, Khon Kaen University";
  }
  return trimmed
    .split(",")
    .map((part) => {
      const words = part.trim().toLowerCase().split(/\s+/).filter(Boolean);
      return words.map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(" ");
    })
    .join(", ");
}

/** แปลงแถว SiteSettings เป็น DTO สาธารณะ (ไม่มี secrets) */
export function toPublicSiteSettingsDto(row: SiteSettings): SiteSettingsPublicDto {
  return {
    ...readPilotFeatures(),
    announcement: toPublicAnnouncementDto(readPublicAnnouncement(row.publicAnnouncement)),
    maintenanceEnabled: row.maintenanceEnabled,
    maintenanceMessage: row.maintenanceMessage,
    facultyNameTh: row.facultyNameTh,
    universityNameTh: row.universityNameTh,
    facultyEnglishBanner: row.facultyEnglishBanner,
    facultyEnglishFullName: deriveFacultyEnglishFullName(row.facultyEnglishBanner),
    contactAddress: row.contactAddress,
    contactPhoneDisplay: row.contactPhoneDisplay,
    contactPhoneTel: row.contactPhoneTel,
    contactFaxDisplay: row.contactFaxDisplay,
    contactOfficeHoursLabel: row.contactOfficeHoursLabel,
    contactOfficeHours: row.contactOfficeHours,
    chatEnabled: row.chatEnabled ?? SITE_SETTINGS_DEFAULTS.chatEnabled,
    chatDays: normalizeChatDays(row.chatDays),
    chatStart: row.chatStart ?? SITE_SETTINGS_DEFAULTS.chatStart,
    chatEnd: row.chatEnd ?? SITE_SETTINGS_DEFAULTS.chatEnd,
    gaMeasurementId: row.gaMeasurementId ?? "",
    seoPages: readSeoPages(row.seoPages),
    homeTexts: readHomeTexts(row.homeTexts),
    advisorGuideUrl: row.advisorGuideUrl ?? "",
    mentalHealthGuideUrl: row.mentalHealthGuideUrl ?? "",
    hiddenHomeSections: HOME_SECTIONS.filter((section) => row.hiddenHomeSections?.includes(section)),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** แปลงแถว SiteSettings เป็น DTO สำหรับแอดมิน เบอร์อาจารย์ไม่อยู่ในข้อมูลสาธารณะ */
export function toAdminSiteSettingsDto(row: SiteSettings): SiteSettingsAdminDto {
  return {
    ...toPublicSiteSettingsDto(row),
    counselorName: row.counselorName ?? "",
    counselorPhone: row.counselorPhone ?? "",
    updatedByUserId: row.updatedByUserId,
  };
}

/** รวมแพตช์กับค่าเดิม — คืนเฉพาะฟิลด์ที่เปลี่ยนจริง */
export function buildSiteSettingsUpdateData(
  current: SiteSettings,
  patch: SiteSettingsPatchInput
): Partial<SiteSettingsPatchInput> & { updatedByUserId?: string | null } {
  const next: Partial<SiteSettingsPatchInput> = {};

  if (patch.maintenanceEnabled !== undefined && patch.maintenanceEnabled !== current.maintenanceEnabled) {
    next.maintenanceEnabled = patch.maintenanceEnabled;
  }
  if (patch.maintenanceMessage !== undefined && patch.maintenanceMessage !== current.maintenanceMessage) {
    next.maintenanceMessage = patch.maintenanceMessage;
  }
  if (patch.facultyNameTh !== undefined && patch.facultyNameTh !== current.facultyNameTh) {
    next.facultyNameTh = patch.facultyNameTh;
  }
  if (patch.universityNameTh !== undefined && patch.universityNameTh !== current.universityNameTh) {
    next.universityNameTh = patch.universityNameTh;
  }
  if (
    patch.facultyEnglishBanner !== undefined &&
    patch.facultyEnglishBanner !== current.facultyEnglishBanner
  ) {
    next.facultyEnglishBanner = patch.facultyEnglishBanner;
  }
  if (patch.contactAddress !== undefined && patch.contactAddress !== current.contactAddress) {
    next.contactAddress = patch.contactAddress;
  }
  if (
    patch.contactPhoneDisplay !== undefined &&
    patch.contactPhoneDisplay !== current.contactPhoneDisplay
  ) {
    next.contactPhoneDisplay = patch.contactPhoneDisplay;
  }
  if (patch.contactPhoneTel !== undefined && patch.contactPhoneTel !== current.contactPhoneTel) {
    next.contactPhoneTel = patch.contactPhoneTel;
  }
  if (patch.contactFaxDisplay !== undefined && patch.contactFaxDisplay !== current.contactFaxDisplay) {
    next.contactFaxDisplay = patch.contactFaxDisplay;
  }
  if (
    patch.contactOfficeHoursLabel !== undefined &&
    patch.contactOfficeHoursLabel !== current.contactOfficeHoursLabel
  ) {
    next.contactOfficeHoursLabel = patch.contactOfficeHoursLabel;
  }
  if (
    patch.contactOfficeHours !== undefined &&
    patch.contactOfficeHours !== current.contactOfficeHours
  ) {
    next.contactOfficeHours = patch.contactOfficeHours;
  }
  if (patch.chatEnabled !== undefined && patch.chatEnabled !== current.chatEnabled) {
    next.chatEnabled = patch.chatEnabled;
  }
  if (patch.chatDays !== undefined) {
    const nextDays = normalizeChatDays(patch.chatDays);
    const currentDays = normalizeChatDays(current.chatDays);
    if (
      nextDays.length !== currentDays.length ||
      nextDays.some((day, index) => day !== currentDays[index])
    ) {
      next.chatDays = nextDays;
    }
  }
  if (patch.chatStart !== undefined && patch.chatStart !== current.chatStart) {
    next.chatStart = patch.chatStart;
  }
  if (patch.chatEnd !== undefined && patch.chatEnd !== current.chatEnd) {
    next.chatEnd = patch.chatEnd;
  }
  for (const field of ["counselorName", "counselorPhone", "gaMeasurementId", "advisorGuideUrl", "mentalHealthGuideUrl"] as const) {
    if (patch[field] !== undefined && patch[field] !== current[field]) next[field] = patch[field];
  }
  if (patch.seoPages && JSON.stringify(patch.seoPages) !== JSON.stringify(readSeoPages(current.seoPages))) {
    next.seoPages = patch.seoPages;
  }
  if (patch.homeTexts && JSON.stringify(patch.homeTexts) !== JSON.stringify(readHomeTexts(current.homeTexts))) {
    next.homeTexts = patch.homeTexts;
  }
  if (patch.hiddenHomeSections && patch.hiddenHomeSections.join() !== (current.hiddenHomeSections ?? []).join()) {
    next.hiddenHomeSections = patch.hiddenHomeSections;
  }

  return next;
}

type MaintenanceSnapshot = {
  at: number;
  maintenanceEnabled: boolean;
  maintenanceMessage: string;
};

type ChatHoursSnapshot = {
  at: number;
  hours: ChatHoursSettings;
};

let maintenanceSnapshotCache: MaintenanceSnapshot | null = null;
let chatHoursSnapshotCache: ChatHoursSnapshot | null = null;
const MAINTENANCE_CACHE_MS = 5_000;

/** ล้างแคชโหมดปิดปรับปรุงและเวลาทำการแชทหลังแอดมินบันทึก */
export function invalidateSiteSettingsCache(): void {
  maintenanceSnapshotCache = null;
  chatHoursSnapshotCache = null;
}

/** ดึงแถวตั้งค่า — สร้างด้วยค่าเริ่มต้นถ้ายังไม่มี */
export async function getOrCreateSiteSettings(): Promise<SiteSettings> {
  const existing = await prisma.siteSettings.findUnique({
    where: { id: SITE_SETTINGS_ID },
  });
  if (existing) {
    return existing;
  }

  // หลายคนเปิดเว็บพร้อมกันครั้งแรกได้ จึงข้ามแถวที่คำขออื่นสร้างไปก่อน
  await prisma.siteSettings.createMany({
    data: {
      id: SITE_SETTINGS_ID,
      ...SITE_SETTINGS_DEFAULTS,
      chatDays: [...SITE_SETTINGS_DEFAULTS.chatDays],
    },
    skipDuplicates: true,
  });
  return prisma.siteSettings.findUniqueOrThrow({ where: { id: SITE_SETTINGS_ID } });
}

/** อ่านเวลาทำการแชทจากฐานข้อมูลหรือค่าเริ่มต้น พร้อมแคชระยะสั้นสำหรับหน้าห้องสนทนา */
export async function getChatHoursSnapshot(
  db: Pick<Prisma.TransactionClient, "siteSettings"> = prisma,
  options: { bypassCache?: boolean } = {}
): Promise<ChatHoursSettings> {
  const useCache = db === prisma && !options.bypassCache;
  if (useCache && chatHoursSnapshotCache && Date.now() - chatHoursSnapshotCache.at < MAINTENANCE_CACHE_MS) {
    return {
      ...chatHoursSnapshotCache.hours,
      chatDays: [...chatHoursSnapshotCache.hours.chatDays],
    };
  }

  const row = await db.siteSettings.findUnique({
    where: { id: SITE_SETTINGS_ID },
    select: { chatEnabled: true, chatDays: true, chatStart: true, chatEnd: true },
  });
  const hours: ChatHoursSettings = {
    chatEnabled: row?.chatEnabled ?? SITE_SETTINGS_DEFAULTS.chatEnabled,
    chatDays: row ? normalizeChatDays(row.chatDays) : [...SITE_SETTINGS_DEFAULTS.chatDays],
    chatStart: row?.chatStart ?? SITE_SETTINGS_DEFAULTS.chatStart,
    chatEnd: row?.chatEnd ?? SITE_SETTINGS_DEFAULTS.chatEnd,
  };
  if (useCache) {
    chatHoursSnapshotCache = { at: Date.now(), hours };
  }
  return { ...hours, chatDays: [...hours.chatDays] };
}

/** เบอร์อาจารย์ที่ปรึกษาสำหรับนักศึกษาในห้องแชท AI คืน null เมื่อยังไม่ได้ตั้ง */
export async function getCounselorContact(
  db: Pick<Prisma.TransactionClient, "siteSettings"> = prisma,
): Promise<{ name: string; phone: string } | null> {
  const row = await db.siteSettings.findUnique({
    where: { id: SITE_SETTINGS_ID }, select: { counselorName: true, counselorPhone: true },
  });
  return row?.counselorPhone ? { name: row.counselorName, phone: row.counselorPhone } : null;
}

/** อ่านเฉพาะสถานะปิดปรับปรุงสำหรับ middleware และแคชผลช่วงสั้น */
export async function getMaintenanceSnapshot(): Promise<{
  maintenanceEnabled: boolean;
  maintenanceMessage: string;
}> {
  if (
    maintenanceSnapshotCache &&
    Date.now() - maintenanceSnapshotCache.at < MAINTENANCE_CACHE_MS
  ) {
    return {
      maintenanceEnabled: maintenanceSnapshotCache.maintenanceEnabled,
      maintenanceMessage: maintenanceSnapshotCache.maintenanceMessage,
    };
  }

  const row = await prisma.siteSettings.findUnique({
    where: { id: SITE_SETTINGS_ID },
    select: { maintenanceEnabled: true, maintenanceMessage: true },
  });
  const snapshot = {
    maintenanceEnabled: row?.maintenanceEnabled ?? SITE_SETTINGS_DEFAULTS.maintenanceEnabled,
    maintenanceMessage: row?.maintenanceMessage ?? SITE_SETTINGS_DEFAULTS.maintenanceMessage,
  };
  maintenanceSnapshotCache = { at: Date.now(), ...snapshot };
  return snapshot;
}

/** ตรวจว่า path ของ request ควรข้ามโหมดปิดปรับปรุงหรือไม่ */
export function isMaintenanceExemptPath(method: string, path: string): boolean {
  const normalized = path.replace(/\/+$/, "") || "/";
  const upperMethod = method.toUpperCase();

  if (normalized === "/api/health" || normalized === "/api/health/ready" || normalized === "/health") {
    return true;
  }
  if (normalized === "/" || normalized === "/api") {
    return true;
  }
  if (normalized.startsWith("/api/auth")) {
    return true;
  }
  if (upperMethod === "GET" && normalized === "/api/site-settings/public") {
    return true;
  }
  // แอดมินต้องอ่าน/ปิดโหมดได้แม้ระบบอยู่ใน maintenance
  if (normalized.startsWith("/api/admin/system")) {
    return true;
  }

  return false;
}

/** ตัดสินใจบล็อกคำขอเมื่อเปิดโหมดปิดปรับปรุง */
export function shouldBlockForMaintenance(input: {
  maintenanceEnabled: boolean;
  isAdmin: boolean;
  method: string;
  path: string;
}): boolean {
  if (!input.maintenanceEnabled) {
    return false;
  }
  if (input.isAdmin) {
    return false;
  }
  if (isMaintenanceExemptPath(input.method, input.path)) {
    return false;
  }
  return true;
}
