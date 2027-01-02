import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { humanizeAuditMetadata, resolveAuditActionLabel, resolveAuditEntityLabel } from "./audit-display";

const server = join(process.cwd(), "../server/src");
const sources = readdirSync(server, { recursive: true, encoding: "utf8" })
  .filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts") && !file.includes("audit-display"))
  .map((file) => readFileSync(join(server, file), "utf8")).join("\n");

test("ทุกกิจกรรมที่เซิร์ฟเวอร์บันทึกมีชื่อและเป้าหมายภาษาไทย", () => {
  const actions = [...new Set([...sources.matchAll(/action: "([a-z-]+(?:[.][a-z-]+)+)"/g)].map(([, action]) => action!))];
  assert.ok(actions.length > 50);
  assert.deepEqual(actions.filter((action) => /^กิจกรรม(?:ของ|ในระบบ)/.test(resolveAuditActionLabel(action))), []);
  const entities = [...new Set([...sources.matchAll(/entityType: "([A-Za-z]+)"/g)].map(([, entity]) => entity!))];
  assert.deepEqual(entities.filter((entity) => !/[ก-๙]/.test(resolveAuditEntityLabel(entity))), []);
});

test("รายละเอียดแปลสถานะเป็นไทยและไม่แสดงรหัสภายใน", () => {
  assert.equal(humanizeAuditMetadata("status=PENDING reqId=abc-123"), "สถานะ: รอดำเนินการ");
  assert.equal(humanizeAuditMetadata("op=update published=true reqId=abc"), "ปรับปรุงข้อมูล (เผยแพร่ ใช่)");
  assert.equal(humanizeAuditMetadata("reqId=abc-123"), null);
  assert.equal(humanizeAuditMetadata("เปิดแชท AI [req:abc-123]"), "เปิดแชท AI");
});
