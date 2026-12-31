import assert from "node:assert/strict";
import { test } from "node:test";
import { listNamedFunctions, readLineHits } from "./function-coverage";

test("นับฟังก์ชันที่มีชื่อทุกแบบ และใช้บรรทัดของคำสั่งแรก", () => {
  const source = [
    "export function declared() {",
    "  return 1;",
    "}",
    "const arrow = () => 2;",
    "const handlers = { read: async () => {",
    "  return 3;",
    "} };",
    "class Store { load() {",
    "  return 4;",
    "} }",
    "[1].map((value) => value + 1);",
    "const empty = () => {};",
  ].join("\n");
  assert.deepEqual(listNamedFunctions(source), [
    { name: "declared", line: 2 }, { name: "arrow", line: 4 }, { name: "read", line: 6 }, { name: "load", line: 9 },
  ]);
});

test("รวมผลหลายชุด บรรทัดที่ชุดใดชุดหนึ่งเรียกถือว่าถูกเรียก", () => {
  const hits = readLineHits(["SF:src\\lib\\a.ts\nDA:2,0\nDA:3,1\nend_of_record", "SF:E:/x/server/src/lib/a.ts\r\nDA:2,4\r\nDA:3,0"]);
  assert.deepEqual([...hits.keys()], ["src/lib/a.ts"]);
  assert.deepEqual([...hits.get("src/lib/a.ts")!], [[2, 4], [3, 1]]);
});
