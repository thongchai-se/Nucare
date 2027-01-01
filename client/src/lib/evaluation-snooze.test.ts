import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { isEvaluationSnoozed, snoozeEvaluation } from "./evaluation-snooze";

const DAY = 86_400_000;
function useWindow(t: TestContext, value: unknown) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", { value, configurable: true });
  t.after(() => previous ? Object.defineProperty(globalThis, "window", previous) : Reflect.deleteProperty(globalThis, "window"));
}

test("ปิดแล้วไม่ถามซ้ำเจ็ดวัน เฉพาะแบบประเมินและบทบาทเดิม", (t) => {
  const store = new Map<string, string>();
  useWindow(t, { localStorage: { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => store.set(key, value) } });
  assert.equal(isEvaluationSnoozed("u1:ADVISOR", "e1", 0), false);
  snoozeEvaluation("u1:ADVISOR", "e1", 0);
  assert.equal(isEvaluationSnoozed("u1:ADVISOR", "e1", 7 * DAY - 1), true);
  assert.equal(isEvaluationSnoozed("u1:ADVISOR", "e1", 7 * DAY), false);
  assert.equal(isEvaluationSnoozed("u1:ADVISOR", "e2", 1), false);
  assert.equal(isEvaluationSnoozed("u2:ADVISOR", "e1", 1), false);
});

test("เบราว์เซอร์ไม่ให้เก็บข้อมูลก็ไม่ล้ม", (t) => {
  useWindow(t, { get localStorage(): Storage { throw new DOMException("blocked", "SecurityError"); } });
  snoozeEvaluation("u1:ADVISOR", "e1");
  assert.equal(isEvaluationSnoozed("u1:ADVISOR", "e1"), false);
});
