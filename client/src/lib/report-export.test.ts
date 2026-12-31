import assert from "node:assert/strict";
import { test } from "node:test";
import { excelSheetName, reportCsvRows } from "./report-export";

test("CSV มีหัวเรื่อง หมายเหตุ และทุกตารางตามลำดับ", () => {
  assert.deepEqual(
    reportCsvRows({ title: "รายงาน", notes: ["ช่วง"], filename: "x", tables: [
      { title: "ก", columns: ["ชั้นปี", "คน"], rows: [["ปี 1", 2]] },
      { title: "ข", columns: ["เดือน"], rows: [] },
    ] }),
    [["รายงาน"], ["ช่วง"], [], ["ก"], ["ชั้นปี", "คน"], ["ปี 1", 2], [], ["ข"], ["เดือน"]],
  );
});

test("รายชื่อเริ่มที่หัวคอลัมน์ทันที", () => {
  assert.deepEqual(
    reportCsvRows({ title: "รายชื่อ", notes: ["2 คน"], filename: "x", headerFirst: true, tables: [{ title: "ก", columns: ["รหัส"], rows: [["01"]] }] }),
    [["รหัส"], ["01"]],
  );
});

test("ชื่อชีตไม่เกิน 31 ตัวและไม่มีเครื่องหมายต้องห้าม", () => {
  assert.equal(excelSheetName("ก/ข:ค[1]"), "ก ข ค 1");
  assert.equal(excelSheetName("ก".repeat(40)).length, 31);
});
