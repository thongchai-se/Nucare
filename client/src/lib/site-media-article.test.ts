import assert from "node:assert/strict";
import { test } from "node:test";
import {
  appendUnlinkedPhotoImages,
  getSiteMediaArticlePhotoIds,
  readSiteMediaArticle,
  validatePendingArticlePhotos,
  type SiteMediaArticle,
} from "./site-media-article";

test("ตรวจรูปที่จะเพิ่มทั้งชุดโดยนับเฉพาะข้อมูลใหม่ที่ต้องส่งตอนบันทึก", () => {
  const file = { name: "activity.png", type: "image/png", size: 2 * 1024 * 1024 };
  assert.equal(validatePendingArticlePhotos(0, [file]), null);
  assert.match(validatePendingArticlePhotos(0, [file, file]) ?? "", /รวมกัน/);
  assert.match(validatePendingArticlePhotos(1_000_000, [file]) ?? "", /รวมกัน/);
  assert.match(validatePendingArticlePhotos(0, [{ ...file, size: 0 }]) ?? "", /ไฟล์ว่าง/);
  assert.match(validatePendingArticlePhotos(0, [{ ...file, type: "image/gif" }]) ?? "", /JPEG/);
});

test("เติมรูปอัลบั้มเดิมในบทความโดยไม่ซ้ำรูปที่มีอยู่แล้ว", () => {
  const article: SiteMediaArticle = [
    { tag: "p", children: ["เนื้อหาเดิม"] },
    { tag: "img", photoId: 7 },
  ];

  assert.deepEqual(appendUnlinkedPhotoImages(article, [
    { id: 7, caption: "รูปที่มีอยู่แล้ว" },
    { id: 8, caption: "ภาพกิจกรรม" },
    { id: 9, caption: "" },
    { id: 8, caption: "รูปซ้ำจาก API" },
  ]), [
    { tag: "p", children: ["เนื้อหาเดิม"] },
    { tag: "img", photoId: 7 },
    { tag: "img", photoId: 8, altText: "ภาพกิจกรรม" },
    { tag: "img", photoId: 9 },
  ]);
  assert.equal(appendUnlinkedPhotoImages(null, []), null);
});

test("คืนรหัสรูปบทความตามลำดับที่แสดงและไม่ซ้ำ", () => {
  const article: SiteMediaArticle = [
    {
      tag: "p",
      children: [
        "ก่อนภาพ",
        { tag: "img", photoId: 22 },
        { tag: "strong", children: [{ tag: "img", photoId: 9 }, { tag: "img", photoId: 22 }] },
      ],
    },
    { tag: "img", photoId: 31 },
  ];

  assert.deepEqual(getSiteMediaArticlePhotoIds(article), [22, 9, 31]);
  assert.deepEqual(getSiteMediaArticlePhotoIds([
    { tag: "img", imageDataUrl: "data:image/png;base64,AAAA" },
  ]), []);
  assert.deepEqual(getSiteMediaArticlePhotoIds(null), []);
});

test("บทความเก็บรูปจาก wrapper แต่ไม่เก็บปุ่มกากบาทของตัวแก้ไข", () => {
  const imageDataUrl = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB";
  const originalNodeDescriptor = Object.getOwnPropertyDescriptor(globalThis, "Node");
  Object.defineProperty(globalThis, "Node", {
    configurable: true,
    value: { TEXT_NODE: 3, ELEMENT_NODE: 1 },
  });

  const style = {
    textAlign: "",
    marginLeft: "",
    paddingLeft: "",
    marginTop: "",
    marginBottom: "",
    textIndent: "",
    fontSize: "",
    lineHeight: "",
    fontWeight: "",
    fontStyle: "",
    textDecorationLine: "",
    textDecoration: "",
  };
  const text = (textContent: string) => ({ nodeType: 3, textContent });
  const element = (
    localName: string,
    dataset: Record<string, string> = {},
    childNodes: object[] = [],
  ) => ({
    nodeType: 1,
    localName,
    dataset,
    childNodes,
    style,
    getAttribute: () => null,
  });

  try {
    const root = {
      childNodes: [
        element("p", {}, [
          text("ก่อนรูป"),
          element("span", { articleImageWrapper: "true" }, [
            element("img", { pendingImageDataUrl: imageDataUrl }),
            element("button", { articleImageRemove: "true" }, [text("ลบรูป")]),
          ]),
          text("หลังรูป"),
        ]),
      ],
    };

    assert.deepEqual(readSiteMediaArticle(root as unknown as ParentNode), [
      {
        tag: "p",
        style: undefined,
        children: [
          "ก่อนรูป",
          { tag: "img", imageDataUrl },
          "หลังรูป",
        ],
      },
    ]);
  } finally {
    if (originalNodeDescriptor) {
      Object.defineProperty(globalThis, "Node", originalNodeDescriptor);
    } else {
      Reflect.deleteProperty(globalThis, "Node");
    }
  }
});
