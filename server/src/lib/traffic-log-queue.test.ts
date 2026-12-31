import assert from "node:assert/strict";
import test from "node:test";
import { createTrafficLogQueue } from "./traffic-log";

test("คิว traffic log เริ่มเขียนเองเมื่อครบหนึ่งวินาที และ flush ล้างตัวจับเวลา", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const sizes: number[] = [];
  const queue = createTrafficLogQueue(async (inputs) => { sizes.push(inputs.length); });
  const entry = { method: "GET", path: "/api/x", statusCode: 200 };

  queue.add(entry);
  queue.add(entry);
  t.mock.timers.tick(999);
  assert.deepEqual(sizes, []);
  t.mock.timers.tick(1);
  assert.deepEqual(sizes, [2]);
  await queue.flush();

  queue.add(entry);
  await queue.flush();
  t.mock.timers.tick(1_000);
  assert.deepEqual(sizes, [2, 1]);
});
