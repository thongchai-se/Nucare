import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { countStudentCare, summarizeStudentCare, type CareCaseRow } from "./care-level";
import { caseFollowUpSchema, followUpDueFrom, nextFollowUpDue } from "./case-follow-up";

const now = new Date("2026-12-20T09:00:00Z");
const valid = { careLevel: "RED", followUpDays: 7, contactType: "พบตัว", symptoms: "นอนไม่หลับ", issue: "การนอน", outcome: "ดีขึ้น" };
const accepts = (change: object) => caseFollowUpSchema.safeParse({ ...valid, ...change }).success;

describe("case follow-up", () => {
  it("accepts only the rounds of the chosen colour", () => {
    for (const [careLevel, days] of [["RED", [7, 14, 21, 28]], ["ORANGE", [30, 60]], ["YELLOW", [90]]] as const) {
      for (const followUpDays of [7, 14, 21, 28, 30, 60, 90, 0, -7, null]) {
        assert.equal(accepts({ careLevel, followUpDays }), (days as readonly (number | null)[]).includes(followUpDays), `${careLevel} ${followUpDays}`);
      }
    }
    assert.equal(accepts({ careLevel: "GREEN", followUpDays: null }), true);
    assert.equal(accepts({ careLevel: "GREEN", followUpDays: 90 }), false);
    assert.equal(accepts({ careLevel: "BLUE", followUpDays: null }), false);
  });

  it("needs symptoms, issue and outcome once the student was reached, and keeps the private note optional", () => {
    for (const field of ["symptoms", "issue", "outcome"]) {
      assert.equal(accepts({ [field]: "  " }), false, field);
      assert.equal(accepts({ [field]: undefined }), false, field);
      assert.equal(accepts({ [field]: "ก".repeat(1001) }), false, field);
    }
    assert.equal(accepts({ note: "เฉพาะผู้ดูแล" }), true);
    assert.equal(accepts({ contactType: "ยังติดต่อไม่ได้", symptoms: undefined, issue: undefined }), true);
    assert.equal(accepts({ contactType: "ยังติดต่อไม่ได้", outcome: "" }), false);
  });

  it("does not let an unreached student become green", () => {
    assert.equal(accepts({ extra: 1 }), false);
    assert.equal(accepts({ careLevel: "GREEN", followUpDays: null, contactType: "ยังติดต่อไม่ได้" }), false);
    assert.equal(accepts({ contactType: "ยังติดต่อไม่ได้" }), true);
  });

  it("counts rounds in Thai days", () => {
    assert.equal(followUpDueFrom(new Date("2026-12-20T16:59:00Z"), 7).toISOString(), "2026-12-26T17:00:00.000Z");
    assert.equal(followUpDueFrom(new Date("2026-12-20T17:00:00Z"), 7).toISOString(), "2026-12-27T17:00:00.000Z");
  });

  it("starts a new round after contact but never postpones one when nobody was reached", () => {
    const reached = { followUpDays: 28, contactType: "โทรศัพท์" as const };
    const unreached = { followUpDays: 28, contactType: "ยังติดต่อไม่ได้" as const };
    const overdue = new Date("2026-12-10T17:00:00Z");
    const round = followUpDueFrom(now, 28);
    assert.deepEqual(nextFollowUpDue(reached, overdue, now), round);
    assert.deepEqual(nextFollowUpDue(unreached, overdue, now), overdue);
    assert.deepEqual(nextFollowUpDue(unreached, null, now), round);
    assert.deepEqual(nextFollowUpDue(unreached, followUpDueFrom(now, 90), now), round);
    assert.equal(nextFollowUpDue({ ...reached, followUpDays: null }, overdue, now), null);
  });
});

describe("student care colour", () => {
  const row = (studentId: string, change: Partial<CareCaseRow>): CareCaseRow =>
    ({ studentId, status: "ACCEPTED", careLevel: null, followUpDueAt: null, ...change });

  it("uses the colour that needs the closest follow-up and turns blue only when every case is closed", () => {
    const soon = followUpDueFrom(now, 7);
    const care = summarizeStudentCare([
      row("two", { careLevel: "YELLOW", followUpDueAt: followUpDueFrom(now, 90) }), row("two", { careLevel: "RED", followUpDueAt: soon }),
      row("reopened", { status: "CLOSED", careLevel: "RED", followUpDueAt: soon }), row("reopened", { status: "PENDING" }),
      row("closed", { status: "CLOSED", careLevel: "RED", followUpDueAt: soon }),
      row("unset", { careLevel: "GREEN" }), row("unset", {}),
      row("green", { careLevel: "GREEN" }), row("green", { status: "CLOSED" }),
      row("hospital", { status: "CLOSED", careLevel: "YELLOW", followUpDueAt: soon, hospitalCare: true }),
    ]);
    assert.deepEqual(care.get("hospital"), { status: "RED", dueAt: soon });
    assert.deepEqual(care.get("two"), { status: "RED", dueAt: soon });
    assert.deepEqual(care.get("reopened"), { status: "UNSET", dueAt: null });
    assert.deepEqual(care.get("closed"), { status: "BLUE", dueAt: null });
    assert.equal(care.get("unset")?.status, "UNSET");
    assert.equal(care.get("green")?.status, "GREEN");
    assert.equal(care.get("no case"), undefined);
    assert.deepEqual(countStudentCare(care), { RED: 2, ORANGE: 0, YELLOW: 0, UNSET: 2, GREEN: 1, BLUE: 1 });
  });
});
