import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isStepLate, planProgress, toPlanDraft, toPlanPayload, type CarePlan, type PlanDraftStep } from "./care-plan";

const today = "2026-12-31";
const late = "2026-12-01T12:00:00";
const plan: CarePlan = { goal: "นอนดีขึ้น", steps: [{ id: "a", title: "โทรติดตาม", owner: "CARER", dueAt: late, doneAt: null, result: null }] };
const fresh = (patch: Partial<PlanDraftStep>): PlanDraftStep => ({ key: "new-1", title: "เดินวันละ 20 นาที", owner: "STUDENT", dueAt: "", done: false, ...patch });

describe("care plan draft", () => {
  it("starts with one empty step and skips steps that were never filled in", () => {
    const [empty] = toPlanDraft({ goal: null, steps: [] });
    assert.equal(empty?.title, "");
    assert.deepEqual(toPlanPayload("เป้าหมาย", [empty!, fresh({})], { goal: null, steps: [] }, today), {
      goal: "เป้าหมาย", steps: [{ id: undefined, title: "เดินวันละ 20 นาที", owner: "STUDENT", dueAt: null }],
    });
  });

  it("asks for what is missing", () => {
    assert.match(String(toPlanPayload(" ", [fresh({})], plan, today)), /เป้าหมาย/);
    assert.match(String(toPlanPayload("x", [], plan, today)), /หนึ่งขั้นตอน/);
    assert.match(String(toPlanPayload("x", [fresh({ id: "a", title: " " })], plan, today)), /ให้ครบ/);
    assert.match(String(toPlanPayload("x", [fresh({ dueAt: "2026-12-30" })], plan, today)), /ไม่ก่อนวันนี้/);
  });

  it("keeps an old due date that has already passed", () => {
    assert.equal(typeof toPlanPayload("x", toPlanDraft(plan), plan, today), "object");
  });

  it("reports progress and lateness", () => {
    assert.equal(planProgress([{ doneAt: late }, { doneAt: null }]), "เสร็จแล้ว 1 จาก 2 ขั้นตอน");
    assert.equal(isStepLate({ dueAt: late, doneAt: null }, today), true);
    assert.equal(isStepLate({ dueAt: late, doneAt: late }, today), false);
    assert.equal(isStepLate({ dueAt: null, doneAt: null }, today), false);
  });
});
