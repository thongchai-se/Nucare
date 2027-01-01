import assert from "node:assert/strict";
import test from "node:test";
import { careMonitorQuery, careStatusWhere, monitoredWhere } from "./care-monitor";

test("รายการติดตามไม่นับเคสที่รองานพัฒนานักศึกษารับ", () => {
  assert.deepEqual(monitoredWhere("all", "u1"), {
    NOT: { AND: [{ status: "PENDING" }, { target: "STUDENT_DEVELOPMENT" }] },
  });
});

test("ของฉัน จำกัดที่เคสซึ่งผู้ใช้เป็นผู้รับ", () => {
  assert.equal(monitoredWhere("mine", "u1").acceptedByUserId, "u1");
});

test("คำค้นเริ่มต้นที่สีแดงของทุกทีม และปฏิเสธค่าที่ไม่รู้จัก", () => {
  assert.deepEqual(careMonitorQuery.parse({}), { care: "RED", search: "", scope: "all", page: 1 });
  assert.equal(careMonitorQuery.safeParse({ scope: "team" }).success, false);
  assert.equal(careMonitorQuery.safeParse({ extra: "1" }).success, false);
});

test("สีฟ้าคือเคสที่ปิดแล้ว เคสโรงพยาบาลที่ยังติดตามอยู่เป็นสีแดง", () => {
  const hospital = new Set(["h1"]);
  assert.deepEqual(careStatusWhere("BLUE", hospital), { status: "CLOSED", id: { notIn: ["h1"] } });
  assert.deepEqual(careStatusWhere("RED", hospital), { OR: [{ status: "ACCEPTED", careLevel: "RED" }, { id: { in: ["h1"] } }] });
});
