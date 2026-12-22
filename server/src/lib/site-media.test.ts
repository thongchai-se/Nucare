import assert from "node:assert/strict";
import { describe, it } from "node:test";
import path from "node:path";
import { SiteMediaSlot } from "@prisma/client";
import {
  getSiteMediaArticleInlineImages,
  getSiteMediaArticlePhotoIds,
  getUnreferencedSiteMediaPhotoIds,
  persistSiteMediaArticleInlineImages,
  siteMediaArticleSchema,
} from "../validators/site-media-article";
import {
  createSiteMediaSchema,
  getSiteMediaSlotIssue,
  getSiteMediaValidationMessage,
  publicSiteMediaQuerySchema,
  updateSiteMediaSchema,
} from "../validators/site-media";
import {
  buildReorderSortAssignments,
  isLinkOnlySiteMediaPath,
  isSiteMediaSlot,
  matchesImageMagicBytes,
  parseImageDataUrl,
  parseYoutubeVideoId,
  resolveNextSortOrder,
  resolveSiteMediaFile,
  sanitizeMediaHref,
  sanitizeYoutubeWatchUrl,
  serializeSiteMediaItem,
  SITE_MEDIA_LINK_ONLY_PATH,
  SITE_MEDIA_MAX_BYTES,
  toSiteMediaPublicUrl,
} from "./site-media";

describe("คำขอสื่อสาธารณะ", () => {
  it("จัดรูปใหม่ตามหมวดและเดือน โดยรักษาชื่อเดิมและปฏิเสธทางออกนอก uploads", () => {
    const filename = "student-activity-20261208-0123456789abcdefabcd.webp";
    assert.ok(resolveSiteMediaFile(filename)?.endsWith(path.join("site-media", "student-activity", "2026", "12", filename)));
    assert.ok(resolveSiteMediaFile("legacy-01.jpg")?.endsWith(path.join("site-media", "legacy-01.jpg")));
    assert.equal(resolveSiteMediaFile("../legacy-01.jpg"), null);
    assert.equal(resolveSiteMediaFile("..\\legacy-01.jpg"), null);
    assert.equal(resolveSiteMediaFile("profile.json"), null);
  });
  it("รับคลังเต็มและตัวอย่างกิจกรรมหรือคลิปหน้าแรก", () => {
    for (const slot of ["HOME_GALLERY", "HOME_VIDEO"]) {
      assert.ok(publicSiteMediaQuerySchema.safeParse({ slot }).success);
      assert.ok(publicSiteMediaQuerySchema.safeParse({ slot, view: "home" }).success);
    }
  });

  it("ปฏิเสธตัวกรองที่ไม่รองรับและการขอรายการที่ปิดเผยแพร่", () => {
    for (const query of [{ view: "home" }, { slot: "STUDENT_ACTIVITY", view: "home" },
      { slot: "HOME_VIDEO", view: "all" }, { includeInactive: "1" }]) {
      assert.equal(publicSiteMediaQuerySchema.safeParse(query).success, false);
    }
  });
});

describe("site-media article and title validation", () => {
  const imageDataUrl = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABJRU5ErkJggg==";
  const articleContent = [
    { tag: "h2", style: { textAlign: "center" }, children: ["หัวข้อ"] },
    { tag: "p", style: { textIndent: 32, marginBottom: 16, lineHeightPx: 28 }, children: ["ขึ้นย่อหน้า", { tag: "strong", children: [" ตัวหนา"] }] },
    { tag: "ol", children: [{ tag: "li", children: ["ข้อแรก"] }] },
  ];

  it("บันทึกภาพและคลิปหน้าแรกแบบไม่มีชื่อ และคงชื่อบังคับสำหรับกิจกรรมนักศึกษา", () => {
    for (const slot of ["HOME_HERO", "HOME_GALLERY"] as const) {
      assert.equal(createSiteMediaSchema.parse({ slot, imageDataUrl }).title, "");
    }
    const video = createSiteMediaSchema.parse({
      slot: "HOME_VIDEO", title: " ", href: "https://youtu.be/dQw4w9WgXcQ",
    });
    assert.equal(video.title, "");
    assert.equal(createSiteMediaSchema.safeParse({ slot: "HOME_VIDEO" }).success, false);
    assert.equal(createSiteMediaSchema.safeParse({ slot: "STUDENT_ACTIVITY", imageDataUrl }).success, false);
    const patch = updateSiteMediaSchema.parse({ title: " " });
    assert.equal(patch.title, "");
    assert.equal(getSiteMediaSlotIssue("HOME_GALLERY", patch), null);
    assert.deepEqual(getSiteMediaSlotIssue("STUDENT_ACTIVITY", patch)?.path, ["title"]);
  });

  it("ระบุฟิลด์และสาเหตุเมื่อข้อมูลรูปที่ส่งมาสร้างรายการไม่ถูกต้อง", () => {
    const parsed = createSiteMediaSchema.safeParse({
      slot: "HOME_GALLERY",
      imageDataUrl: "invalid",
    });

    assert.equal(parsed.success, false);
    if (!parsed.success) {
      assert.match(getSiteMediaValidationMessage(parsed.error), /^รูปภาพ: /);
      assert.equal(
        getSiteMediaValidationMessage(parsed.error),
        `รูปภาพ: ${parsed.error.issues[0].message}`,
      );
    }
  });

  it("รักษาหัวข้อ การเยื้อง ตัวหนาและรายการ และลบบทความได้", () => {
    const input = createSiteMediaSchema.parse({ slot: "HOME_GALLERY", imageDataUrl, articleContent });
    assert.deepEqual(input.articleContent, articleContent);
    assert.equal(updateSiteMediaSchema.parse({ articleContent: null }).articleContent, null);
    assert.equal(updateSiteMediaSchema.parse({ isActive: true }).articleContent, undefined);
    const now = new Date();
    const item = serializeSiteMediaItem({
      id: "gallery", slot: "HOME_GALLERY", title: "", altText: "ภาพกิจกรรม", imagePath: "image.png",
      href: null, ctaLabel: null, tag: null, summary: null, articleContent, sortOrder: 0,
      isActive: true, createdAt: now, updatedAt: now,
    });
    assert.deepEqual(item.articleContent, articleContent);
    assert.equal(item.title, "");
  });

  it("แทรกรูปตามลำดับในเนื้อหาและยอมรับเฉพาะรหัสภาพที่ถูกต้อง", () => {
    const inlineArticle = [
      { tag: "p", children: ["ข้อความก่อนภาพ"] },
      { tag: "img", photoId: 7, altText: "โปสเตอร์กิจกรรม" },
      { tag: "p", children: ["ข้อความหลังภาพ"] },
      { tag: "img", photoId: 9 },
    ];

    assert.deepEqual(siteMediaArticleSchema.parse(inlineArticle), inlineArticle);
    assert.deepEqual(siteMediaArticleSchema.parse([{ tag: "img", photoId: 7 }]), [
      { tag: "img", photoId: 7 },
    ]);
    assert.deepEqual(getSiteMediaArticlePhotoIds(inlineArticle), [7, 9]);
    assert.equal(siteMediaArticleSchema.safeParse([{ tag: "img", photoId: 0 }]).success, false);
    assert.equal(siteMediaArticleSchema.safeParse([{ tag: "img", photoId: "7" }]).success, false);
  });

  it("บันทึกรูปชั่วคราวพร้อมบทความและแปลงเป็นรหัสรูปถาวร", () => {
    const pendingArticle = [
      { tag: "p", children: ["ก่อนภาพ"] },
      { tag: "img", imageDataUrl, altText: "ภาพตัวอย่าง" },
      { tag: "p", children: ["หลังภาพ"] },
    ];
    const parsed = siteMediaArticleSchema.parse(pendingArticle);

    assert.deepEqual(getSiteMediaArticleInlineImages(parsed), [imageDataUrl]);
    assert.deepEqual(
      persistSiteMediaArticleInlineImages(parsed, new Map([[imageDataUrl, 11]])),
      [
        { tag: "p", children: ["ก่อนภาพ"] },
        { tag: "img", photoId: 11, altText: "ภาพตัวอย่าง" },
        { tag: "p", children: ["หลังภาพ"] },
      ],
    );
    assert.equal(
      siteMediaArticleSchema.safeParse([
        { tag: "img", imageDataUrl: "x".repeat(1_750_001) },
        { tag: "img", imageDataUrl: "y".repeat(1_750_001) },
      ]).success,
      false,
    );
  });

  it("ระบุรูปในอัลบั้มที่ถูกนำออกจากบทความเพื่อให้ลบได้หลังบันทึก", () => {
    assert.deepEqual(
      getUnreferencedSiteMediaPhotoIds([7, 8, 9], [
        { tag: "p", children: ["เนื้อหา"] },
        { tag: "img", photoId: 7 },
        { tag: "img", photoId: 8 },
      ]),
      [9],
    );
    assert.deepEqual(getUnreferencedSiteMediaPhotoIds([7, 8], null), [7, 8]);
  });

  it("ปฏิเสธข้อมูลบทความนอกแกลเลอรี และจำกัดรูปแบบและขนาด", () => {
    assert.equal(createSiteMediaSchema.safeParse({ slot: "HOME_HERO", imageDataUrl, articleContent }).success, false);
    assert.deepEqual(getSiteMediaSlotIssue("HOME_VIDEO", { articleContent })?.path, ["articleContent"]);
    const invalidArticles = [
      [{ tag: "unknown", children: ["ข้อความ"] }],
      [{ tag: "p", style: { position: "fixed" }, children: ["ข้อความ"] }],
      [{ tag: "p", children: ["ข้อความ"], href: "/example" }],
      [" ".repeat(8)],
      ["a".repeat(50_001)],
      Array.from({ length: 2_001 }, () => "a"),
      [Array.from({ length: 17 }).reduce<unknown>((child) => ({ tag: "span", children: [child] }), "ข้อความ")],
    ];
    for (const invalid of invalidArticles) {
      assert.equal(updateSiteMediaSchema.safeParse({ articleContent: invalid }).success, false);
    }
  });
});

describe("site-media helpers", () => {
  it("SM-01 รับเฉพาะ slot ที่รองรับ รวม HOME_VIDEO", () => {
    assert.equal(isSiteMediaSlot("HOME_HERO"), true);
    assert.equal(isSiteMediaSlot("HOME_GALLERY"), true);
    assert.equal(isSiteMediaSlot("HOME_VIDEO"), true);
    assert.equal(isSiteMediaSlot("STUDENT_ACTIVITY"), true);
    assert.equal(isSiteMediaSlot("OTHER"), false);
    assert.equal(isSiteMediaSlot(""), false);
  });

  it("SM-02 ถอด data URL PNG ได้และปฏิเสธชนิดอื่น", () => {
    const png1x1 =
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
    const parsed = parseImageDataUrl(png1x1);
    assert.ok(!("error" in parsed));
    if ("error" in parsed) {
      return;
    }
    assert.equal(parsed.mime, "image/png");
    assert.equal(parsed.extension, "png");
    assert.ok(parsed.buffer.length > 0);

    const bad = parseImageDataUrl("data:image/gif;base64,AAAA");
    assert.ok("error" in bad);

    const notData = parseImageDataUrl("/home-gallery/01.jpg");
    assert.ok("error" in notData);
  });

  it("SM-03 ปฏิเสธไฟล์ใหญ่เกินลิมิต", () => {
    const huge = Buffer.alloc(SITE_MEDIA_MAX_BYTES + 1, 1).toString("base64");
    const parsed = parseImageDataUrl(`data:image/jpeg;base64,${huge}`);
    assert.ok("error" in parsed);
  });

  it("SM-03b ปฏิเสธเมื่อ magic bytes ไม่ตรง MIME", () => {
    const fakeJpeg = Buffer.from("not-a-jpeg-file!!!!").toString("base64");
    const parsed = parseImageDataUrl(`data:image/jpeg;base64,${fakeJpeg}`);
    assert.ok("error" in parsed);
    assert.equal(matchesImageMagicBytes("image/png", Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), true);
  });

  it("SM-04 สร้าง URL สาธารณะจากชื่อไฟล์เท่านั้น", () => {
    assert.equal(
      toSiteMediaPublicUrl("abc123.png"),
      "/api/uploads/site-media/abc123.png"
    );
    assert.equal(
      toSiteMediaPublicUrl("../etc/passwd"),
      "/api/uploads/site-media/passwd"
    );
    assert.equal(SiteMediaSlot.HOME_HERO, "HOME_HERO");
  });

  it("SM-05 รับเฉพาะลิงก์ path ในแอปหรือ http(s)", () => {
    assert.equal(sanitizeMediaHref("/student/advisor"), "/student/advisor");
    assert.equal(
      sanitizeMediaHref("https://nurse.kku.ac.th/news"),
      "https://nurse.kku.ac.th/news"
    );
    assert.equal(sanitizeMediaHref("javascript:alert(1)"), null);
    assert.equal(sanitizeMediaHref("//evil.example"), null);
    assert.equal(sanitizeMediaHref(""), null);
    assert.equal(sanitizeMediaHref(null), null);
  });

  it("SM-06 แปลงลิงก์ YouTube เป็นรหัสวิดีโอและ URL มาตรฐาน", () => {
    assert.equal(parseYoutubeVideoId("https://www.youtube.com/watch?v=dQw4w9WgXcQ"), "dQw4w9WgXcQ");
    assert.equal(parseYoutubeVideoId("https://youtu.be/dQw4w9WgXcQ"), "dQw4w9WgXcQ");
    assert.equal(parseYoutubeVideoId("https://www.youtube.com/embed/dQw4w9WgXcQ"), "dQw4w9WgXcQ");
    assert.equal(parseYoutubeVideoId("https://www.youtube.com/shorts/dQw4w9WgXcQ"), "dQw4w9WgXcQ");
    assert.equal(parseYoutubeVideoId("https://example.com/watch?v=dQw4w9WgXcQ"), null);
    assert.equal(
      sanitizeYoutubeWatchUrl("https://youtu.be/dQw4w9WgXcQ?t=10"),
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ"
    );
    assert.equal(sanitizeYoutubeWatchUrl("https://vimeo.com/123"), null);
    assert.equal(isLinkOnlySiteMediaPath(SITE_MEDIA_LINK_ONLY_PATH), true);
    assert.equal(isLinkOnlySiteMediaPath("abc.png"), false);
  });

  it("SM-07 ลำดับถัดไปและแผน reorder เบา", () => {
    assert.equal(resolveNextSortOrder(null), 0);
    assert.equal(resolveNextSortOrder(undefined), 0);
    assert.equal(resolveNextSortOrder(0), 1);
    assert.equal(resolveNextSortOrder(4), 5);
    assert.deepEqual(buildReorderSortAssignments(["a", "b", "c"]), [
      { id: "a", sortOrder: 0 },
      { id: "b", sortOrder: 1 },
      { id: "c", sortOrder: 2 },
    ]);
    assert.deepEqual(buildReorderSortAssignments(["a", "b", "c"], true), [
      { id: "a", sortOrder: 3 },
      { id: "b", sortOrder: 2 },
      { id: "c", sortOrder: 1 },
    ]);
  });
});
