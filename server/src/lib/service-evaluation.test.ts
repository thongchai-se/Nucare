import assert from "node:assert/strict";
import test from "node:test";
import { changeEvaluationStatusSchema, evaluationDraftSchema, evaluationPageSchema, evaluationPortalSchema, evaluationResponseSchema } from "../validators/service-evaluation";
import { summarizeServiceEvaluation } from "./service-evaluation-results";
import { resolveEvaluationStatus } from "./service-evaluation-window";

test("แบบประเมินต้องมีคำถามและบทบาทพอร์ทัลที่รองรับอย่างน้อยหนึ่งรายการ", () => {
  const data = { title: " ประเมินการใช้ระบบ ", description: "", questions: [" ใช้งานง่ายหรือไม่ "], audienceRoles: ["STUDENT"], collectComment: true };
  assert.deepEqual(evaluationDraftSchema.parse(data).questions, ["ใช้งานง่ายหรือไม่"]);
  for (const change of [{ audienceRoles: [] }, { audienceRoles: ["ADMIN", "ADMIN"] }, { audienceRoles: ["INSTRUCTOR"] }, { questions: ["  "] }]) {
    assert.equal(evaluationDraftSchema.safeParse({ ...data, ...change }).success, false);
  }
  assert.equal(evaluationPortalSchema.safeParse({ role: "ADVISOR", userId: "forged" }).success, false);
  assert.equal(evaluationPageSchema.parse({ page: "2" }).page, 2);
});

test("รับคะแนนจำนวนเต็มทุกค่าตั้งแต่ 0 ถึง 5 และไม่รับข้อมูลส่วนเกิน", () => {
  assert.deepEqual(evaluationResponseSchema.parse({ scores: [0, 1, 2, 3, 4, 5] }), { scores: [0, 1, 2, 3, 4, 5] });
  for (const body of [{ scores: [] }, { scores: [6] }, { scores: [-1] }, { scores: [0.5] }, { scores: ["0"] }, { scores: [5], respondentId: "forged" }]) {
    assert.equal(evaluationResponseSchema.safeParse(body).success, false);
  }
});

test("ช่วงเปิดรับรวมวินาทีแรกและสิ้นสุดทันทีที่ถึงเวลาปิด", () => {
  const publish = changeEvaluationStatusSchema.parse({
    action: "publish", revision: 0, opensAt: "2026-12-08T09:00:00+07:00", closesAt: "2026-12-08T10:00:00+07:00",
  });
  assert.ok(publish.action === "publish" && publish.opensAt && publish.closesAt);
  const window = { status: "PUBLISHED" as const, opensAt: publish.opensAt, closesAt: publish.closesAt };
  assert.equal(window.opensAt.toISOString(), "2026-12-08T02:00:00.000Z");
  assert.equal(resolveEvaluationStatus(window, new Date(window.opensAt.getTime() - 1)), "SCHEDULED");
  assert.equal(resolveEvaluationStatus(window, window.opensAt), "OPEN");
  assert.equal(resolveEvaluationStatus(window, new Date(window.closesAt.getTime() - 1)), "OPEN");
  assert.equal(resolveEvaluationStatus(window, window.closesAt), "CLOSED");
  assert.equal(resolveEvaluationStatus({ ...window, status: "CLOSED" }, window.opensAt), "CLOSED");
  assert.equal(changeEvaluationStatusSchema.safeParse({ action: "close", revision: 2, opensAt: "2026-12-08T02:00:00Z" }).success, false);
});

test("รายงานแยกคะแนนศูนย์ออกจากข้อที่ไม่มีคำตอบและนับแต่ละระดับแยกกัน", () => {
  const report = summarizeServiceEvaluation(["ข้อหนึ่ง", "ข้อสอง", "ข้อสาม"], [
    { questionIndex: 0, score: 0, count: 3 }, { questionIndex: 1, score: 5, count: 1 }, { questionIndex: 1, score: 2, count: 2 },
  ]);
  assert.equal(report.average, 1.5);
  assert.deepEqual(report.questions.map(({ count, average, distribution }) => ({ count, average, distribution })), [
    { count: 3, average: 0, distribution: [3, 0, 0, 0, 0, 0] },
    { count: 3, average: 3, distribution: [0, 0, 2, 0, 0, 1] },
    { count: 0, average: null, distribution: [0, 0, 0, 0, 0, 0] },
  ]);
  assert.equal(summarizeServiceEvaluation(["ข้อหนึ่ง"], []).average, null);
});
