import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

// ที่ปรึกษาเห็นคำชุดเดียว: เรื่อง → รับเรื่อง → ปิดเรื่อง
test("หน้าที่ปรึกษาไม่ใช้คำว่าเคส รับคำขอ หรือรับทราบ", () => {
  const folder = join(process.cwd(), "src/components/advisor");
  const files = readdirSync(folder).filter((name) => name.endsWith(".tsx")).map((name) => join(folder, name));
  files.push(join(process.cwd(), "src/app/(app)/advisor/page.tsx"));
  const found = files.flatMap((file) => readFileSync(file, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .filter((line) => !line.trim().startsWith("//") && /เคส|รับคำขอ|รับทราบ/.test(line))
    .map((line) => `${file}: ${line.trim()}`));
  assert.deepEqual(found, []);
});
