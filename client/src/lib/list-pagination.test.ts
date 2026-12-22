import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { computeAdaptiveRowsPerPage, ROSTER_ROWS, slicePageItems } from "./list-pagination";

describe("computeAdaptiveRowsPerPage", () => {
  it("คืนแถวในช่วง min–max สำหรับจอเดสก์ท็อป", () => {
    const rows = computeAdaptiveRowsPerPage(900, 1280);
    assert.ok(rows >= 8);
    assert.ok(rows <= 16);
  });

  it("คืนแถวในช่วงมือถือเมื่อความกว้างน้อยกว่า 768", () => {
    const rows = computeAdaptiveRowsPerPage(700, 390);
    assert.ok(rows >= 8);
    assert.ok(rows <= 10);
  });

  it("รายชื่อทั้งคณะแสดงอย่างน้อย 10 คนทุกขนาดจอ", () => {
    for (const [height, width] of [[640, 360], [700, 1024], [800, 1200], [900, 1440]]) {
      assert.ok(computeAdaptiveRowsPerPage(height, width, ROSTER_ROWS) >= 10);
    }
  });

  it("ไม่เกิน max แม้จอสูงมาก", () => {
    const rows = computeAdaptiveRowsPerPage(4000, 1440);
    assert.equal(rows, 16);
  });
});

describe("slicePageItems", () => {
  const items = Array.from({ length: 25 }, (_, index) => index + 1);

  it("ตัดหน้าแรกตาม rowsPerPage", () => {
    const page = slicePageItems(items, 1, 5);
    assert.deepEqual(page.pageItems, [1, 2, 3, 4, 5]);
    assert.equal(page.total, 25);
    assert.equal(page.totalPages, 5);
    assert.equal(page.rangeStart, 1);
    assert.equal(page.rangeEnd, 5);
    assert.equal(page.canGoPrev, false);
    assert.equal(page.canGoNext, true);
  });

  it("ตัดหน้าสุดท้ายได้ถูกต้อง", () => {
    const page = slicePageItems(items, 5, 5);
    assert.deepEqual(page.pageItems, [21, 22, 23, 24, 25]);
    assert.equal(page.rangeStart, 21);
    assert.equal(page.rangeEnd, 25);
    assert.equal(page.canGoNext, false);
  });

  it("clamp หน้าเกินจำนวนหน้าทั้งหมด", () => {
    const page = slicePageItems(items, 99, 10);
    assert.equal(page.currentPage, 3);
    assert.deepEqual(page.pageItems, [21, 22, 23, 24, 25]);
  });

  it("รายการว่างคืนช่วง 0 และหน้าเดียว", () => {
    const page = slicePageItems([], 3, 8);
    assert.deepEqual(page.pageItems, []);
    assert.equal(page.totalPages, 1);
    assert.equal(page.currentPage, 1);
    assert.equal(page.rangeStart, 0);
    assert.equal(page.rangeEnd, 0);
    assert.equal(page.canGoPrev, false);
    assert.equal(page.canGoNext, false);
  });

  it("ไม่มีหน้าให้ไปเมื่อรายการน้อยกว่าหรือเท่ากับขนาดหน้า", () => {
    for (const total of [1, 4, 5]) {
      const matchingItems = items.slice(0, total);
      const page = slicePageItems(matchingItems, 2, 5);
      assert.deepEqual(page.pageItems, matchingItems);
      assert.equal(page.currentPage, 1);
      assert.equal(page.rangeEnd, total);
      assert.equal(page.canGoPrev, false);
      assert.equal(page.canGoNext, false);
    }
  });

  it("ยังย้อนหน้าได้เมื่อหน้าสุดท้ายเหลือเพียงหนึ่งรายการ", () => {
    const matchingItems = items.slice(0, 6);
    const firstPage = slicePageItems(matchingItems, 1, 5);
    const lastPage = slicePageItems(matchingItems, 2, 5);
    assert.equal(firstPage.canGoNext, true);
    assert.deepEqual(lastPage.pageItems, [6]);
    assert.equal(lastPage.canGoPrev, true);
    assert.equal(lastPage.canGoNext, false);
  });

  it("กัน rowsPerPage ที่ไม่ถูกต้องด้วยค่าอย่างน้อย 1", () => {
    const page = slicePageItems(items, 1, 0);
    assert.equal(page.rowsPerPage, 1);
    assert.equal(page.pageItems.length, 1);
  });

  it("ไปถึงทุกรายการของภาพรวมได้เมื่อมีหลายร้อยแถว", () => {
    const newestFirst = Array.from({ length: 241 }, (_, index) => 241 - index);
    const { totalPages } = slicePageItems(newestFirst, 1, 8);
    const rows = Array.from({ length: totalPages }, (_, index) => slicePageItems(newestFirst, index + 1, 8));

    assert.deepEqual(rows.flatMap(({ pageItems }) => pageItems), newestFirst);
    assert.equal(rows.at(-1)?.rangeEnd, newestFirst.length);
    assert.equal(rows.at(-1)?.canGoNext, false);
  });
});
