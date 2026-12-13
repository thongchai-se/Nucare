import assert from "node:assert/strict";
import { test } from "node:test";
import { slicePageItems } from "./list-pagination";
import { filterMediaCategory, listEditableMediaCategories } from "./media-category";

const items = [{ id: 1, tag: "อบรม" }, { id: 2, tag: null }, { id: 3, tag: "อบรม" }];

test("Dropdown แสดงหมวดเฉพาะช่องเดิม ไม่ซ้ำ และรักษาหมวดที่กำลังแก้ไข", () => {
  assert.deepEqual(listEditableMediaCategories([
    { slot: "HOME_VIDEO", tag: "อบรม" },
    { slot: "HOME_VIDEO", tag: "อบรม" },
    { slot: "HOME_VIDEO", tag: null },
    { slot: "HOME_GALLERY", tag: "สัมมนา" },
  ], "HOME_VIDEO", "กิจกรรม"), ["กิจกรรม", "อบรม"]);
  assert.deepEqual(listEditableMediaCategories([
    { slot: "HOME_VIDEO", tag: "อบรม" },
    { slot: "HOME_GALLERY", tag: "สัมมนา" },
  ], "HOME_GALLERY", ""), ["สัมมนา"]);
  assert.deepEqual(listEditableMediaCategories([], "HOME_VIDEO", ""), []);
});

test("หมวดไม่ซ้ำและคงลำดับภาพหรือคลิปที่เผยแพร่", () => {
  const result = filterMediaCategory(items, "อบรม");
  assert.deepEqual(result.categories, ["อบรม"]);
  assert.deepEqual(result.visible.map(item => item.id), [1, 3]);
  assert.deepEqual(filterMediaCategory(items, "ทั่วไป").visible, items);
});

test("แสดงหมวดทั่วไปเฉพาะเมื่อมีรายการระบุไว้ และนับค่าว่างเป็นรายการไม่มีหมวด", () => {
  const uncategorized = [{ tag: null }, { tag: "" }, { tag: "  " }];
  assert.deepEqual(filterMediaCategory(uncategorized, "ทั่วไป"), {
    categories: [], selected: "", visible: uncategorized,
  });
  const tagged = { tag: " ทั่วไป " };
  assert.deepEqual(filterMediaCategory([...uncategorized, tagged], "ทั่วไป"), {
    categories: ["ทั่วไป"], selected: "ทั่วไป", visible: [tagged],
  });
});

test("กลับไปทั้งหมดเมื่อรีเซ็ตหรือหมวดถูกลบ และรองรับคลังว่าง", () => {
  for (const choice of ["", "หมวดที่ลบ"]) {
    const result = filterMediaCategory(items, choice);
    assert.equal(result.selected, "");
    assert.deepEqual(result.visible, items);
  }
  assert.deepEqual(filterMediaCategory([], "ทั่วไป"), { categories: [], selected: "", visible: [] });
});

test("แบ่งหน้ารายการตัวอย่างตามหมวดและเลื่อนไปหน้าก่อนหน้าหรือถัดไปได้", () => {
  const sampleActivities = Array.from({ length: 19 }, (_, index) => ({
    id: `sample-${index + 1}`,
    tag: index < 15 ? "สุขภาวะ" : "อบรม",
  }));
  const categoryItems = filterMediaCategory(sampleActivities, "สุขภาวะ").visible;
  const firstPage = slicePageItems(categoryItems, 1, 9);
  const secondPage = slicePageItems(categoryItems, 2, 9);
  const previousPage = slicePageItems(categoryItems, secondPage.currentPage - 1, 9);

  assert.equal(firstPage.total, 15);
  assert.equal(firstPage.canGoPrev, false);
  assert.equal(firstPage.canGoNext, true);
  assert.deepEqual(firstPage.pageItems.map(({ id }) => id), [
    "sample-1", "sample-2", "sample-3", "sample-4", "sample-5",
    "sample-6", "sample-7", "sample-8", "sample-9",
  ]);
  assert.deepEqual(secondPage.pageItems.map(({ id }) => id), [
    "sample-10", "sample-11", "sample-12", "sample-13", "sample-14", "sample-15",
  ]);
  assert.equal(secondPage.canGoPrev, true);
  assert.equal(secondPage.canGoNext, false);
  assert.deepEqual(previousPage.pageItems, firstPage.pageItems);
});
