import assert from "node:assert/strict";
import test from "node:test";
import { filterResponseDownload, getTableDownloadSelection } from "./table-download";

const rows = [{ id: "newest" }, { id: "previous" }, { id: "oldest" }];
const getId = (row: (typeof rows)[number]) => row.id;

test("ส่งออกทั้งผลกรองเมื่อยังไม่ได้เลือกรายการ", () => {
  assert.deepEqual(getTableDownloadSelection(rows, new Set(), getId), { rows, automatic: true });
});

test("ส่งออกเฉพาะรายการที่เลือกจากผลกรองตามลำดับตาราง", () => {
  const selectedIds = new Set(["oldest", "not-in-filter", "newest"]);
  assert.deepEqual(getTableDownloadSelection(rows, selectedIds, getId), {
    rows: [rows[0], rows[2]],
    automatic: false,
  });
});

test("ผลกรองว่างไม่มีรายการที่จะส่งออก", () => {
  assert.deepEqual(getTableDownloadSelection([], new Set(["oldest"]), getId), { rows: [], automatic: false });
});

test("ดาวน์โหลดคะแนนและคำตอบเฉพาะผลที่ยืนยันไว้ตามลำดับเดิม", () => {
  const answers = [
    { responseId: "newest", value: "ก" },
    { responseId: "previous", value: "ข" },
    { responseId: "oldest", value: "ค" },
    { responseId: "newest", value: "ง" },
  ];
  assert.deepEqual(filterResponseDownload(rows, answers, new Set(["oldest", "newest"]), getId), {
    responses: [rows[0], rows[2]],
    answers: [answers[0], answers[2], answers[3]],
  });
});

test("ยกเลิกการสร้างไฟล์เมื่อชุดที่ยืนยันไว้ว่างหรือมีรายการหายไป", () => {
  assert.equal(filterResponseDownload(rows, [], new Set(), getId), null);
  assert.equal(filterResponseDownload(rows, [], new Set(["previous", "deleted"]), getId), null);
});
