import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { WelfareTask } from "./types";
import { filterWelfareTasks } from "./welfare-queue";

const sample = (overrides: Partial<WelfareTask> & Pick<WelfareTask, "id" | "referralStatus">): WelfareTask => ({
  studentUserId: "student-1",
  title: "นักศึกษา ตัวอย่าง",
  studentName: "นักศึกษา ตัวอย่าง",
  studentCode: "681100001-1",
  year: "1",
  owner: "อาจารย์ A",
  status: "รอรับเคส",
  updatedAt: "อัปเดต",
  createdAt: "2026-12-01T00:00:00.000Z",
  origin: "DIRECT",
  note: "",
  ...overrides,
});

describe("welfare queue filter", () => {
  const tasks = [
    sample({ id: "1", referralStatus: "PENDING" }),
    sample({ id: "2", referralStatus: "PENDING", studentName: "นักศึกษา B", owner: "อาจารย์ C" }),
    sample({ id: "3", referralStatus: "CLOSED" }),
  ];

  it("WQ-01 คืนเฉพาะสถานะที่เลือก คำค้นว่างคืนครบ", () => {
    assert.deepEqual(filterWelfareTasks(tasks, "PENDING", "  ").map(({ id }) => id), ["1", "2"]);
  });

  it("WQ-03 ค้นจากเรื่องที่ส่งมา", () => {
    const withNote = [sample({ id: "4", referralStatus: "PENDING", note: "ขอผ่อนผันค่าเทอม" }), ...tasks];
    assert.deepEqual(filterWelfareTasks(withNote, "PENDING", "ค่าเทอม").map(({ id }) => id), ["4"]);
  });

  it("WQ-02 ค้นจากชื่อหรือผู้ส่งต่อ ไม่พบคืนว่าง", () => {
    assert.deepEqual(filterWelfareTasks(tasks, "PENDING", "อาจารย์ c").map(({ id }) => id), ["2"]);
    assert.deepEqual(filterWelfareTasks(tasks, "PENDING", "ไม่มีคนนี้"), []);
  });
});
