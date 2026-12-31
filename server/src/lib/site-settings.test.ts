import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { RiskLevel, type Prisma, type SiteSettings } from "@prisma/client";
import { prisma } from "./prisma";
import {
  SITE_SETTINGS_DEFAULTS,
  buildSiteSettingsUpdateData,
  deriveFacultyEnglishFullName,
  evaluateChatHours,
  getMaintenanceSnapshot,
  invalidateSiteSettingsCache,
  isMaintenanceExemptPath,
  shouldBlockForMaintenance,
  toAdminSiteSettingsDto,
  toPublicSiteSettingsDto,
} from "./site-settings";
import { isSurveySupportRecommended } from "./survey-scoring";
import {
  chatHoursSettingsSchema,
  patchSiteSettingsSchema,
  validateMergedChatHours,
} from "../validators/site-settings";

const sampleRow = (overrides: Partial<SiteSettings> = {}): SiteSettings =>
  ({
    id: "default",
    maintenanceEnabled: false,
    maintenanceMessage: "",
    facultyNameTh: SITE_SETTINGS_DEFAULTS.facultyNameTh,
    universityNameTh: SITE_SETTINGS_DEFAULTS.universityNameTh,
    facultyEnglishBanner: SITE_SETTINGS_DEFAULTS.facultyEnglishBanner,
    contactAddress: SITE_SETTINGS_DEFAULTS.contactAddress,
    contactPhoneDisplay: SITE_SETTINGS_DEFAULTS.contactPhoneDisplay,
    contactPhoneTel: SITE_SETTINGS_DEFAULTS.contactPhoneTel,
    contactFaxDisplay: SITE_SETTINGS_DEFAULTS.contactFaxDisplay,
    contactOfficeHoursLabel: SITE_SETTINGS_DEFAULTS.contactOfficeHoursLabel,
    contactOfficeHours: SITE_SETTINGS_DEFAULTS.contactOfficeHours,
    chatEnabled: SITE_SETTINGS_DEFAULTS.chatEnabled,
    chatDays: [...SITE_SETTINGS_DEFAULTS.chatDays],
    chatStart: SITE_SETTINGS_DEFAULTS.chatStart,
    chatEnd: SITE_SETTINGS_DEFAULTS.chatEnd,
    updatedByUserId: null,
    createdAt: new Date("2026-11-21T00:00:00.000Z"),
    updatedAt: new Date("2026-11-21T00:00:00.000Z"),
    ...overrides,
  }) as SiteSettings;

describe("site-settings", () => {
  it("อ่านเฉพาะคอลัมน์โหมดปิดปรับปรุงและโหลดค่าใหม่เมื่อล้างแคช", async (context) => {
    invalidateSiteSettingsCache();
    const delegate = prisma.siteSettings;
    const original = delegate.findUnique;
    context.after(() => {
      Object.defineProperty(delegate, "findUnique", { value: original });
      invalidateSiteSettingsCache();
    });
    const maintenance = { maintenanceEnabled: true, maintenanceMessage: "ปิดปรับปรุง" };
    let row: typeof maintenance | null = null;
    const find = context.mock.fn(async (_args: Prisma.SiteSettingsFindUniqueArgs) => row);
    Object.defineProperty(delegate, "findUnique", { value: find, configurable: true, writable: true });

    assert.deepEqual(await getMaintenanceSnapshot(), { maintenanceEnabled: false, maintenanceMessage: "" });
    row = maintenance;
    assert.deepEqual(await getMaintenanceSnapshot(), { maintenanceEnabled: false, maintenanceMessage: "" });
    assert.equal(find.mock.callCount(), 1);

    invalidateSiteSettingsCache();
    assert.deepEqual(await getMaintenanceSnapshot(), maintenance);
    assert.equal(find.mock.callCount(), 2);
    assert.deepEqual(find.mock.calls[1].arguments[0], {
      where: { id: "default" },
      select: { maintenanceEnabled: true, maintenanceMessage: true },
    });
  });

  it("SS-01 แปลงแบนเนอร์อังกฤษเป็นชื่อเต็มแบบ Title Case", () => {
    assert.equal(
      deriveFacultyEnglishFullName("FACULTY OF NURSING, KHON KAEN UNIVERSITY"),
      "Faculty Of Nursing, Khon Kaen University"
    );
  });

  it("SS-02 public DTO ไม่มี secrets และมี maintenance พร้อมเวลาทำการแชท", () => {
    const dto = toPublicSiteSettingsDto(
      sampleRow({
        maintenanceEnabled: true,
        maintenanceMessage: "ปิดปรับปรุง",
        chatDays: [5, 1, 3],
      })
    );
    assert.equal(dto.maintenanceEnabled, true);
    assert.equal(dto.maintenanceMessage, "ปิดปรับปรุง");
    assert.equal(dto.facultyNameTh, SITE_SETTINGS_DEFAULTS.facultyNameTh);
    assert.equal(dto.chatEnabled, true);
    assert.deepEqual(dto.chatDays, [1, 3, 5]);
    assert.equal(dto.chatStart, "08:30");
    assert.equal(dto.chatEnd, "16:30");
    assert.equal(typeof dto.updatedAt, "string");
    assert.equal("updatedByUserId" in dto, false);
  });

  it("SS-03 buildSiteSettingsUpdateData คืนเฉพาะฟิลด์ที่เปลี่ยน", () => {
    const current = sampleRow();
    const patch = buildSiteSettingsUpdateData(current, {
      maintenanceEnabled: true,
      facultyNameTh: current.facultyNameTh,
      contactPhoneTel: "043111111",
      chatDays: [5, 4, 3, 2, 1],
      chatStart: "09:00",
    });
    assert.deepEqual(patch, {
      maintenanceEnabled: true,
      contactPhoneTel: "043111111",
      chatStart: "09:00",
    });
  });

  it("SS-04 maintenance exempt paths", () => {
    assert.equal(isMaintenanceExemptPath("GET", "/api/health"), true);
    assert.equal(isMaintenanceExemptPath("GET", "/api/health/ready"), true);
    assert.equal(isMaintenanceExemptPath("POST", "/api/auth/login"), true);
    assert.equal(isMaintenanceExemptPath("GET", "/api/site-settings/public"), true);
    assert.equal(isMaintenanceExemptPath("PATCH", "/api/admin/system/settings"), true);
    assert.equal(isMaintenanceExemptPath("GET", "/api/admin/external-directory/status"), false);
    assert.equal(isMaintenanceExemptPath("GET", "/api/student/dashboard"), false);
  });

  it("SS-05 shouldBlockForMaintenance — แอดมินและ exempt ไม่ถูกบล็อก", () => {
    assert.equal(
      shouldBlockForMaintenance({
        maintenanceEnabled: true,
        isAdmin: true,
        method: "GET",
        path: "/api/student/dashboard",
      }),
      false
    );
    assert.equal(
      shouldBlockForMaintenance({
        maintenanceEnabled: true,
        isAdmin: false,
        method: "GET",
        path: "/api/health",
      }),
      false
    );
    assert.equal(
      shouldBlockForMaintenance({
        maintenanceEnabled: true,
        isAdmin: false,
        method: "GET",
        path: "/api/advisor/students",
      }),
      true
    );
    assert.equal(
      shouldBlockForMaintenance({
        maintenanceEnabled: false,
        isAdmin: false,
        method: "GET",
        path: "/api/advisor/students",
      }),
      false
    );
  });

  it("SS-07 Zod ปฏิเสธฟิลด์แปลก เบอร์โทรไม่ถูกต้อง และเวลาทำการแชทที่ไม่ถูกต้อง", () => {
    assert.equal(patchSiteSettingsSchema.safeParse({ unknown: true }).success, false);
    assert.equal(patchSiteSettingsSchema.safeParse({ contactPhoneTel: "abc" }).success, false);

    assert.equal(
      patchSiteSettingsSchema.safeParse({ chatStart: "16:30", chatEnd: "08:30" }).success,
      false
    );
    assert.equal(
      patchSiteSettingsSchema.safeParse({ chatStart: "08:30", chatEnd: "08:30" }).success,
      false
    );
    assert.equal(
      patchSiteSettingsSchema.safeParse({ chatEnabled: true, chatDays: [] }).success,
      false
    );
    assert.equal(patchSiteSettingsSchema.safeParse({ chatDays: [0] }).success, false);
    assert.equal(patchSiteSettingsSchema.safeParse({ chatDays: [8] }).success, false);
    assert.equal(patchSiteSettingsSchema.safeParse({ chatDays: [1, 1] }).success, false);
    assert.equal(patchSiteSettingsSchema.safeParse({ chatStart: "8:30" }).success, false);
    assert.equal(patchSiteSettingsSchema.safeParse({ chatEnd: "24:00" }).success, false);

    assert.equal(
      chatHoursSettingsSchema.safeParse({
        chatEnabled: false,
        chatDays: [],
        chatStart: "08:30",
        chatEnd: "16:30",
      }).success,
      true
    );
    assert.equal(
      validateMergedChatHours(sampleRow(), { chatDays: [] }).success,
      false
    );
    assert.equal(
      validateMergedChatHours(sampleRow(), { chatStart: "17:00" }).success,
      false
    );

    const ok = patchSiteSettingsSchema.safeParse({
      maintenanceEnabled: true,
      maintenanceMessage: "ปิดชั่วคราว",
      contactPhoneTel: "043-202-407",
      chatEnabled: true,
      chatDays: [1, 2, 3, 4, 5],
      chatStart: "08:30",
      chatEnd: "16:30",
    });
    assert.equal(ok.success, true);
  });

  it("SS-09 ค่า SEO, Google Analytics และเบอร์อาจารย์ตรวจรูปแบบ และเบอร์อาจารย์ไม่ออกสู่สาธารณะ", () => {
    const seoPages = {
      "/": { title: "หน้าแรก", description: "" }, "/activities": { title: "", description: "" }, "/videos": { title: "", description: "" },
    };
    const parsed = patchSiteSettingsSchema.parse({ gaMeasurementId: " g-abc1234 ", counselorPhone: "043-202-407", counselorName: "อ.ตัวอย่าง", seoPages });
    assert.equal(parsed.gaMeasurementId, "G-ABC1234");
    for (const empty of [{ gaMeasurementId: "" }, { counselorPhone: "" }]) assert.equal(patchSiteSettingsSchema.safeParse(empty).success, true);
    for (const bad of [
      { gaMeasurementId: "UA-1234" }, { gaMeasurementId: "G-1'</script>" }, { counselorPhone: "12345" }, { counselorPhone: "ไม่มี" },
      { seoPages: { "/": { title: "x", description: "" } } }, { seoPages: { ...seoPages, "/admin": { title: "x", description: "" } } },
      { seoPages: { ...seoPages, "/": { title: "x".repeat(71), description: "" } } },
    ]) assert.equal(patchSiteSettingsSchema.safeParse(bad).success, false);

    const row = sampleRow({ gaMeasurementId: "G-ABC1234", counselorPhone: "043202407", counselorName: "อ.ตัวอย่าง", seoPages });
    const publicDto = toPublicSiteSettingsDto(row);
    assert.equal("counselorPhone" in publicDto || "counselorName" in publicDto, false);
    assert.equal(publicDto.gaMeasurementId, "G-ABC1234");
    assert.equal(publicDto.seoPages["/"].title, "หน้าแรก");
    assert.equal(toAdminSiteSettingsDto(row).counselorPhone, "043202407");
    assert.equal(toPublicSiteSettingsDto(sampleRow({ seoPages: { "/": "broken" } })).seoPages["/"].title, "");
    // ค่าที่บันทึกก่อนมีหน้าหลักสูตร ต้องอ่านได้และไม่นับว่าเปลี่ยน
    const complete = parsed.seoPages!;
    assert.deepEqual(complete["/course"], { title: "", description: "" });
    assert.deepEqual(buildSiteSettingsUpdateData(row, { seoPages: complete, gaMeasurementId: "G-ABC1234" }), {});
    const renamed = { ...complete, "/": { title: "ใหม่", description: "" } };
    assert.deepEqual(buildSiteSettingsUpdateData(row, { gaMeasurementId: "", seoPages: renamed }), { gaMeasurementId: "", seoPages: renamed });
  });

  it("SS-11 ข้อความหน้าแรกรับเฉพาะช่องที่กำหนด ค่าเสียหายใช้ข้อความเริ่มต้น และบันทึกเฉพาะเมื่อเปลี่ยน", () => {
    const homeTexts = { heading: "วันนี้เป็นอย่างไร", assessmentTitle: "", assessmentDescription: "", supportHeading: "" };
    const empty = { ...homeTexts, heading: "" };
    for (const invalid of [{ ...homeTexts, html: "x" }, { ...homeTexts, heading: "x".repeat(81) }, { heading: "ขาดช่องอื่น" }]) {
      assert.equal(patchSiteSettingsSchema.safeParse({ homeTexts: invalid }).success, false);
    }
    const row = sampleRow({ homeTexts });
    assert.deepEqual(toPublicSiteSettingsDto(row).homeTexts, homeTexts);
    assert.deepEqual(toPublicSiteSettingsDto(sampleRow({ homeTexts: "broken" })).homeTexts, empty);
    assert.deepEqual(buildSiteSettingsUpdateData(row, { homeTexts }), {});
    assert.deepEqual(buildSiteSettingsUpdateData(row, { homeTexts: empty }), { homeTexts: empty });
  });

  it("SS-10 วิดีโอสอนใช้งานรับเฉพาะ HTTPS และปิดได้เฉพาะส่วนของหน้าแรกที่กำหนด", () => {
    const parsed = patchSiteSettingsSchema.parse({ advisorGuideUrl: " https://video.example/a ", mentalHealthGuideUrl: "", hiddenHomeSections: ["support", "banner", "banner"] });
    assert.deepEqual(parsed, { advisorGuideUrl: "https://video.example/a", mentalHealthGuideUrl: "", hiddenHomeSections: ["banner", "support"] });
    for (const invalid of [
      { advisorGuideUrl: "http://video.example" }, { advisorGuideUrl: "javascript:alert(1)" }, { mentalHealthGuideUrl: "https://u:p@video.example" },
      { hiddenHomeSections: ["emergency"] },
    ]) assert.equal(patchSiteSettingsSchema.safeParse(invalid).success, false, JSON.stringify(invalid));
    const row = sampleRow({ advisorGuideUrl: "https://video.example/a", hiddenHomeSections: ["support", "unknown"] });
    assert.deepEqual(toPublicSiteSettingsDto(row).hiddenHomeSections, ["support"]);
    assert.deepEqual(buildSiteSettingsUpdateData(row, { advisorGuideUrl: "" }), { advisorGuideUrl: "" });
    assert.deepEqual(buildSiteSettingsUpdateData(row, { advisorGuideUrl: "https://video.example/a" }), {});
  });

  it("SS-08 evaluateChatHours คำนวณเวลาเปิด-ปิด ขอบนาที วันหยุดสุดสัปดาห์ และเวลาเปิดถัดไปตาม Asia/Bangkok", () => {
    const weekdayHours = {
      chatEnabled: true,
      chatDays: [1, 2, 3, 4, 5],
      chatStart: "08:30",
      chatEnd: "16:30",
    };

    // วันจันทร์ 08:29:59 ตามเวลาไทย (01:29:59 UTC) — ยังไม่เปิด เปิดวันนี้ 08:30
    assert.deepEqual(evaluateChatHours(weekdayHours, new Date("2026-12-21T01:29:59.000Z")), {
      open: false,
      nextOpensAt: "2026-12-21T08:30:00+07:00",
    });

    // วันจันทร์ 08:30:00 พอดี — เปิดทำการ
    assert.deepEqual(evaluateChatHours(weekdayHours, new Date("2026-12-21T01:30:00.000Z")), {
      open: true,
      nextOpensAt: null,
    });

    // วันจันทร์ 16:29:59.999 — นาทีสุดท้ายก่อนปิด ยังเปิดอยู่
    assert.deepEqual(evaluateChatHours(weekdayHours, new Date("2026-12-21T09:29:59.999Z")), {
      open: true,
      nextOpensAt: null,
    });

    // วันจันทร์ 16:30:00 พอดี — ปิดแล้ว เปิดวันอังคาร 08:30
    assert.deepEqual(evaluateChatHours(weekdayHours, new Date("2026-12-21T09:30:00.000Z")), {
      open: false,
      nextOpensAt: "2026-12-22T08:30:00+07:00",
    });

    // วันศุกร์หลังปิดทำการ (16:30+07:00) — ข้ามเสาร์-อาทิตย์ไปเปิดวันจันทร์ 08:30
    assert.deepEqual(evaluateChatHours(weekdayHours, new Date("2026-12-18T09:30:00.000Z")), {
      open: false,
      nextOpensAt: "2026-12-21T08:30:00+07:00",
    });

    // วันศุกร์ 18:00 UTC = วันเสาร์ 01:00 เวลาไทย — ถือเป็นวันเสาร์ตามเขตเวลากรุงเทพฯ
    assert.deepEqual(evaluateChatHours(weekdayHours, new Date("2026-12-18T18:00:00.000Z")), {
      open: false,
      nextOpensAt: "2026-12-21T08:30:00+07:00",
    });

    // วันอาทิตย์ 12:00 เวลาไทย — ปิดและเปิดวันจันทร์ 08:30
    assert.deepEqual(evaluateChatHours(weekdayHours, new Date("2026-12-20T05:00:00.000Z")), {
      open: false,
      nextOpensAt: "2026-12-21T08:30:00+07:00",
    });

    // ข้ามสิ้นปี พฤหัสบดี 31 ธ.ค. หลังปิดทำการ -> ศุกร์ 1 ม.ค. 08:30
    assert.deepEqual(evaluateChatHours(weekdayHours, new Date("2026-12-31T10:00:00.000Z")), {
      open: false,
      nextOpensAt: "2027-01-01T08:30:00+07:00",
    });

    // ปิดบริการแชทจากแอดมิน -> open=false และไม่มี nextOpensAt
    assert.deepEqual(
      evaluateChatHours({ ...weekdayHours, chatEnabled: false }, new Date("2026-12-21T03:00:00.000Z")),
      { open: false, nextOpensAt: null }
    );
  });

  it("SS-09 isSurveySupportRecommended คืน true เฉพาะความเสี่ยงระดับ HIGH", () => {
    assert.equal(isSurveySupportRecommended(RiskLevel.HIGH), true);
    assert.equal(isSurveySupportRecommended(RiskLevel.MEDIUM), false);
    assert.equal(isSurveySupportRecommended(RiskLevel.NORMAL), false);
    assert.equal(isSurveySupportRecommended(null), false);
  });
});
