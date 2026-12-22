import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { join } from "node:path";
import { after, before, test } from "node:test";

// Run with node --test against Next dev. NUCARE_PLAYWRIGHT_CORE can point to Playwright's index.js.
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.NUCARE_PLAYWRIGHT_CORE || "playwright-core");
const origin = process.env.NUCARE_UI_ORIGIN || "http://127.0.0.1:3017";
const consentKey = "nucare_cookie_consent_v1";
const preferencesKey = "nucare_cookie_preferences_v1";
const imageUrl = "/home-media/assessment-watercolor.webp";
const activityTitle = "กิจกรรมดูแลใจสำหรับนักศึกษา";
const videoTitle = "รู้จัก NUCare";

function media(id, title, href = null) {
  return {
    id, title, href, imageUrl, altText: title, tag: null,
    createdAt: "2026-10-12T08:00:00.000Z",
  };
}

const itemsBySlot = {
  HOME_HERO: [media("hero-1", "ภาพประชาสัมพันธ์"), media("hero-2", "ภาพกิจกรรม")],
  HOME_GALLERY: [media("activity-1", activityTitle)],
  HOME_VIDEO: [media("video-1", videoTitle, "https://www.youtube.com/watch?v=dQw4w9WgXcQ")],
};

let browser;
before(async () => {
  browser = await chromium.launch({ executablePath: process.env.NUCARE_BROWSER_PATH });
});
after(async () => { await browser?.close(); });

async function openLanding(t, { width, height, path = "/" }) {
  const page = await browser.newPage({ viewport: { width, height }, reducedMotion: "reduce" });
  t.after(() => page.close());
  await page.route("**/api/**", async (route) => {
    const { pathname, searchParams } = new URL(route.request().url());
    const json = pathname === "/api/site-media"
      ? { items: itemsBySlot[searchParams.get("slot")] || [] }
      : pathname === "/api/auth/session"
        ? { user: null }
        : pathname === "/api/site-settings/public"
          ? { studentAiChatEnabled: true, announcement: null }
          : { items: [], photos: [] };
    await route.fulfill({ json });
  });
  await page.route(/^https:\/\/(?:i\.ytimg\.com|www\.youtube-nocookie\.com)\//, (route) => route.fulfill({ body: "" }));
  await page.goto(new URL(path, origin).href, { waitUntil: "domcontentloaded" });
  await page.getByRole("region", { name: /เว็บไซต์นี้ใช้คุกกี้/ }).waitFor();
  return page;
}

async function hasKeyboardOutline(locator) {
  const outline = await locator.evaluate((element) => {
    const { outlineStyle, outlineWidth } = getComputedStyle(element);
    return element.matches(":focus-visible") && outlineStyle !== "none" && parseFloat(outlineWidth) >= 2;
  });
  assert.ok(outline, "The focused control should have a visible keyboard outline");
}

for (const viewport of [{ width: 375, height: 812 }, { width: 1440, height: 900 }]) {
  test(`hotline and footer at ${viewport.width}px`, async (t) => {
    const page = await openLanding(t, viewport);
    const header = page.getByRole("navigation", { name: "เมนูหลัก" });
    const hotline = header.getByRole("link", { name: "สายด่วน 1323" });
    await hotline.waitFor();
    assert.equal(await hotline.getAttribute("href"), "tel:1323");
    assert.equal(await hotline.innerText(), viewport.width === 375 ? "" : "สายด่วน 1323");

    if (process.env.NUCARE_UI_SCREENSHOTS) {
      await page.screenshot({ path: join(process.env.NUCARE_UI_SCREENSHOTS, `landing-${viewport.width}.png`) });
    }

    await page.locator("#emergency").getByRole("link", { name: /สายด่วนสุขภาพจิต 1323/ }).waitFor();
    await page.getByRole("contentinfo").getByRole("heading", { name: "ติดต่อเรา" }).waitFor();
  });
}

test("activity cards provide one keyboard link, restore focus and support direct URLs", async (t) => {
  const page = await openLanding(t, { width: 1440, height: 900 });
  const activity = page.getByRole("link", { name: `ดูรายละเอียดกิจกรรม ${activityTitle}` });
  const hash = await activity.getAttribute("href");
  assert.equal(await activity.locator("a, button").count(), 0);
  assert.equal(await activity.getByText(activityTitle).evaluate((element) => getComputedStyle(element).textAlign), "left");
  assert.equal(await activity.getByText("อ่านต่อ").evaluate((element) => getComputedStyle(element).textDecorationLine), "none");
  await activity.focus();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Shift+Tab");
  await hasKeyboardOutline(activity);
  await activity.press("Enter");
  const dialog = page.getByRole("dialog", { name: activityTitle });
  await dialog.waitFor();
  assert.equal(new URL(page.url()).hash, hash);
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  assert.equal(new URL(page.url()).hash, "");
  await hasKeyboardOutline(activity);
  await activity.press("Enter");
  await dialog.waitFor();
  await page.goBack();
  await dialog.waitFor({ state: "hidden" });
  await page.goto(new URL(`/${hash}`, origin).href);
  await dialog.waitFor();
});

test("featured video explains its purpose and plays with the keyboard", async (t) => {
  const page = await openLanding(t, { width: 375, height: 812 });
  const video = page.getByRole("region", { name: "วิดีโอแนะนำ" });
  await video.getByText("คลิปประชาสัมพันธ์สำหรับนักศึกษาพยาบาล").waitFor();
  assert.equal(await video.locator('img[src*="student-cat-watercolor"]').getAttribute("alt"), "");
  await video.getByRole("button", { name: `เล่นวิดีโอ ${videoTitle}` }).press("Enter");
  const player = video.locator(`iframe[title="${videoTitle}"]`);
  await player.waitFor();
  assert.ok(await player.evaluate((element) => element === document.activeElement));
});

for (const choice of ["accepted_all", "necessary_only", "customized"]) {
  test(`375px cookie banner stays compact and saves ${choice}`, async (t) => {
    const page = await openLanding(t, { width: 375, height: 812 });
    const banner = page.getByRole("region", { name: "เว็บไซต์นี้ใช้คุกกี้" });
    const [bounds, accept, necessary, settings] = await Promise.all([
      banner.boundingBox(),
      banner.getByRole("button", { name: "ยอมรับทั้งหมด" }).boundingBox(),
      banner.getByRole("button", { name: "ยอมรับเฉพาะจำเป็น" }).boundingBox(),
      banner.getByRole("button", { name: "ตั้งค่าคุกกี้" }).boundingBox(),
    ]);
    assert.ok(bounds.height < 120, `Cookie banner was ${bounds.height}px high`);
    assert.equal(accept.y, necessary.y);
    assert.equal(accept.y, settings.y);
    const privacy = banner.getByRole("link", { name: "นโยบายความเป็นส่วนตัว" });
    const title = banner.getByRole("heading", { name: "เว็บไซต์นี้ใช้คุกกี้" });
    assert.ok(Math.abs((await privacy.boundingBox()).y - (await title.boundingBox()).y) <= 2);
    assert.match(await privacy.getAttribute("href"), /^https:\/\//);

    if (choice === "customized") {
      const openSettings = banner.getByRole("button", { name: "ตั้งค่าคุกกี้" });
      const dialog = page.getByRole("dialog", { name: "ตั้งค่าความเป็นส่วนตัว" });
      await openSettings.press("Enter");
      await dialog.waitFor();
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "hidden" });
      assert.ok(await openSettings.evaluate((element) => element === document.activeElement));
      await openSettings.press("Enter");
      const analytics = dialog.getByRole("checkbox", { name: "คุกกี้เพื่อการวิเคราะห์" });
      await analytics.press("Space");
      assert.equal(await analytics.isChecked(), false);
      await dialog.getByRole("button", { name: "บันทึกการตั้งค่า" }).press("Enter");
    } else {
      await banner.getByRole("button", {
        name: choice === "accepted_all" ? "ยอมรับทั้งหมด" : "ยอมรับเฉพาะจำเป็น",
      }).press("Enter");
    }
    await banner.waitFor({ state: "hidden" });
    assert.equal(await page.evaluate((key) => JSON.parse(localStorage.getItem(key)).status, consentKey), choice);
    assert.equal(await page.evaluate((key) => JSON.parse(localStorage.getItem(key)).analytics, preferencesKey), choice === "accepted_all");
    await page.reload({ waitUntil: "load" });
    assert.equal(await banner.isVisible(), false);
  });
}
