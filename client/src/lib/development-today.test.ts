import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildDevelopmentToday, developmentRows, isLate, othersOverdue } from "./development-today";

const now = new Date("2026-12-31T03:00:00.000Z");
const review = (studentUserId: string, urgent = false, submittedAt = "2026-12-30T03:00:00.000Z") => ({
  studentUserId, studentName: studentUserId, studentCode: null, year: "1", urgent, submittedAt,
});
const item = (id: string, overrides: Partial<Parameters<typeof buildDevelopmentToday>[0]["cases"][number]> = {}) => ({
  id, studentUserId: `student-${id}`, studentName: id, studentCode: "1", year: "1", referralStatus: "ACCEPTED" as const,
  createdAt: "2026-12-20T03:00:00.000Z", acceptedByUserId: "me", ...overrides,
});
const build = (reviews: ReturnType<typeof review>[], cases: Parameters<typeof buildDevelopmentToday>[0]["cases"]) =>
  buildDevelopmentToday({ reviews, cases, currentUserId: "me", now });

describe("buildDevelopmentToday", () => {
  it("เรื่องของนักศึกษาที่คนอื่นดูแลอยู่ไม่นับเป็นงานรอรับของฉัน", () => {
    const pending = { referralStatus: "PENDING" as const, acceptedByUserId: null };
    const { people } = build([], [
      item("held", { ...pending, holder: { name: "B", mine: false } }),
      item("mine", { ...pending, holder: { name: "ฉัน", mine: true } }),
    ]);
    assert.deepEqual(people.map(({ name }) => name), ["mine"]);
  });

  it("lists only my work and leaves teammates' and closed cases out", () => {
    const { people, upcoming } = build([], [
      item("pending", { referralStatus: "PENDING", acceptedByUserId: null }),
      item("due", { careLevel: "RED", followUpDueAt: "2026-12-31T10:00:00.000Z" }),
      item("no-level"),
      item("later", { careLevel: "ORANGE", followUpDueAt: "2027-01-20T03:00:00.000Z" }),
      item("green", { careLevel: "GREEN", followUpDueAt: null }),
      item("teammate", { acceptedByUserId: "other" }),
      item("closed", { referralStatus: "CLOSED" }),
    ]);
    assert.deepEqual(people.map(({ name, tasks }) => [name, tasks[0].action]), [
      ["pending", "accept"], ["due", "followUp"], ["no-level", "followUp"],
    ]);
    assert.deepEqual(upcoming.map(({ id }) => id), ["later", "green"]);
  });

  it("puts urgent work first, then the longest wait", () => {
    const { people } = build(
      [review("new"), review("old", false, "2026-12-01T03:00:00.000Z"), review("urgent", true)],
      [item("rush", { referralStatus: "PENDING", isUrgent: true, createdAt: "2026-12-30T04:00:00.000Z" })],
    );
    assert.deepEqual(people.map(({ name }) => name), ["urgent", "rush", "old", "new"]);
  });

  it("keeps one row per student and still finds them under each group", () => {
    const { people } = build([review("student-a")], [item("a", { referralStatus: "PENDING", acceptedByUserId: null })]);
    assert.equal(people.length, 1);
    const [all] = developmentRows(people, null);
    assert.deepEqual([all.main.action, all.others.map(({ action }) => action)], ["contact", ["accept"]]);
    assert.equal(developmentRows(people, "accept")[0].main.action, "accept");
    assert.deepEqual(developmentRows(people, "followUp"), []);
  });
});

it("isLate starts after three days", () => {
  assert.equal(isLate("2026-12-28T03:00:00.000Z", now), false);
  assert.equal(isLate("2026-12-28T02:59:00.000Z", now), true);
});

it("othersOverdue drops cases already in my own list", () => {
  const cases = [item("mine"), item("waiting", { referralStatus: "PENDING", acceptedByUserId: null }), item("teammate", { acceptedByUserId: "other" })];
  const overdue = ["mine", "waiting", "teammate", null].map((caseId) => ({ caseId }));
  assert.deepEqual(othersOverdue(overdue, cases, "me").map(({ caseId }) => caseId), ["teammate", null]);
});

it("แชท AI พบข้อความวิกฤตอยู่ในต้องติดต่อและขึ้นก่อน รวมกับเรื่องอื่นของคนเดียวกัน", () => {
  const signal = { createdAt: "2026-12-30T05:00:00.000Z", student: { id: "b", name: "b", studentId: null, year: "1" } };
  const { people } = buildDevelopmentToday({ reviews: [review("a"), review("b")], cases: [], signals: [signal], currentUserId: "me", now });
  assert.deepEqual(developmentRows(people, "contact").map(({ person, main, others }) => [person.name, Boolean("signal" in main && main.signal), others.length]), [["b", true, 1], ["a", false, 0]]);
});
