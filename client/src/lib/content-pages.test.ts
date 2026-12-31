import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { contentPageHref, contentPageSchema, emptyContentPage, parseContentBody, splitLinks } from "./content-pages";
import { resolveHomeTexts } from "./site-settings";

describe("content pages", () => {
  it("builds readable links for each kind", () => {
    assert.equal(contentPageHref({ kind: "COURSE", slug: "nursing-specialty-4m" }), "/course/nursing-specialty-4m");
    assert.equal(contentPageHref({ kind: "PAGE", slug: "about" }), "/pages/about");
  });

  it("accepts only simple slugs and needs a title and body", () => {
    const draft = { ...emptyContentPage(), title: "หลักสูตร", slug: "nursing-4", body: "เนื้อหา" };
    assert.equal(contentPageSchema.safeParse(draft).success, true);
    for (const slug of ["", "a", "ไทย", "a b", "-a", "a--b", "../x", "a/b"]) assert.equal(contentPageSchema.safeParse({ ...draft, slug }).success, false, slug);
    assert.equal(contentPageSchema.safeParse({ ...draft, title: " " }).success, false);
    assert.equal(contentPageSchema.safeParse({ ...draft, body: "" }).success, false);
  });

  it("turns typed text into headings, lists and paragraphs without reading HTML", () => {
    assert.deepEqual(parseContentBody("## หัวข้อ\r\nบรรทัดหนึ่ง\nบรรทัดสอง\n\n- ก\n- ข\n\n<b>x</b>"), [
      { type: "heading", text: "หัวข้อ" },
      { type: "paragraph", text: "บรรทัดหนึ่ง\nบรรทัดสอง" },
      { type: "list", items: ["ก", "ข"] },
      { type: "paragraph", text: "<b>x</b>" },
    ]);
    assert.deepEqual(parseContentBody("  \n "), []);
  });

  it("links only https addresses and leaves trailing punctuation out", () => {
    assert.deepEqual(splitLinks("ดู https://nu.kku.ac.th/a. ครับ"), [
      { text: "ดู " }, { text: "https://nu.kku.ac.th/a", href: "https://nu.kku.ac.th/a" }, { text: ". ครับ" },
    ]);
    assert.deepEqual(splitLinks("javascript:alert(1) http://x.test"), [{ text: "javascript:alert(1) http://x.test" }]);
  });

  it("uses the default home text when a field is empty", () => {
    const texts = resolveHomeTexts({ heading: "สวัสดี", supportHeading: " " });
    assert.equal(texts.heading, "สวัสดี");
    assert.equal(texts.supportHeading, "อยากคุยเรื่องที่กังวล?");
  });
});
