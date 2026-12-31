import assert from "node:assert/strict";
import { test } from "node:test";
import { analyticsCookieNames, hasAnalyticsConsent, isAnalyticsPath } from "./analytics-consent";
import { publicPageMetadata, resolveSeoPage } from "./seo-pages";

test("analytics needs an explicit yes", () => {
  assert.equal(hasAnalyticsConsent('{"necessary":true,"analytics":true}'), true);
  for (const value of [null, "", "broken", "null", "{}", '{"analytics":"true"}', '{"analytics":false}']) {
    assert.equal(hasAnalyticsConsent(value), false);
  }
});

test("pages behind login are never measured", () => {
  for (const path of ["/", "/activities", "/videos"]) assert.equal(isAnalyticsPath(path), true);
  for (const path of ["/login", "/student", "/student/profile", "/admin", "/activities/1"]) assert.equal(isAnalyticsPath(path), false);
});

test("withdrawing removes only Google Analytics cookies", () => {
  assert.deepEqual(analyticsCookieNames("_ga=1; _ga_ABC=2; session=3; _gallery=4"), ["_ga", "_ga_ABC"]);
});

test("empty SEO fields and an unreachable API fall back to the page defaults", async (t) => {
  assert.equal(resolveSeoPage("/videos", { "/videos": { title: "ใหม่", description: " " } }).title, "ใหม่");
  assert.match(resolveSeoPage("/videos", { "/videos": { title: "ใหม่", description: " " } }).description, /วิดีโอ/);
  const previous = process.env.NUCARE_API_PROXY_URL;
  t.after(() => { if (previous === undefined) delete process.env.NUCARE_API_PROXY_URL; else process.env.NUCARE_API_PROXY_URL = previous; });
  process.env.NUCARE_API_PROXY_URL = "http://api.invalid/";
  t.mock.method(globalThis, "fetch", async () => { throw new Error("offline"); });
  assert.deepEqual((await publicPageMetadata("/videos")).title, { absolute: "คลังวิดีโอ | NUCARE" });
  t.mock.method(globalThis, "fetch", async () => Response.json({ seoPages: { "/videos": { title: "วิดีโอคณะ", description: "" } } }));
  assert.deepEqual((await publicPageMetadata("/videos")).title, { absolute: "วิดีโอคณะ" });
});
