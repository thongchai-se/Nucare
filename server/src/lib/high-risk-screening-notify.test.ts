import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type Prisma, Role } from "@prisma/client";
import { getEmailProvider } from "./email";
import { escalationHours, HOUR_MS } from "./escalation-config";
import { activeRecipientWhere } from "./follow-up-notification";
import { claimScreeningReminder, handOverScreening, recordHighRiskScreening } from "./high-risk-screening-notify";
import { logger } from "./logger";
import { buildUserHasRoleWhere } from "./roles";
import { createScreeningAlerts, createSurveyScreeningAlerts } from "./screening";

const now = new Date("2026-12-19T09:00:00Z");
const source = { studentId: "student", sourceId: "result", sourceType: "SurveyResponse" } as const;
const user = (id: string) => ({ id, email: id + "@example.invalid" });
const original = {
  title: "มีผลประเมินที่ต้องติดตาม",
  type: "HIGH_RISK_SCREENING" as "HIGH_RISK_SCREENING" | "ADVISOR_FOLLOW_UP",
  recipientUserId: "advisor", createdAt: new Date(+now - 24 * HOUR_MS), dueAt: now, lastEscalatedAt: null as Date | null,
  escalationCount: 0, isEscalation: false, acknowledgedAt: null as Date | null,
};

function fixture(rows = [{ ...original }], staff = [user("sd")], assigned = true, stop = false, specialists: string[] = [], team: string[] = []) {
  const alerts: Prisma.AlertCreateManyInput[] = [];
  let count = rows[0].escalationCount;
  const tx = {
    // คำสั่งแรกล็อกสำเนา คำสั่งที่สองถามว่าติดตามแล้วหรือยัง
    $queryRaw: async (sql: TemplateStringsArray) =>
      sql.join("").includes("FOR UPDATE") ? rows.map(row => ({ ...row })) : [{ stop }],
    studentAdvisorAssignment: {
      findMany: async () => assigned ? [{ advisor: user("advisor") }, { advisor: user("advisor") }] : [],
    },
    caseReferral: { findMany: async () => specialists.map((id) => ({ acceptedBy: user(id) })) },
    user: {
      findMany: async ({ where }: { where: Prisma.UserWhereInput }) => {
        assert.equal(where.isActive, true);
        assert.deepEqual(where.NOT, buildUserHasRoleWhere(Role.EXECUTIVE));
        if (JSON.stringify(where) === JSON.stringify(activeRecipientWhere(Role.STUDENT_DEVELOPMENT))) return staff;
        if (JSON.stringify(where) === JSON.stringify(activeRecipientWhere(Role.MENTAL_HEALTH))) return team.map(user);
        assert.deepEqual(where, activeRecipientWhere(Role.ADMIN));
        assert.equal(staff.length, 0);
        return [user("admin")];
      },
    },
    alert: {
      updateMany: async ({ where }: { where: Prisma.AlertWhereInput }) => {
        assert.equal(where.sourceId, source.sourceId);
        assert.equal(where.sourceType, source.sourceType);
        assert.equal(where.studentId, source.studentId);
        assert.equal(where.status, undefined);
        if (where.escalationCount !== count) return { count: 0 };
        count++;
        return { count: rows.length };
      },
      createMany: async ({ data }: { data: Prisma.AlertCreateManyInput[] }) => {
        alerts.push(...data);
        return { count: data.length };
      },
    },
  } as unknown as Prisma.TransactionClient;
  return { tx, alerts };
}

describe("escalationHours", () => {
  it("defaults, inclusive limits and invalid startup values", () => {
    assert.deepEqual(escalationHours({}), { highRisk: 24, specialist: 24, consultation: 24, referral: 24, urgentReferral: 4 });
    assert.deepEqual(escalationHours({
      HIGH_RISK_ESCALATION_HOURS: "1", SPECIALIST_REQUEST_ESCALATION_HOURS: "168",
      CONSULTATION_ESCALATION_HOURS: "12", REFERRAL_ESCALATION_HOURS: "48", URGENT_REFERRAL_ESCALATION_HOURS: "2",
    }), { highRisk: 1, specialist: 168, consultation: 12, referral: 48, urgentReferral: 2 });
    for (const key of ["HIGH_RISK", "SPECIALIST_REQUEST", "CONSULTATION", "REFERRAL", "URGENT_REFERRAL"].map(name => `${name}_ESCALATION_HOURS`)) {
      for (const raw of ["", "0", "-1", "169", "1.5", "2h", "1e2"]) {
        assert.throws(() => escalationHours({ [key]: raw }), new RegExp(key));
      }
    }
  });
});

describe("help request", () => {
  it("reaches student development without the answer, also when the score is normal", async () => {
    const { tx, alerts } = fixture();
    await createSurveyScreeningAlerts(tx, { studentId: "student", responseId: "result", riskLevel: "NORMAL", helpRequested: true });
    assert.deepEqual(alerts.map(({ recipientUserId, sourceType, priority }) => [recipientUserId, sourceType, priority]),
      [["sd", "SurveyHelpRequest", "HIGH"]]);
    const none = fixture();
    await createSurveyScreeningAlerts(none.tx, { studentId: "student", responseId: "result", riskLevel: "NORMAL", helpRequested: false });
    assert.equal(none.alerts.length, 0);
  });
});

describe("high-risk follow-up", () => {
  it("HRS-N01 deduplicates advisors and records a deadline without sensitive copy", async () => {
    const { tx, alerts } = fixture();
    const result = await recordHighRiskScreening(source, tx, now);
    assert.equal(result.mode, "notify_advisors");
    assert.equal(result.notified, 1);
    assert.equal(alerts[0].recipientUserId, "advisor");
    assert.deepEqual(alerts[0].dueAt, new Date(+now + escalationHours().highRisk * HOUR_MS));
    assert.equal(alerts[0].title, "มีผลประเมินที่ต้องติดตาม");
    assert.equal(alerts[0].message, "กรุณาเข้าสู่ระบบ NUCare เพื่อติดตามผลประเมิน");
  });

  it("urgent answers reach the advisor, staff and every specialist at once and stay urgent in reminders", async () => {
    const first = fixture(undefined, undefined, true, false, ["sp1"], ["sp1", "sp2"]);
    await recordHighRiskScreening(source, first.tx, now, true);
    assert.deepEqual(first.alerts.map(a => a.recipientUserId), ["advisor", "sd", "sp1", "sp2"]);
    assert.ok(first.alerts.every(a => a.title === "ติดต่อนักศึกษาโดยเร็ว"));
    assert.deepEqual(first.alerts[0].dueAt, new Date(+now + escalationHours().urgentReferral * HOUR_MS));

    const urgentRow = { ...original, title: "ติดต่อนักศึกษาโดยเร็ว" };
    const later = fixture([urgentRow], undefined, true, false, [], ["sp2"]);
    assert.ok(await claimScreeningReminder(later.tx, source, now, 24 * HOUR_MS));
    assert.ok(later.alerts.some(a => a.recipientUserId === "sp2") && later.alerts.every(a => a.title === urgentRow.title));
    const moved = fixture([{ ...urgentRow, recipientUserId: "former" }]);
    assert.ok(await handOverScreening(moved.tx, source, now));
    assert.deepEqual(moved.alerts.map(a => [a.recipientUserId, a.title]), [["advisor", urgentRow.title]]);
  });

  it("HRS-N02 uses development staff first, admin only if absent", async () => {
    for (const staff of [[user("sd")], []]) {
      const { tx, alerts } = fixture(undefined, staff, false);
      assert.equal((await recordHighRiskScreening(source, tx, now)).mode, "notify_staff_unassigned");
      assert.deepEqual(alerts.map(a => a.recipientUserId), [staff.length ? "sd" : "admin"]);
    }
  });

  it("8Q and 9Q results keep separate StudentAssessment ids", async () => {
    const { tx, alerts } = fixture();
    await createScreeningAlerts(tx, "first", "student", 1, "Q8");
    await createScreeningAlerts(tx, "second", "student", 10, "Q9");
    assert.deepEqual(alerts.map(a => [a.sourceType, a.sourceId]), [
      ["StudentAssessment", "first"], ["StudentAssessment", "second"],
    ]);
  });

  it("skips early, too frequent, just acknowledged and exhausted groups", async () => {
    for (const state of [
      { dueAt: new Date(+now + 1) },
      { escalationCount: 1, lastEscalatedAt: new Date(+now - HOUR_MS + 1) },
      { escalationCount: 3, lastEscalatedAt: new Date(+now - 167 * HOUR_MS) }, { acknowledgedAt: now }, { acknowledgedAt: new Date(+now - HOUR_MS + 1) },
    ]) {
      const { tx, alerts } = fixture([{ ...original, ...state }]);
      assert.equal(await claimScreeningReminder(tx, source, now, HOUR_MS), undefined);
      assert.equal(alerts.length, 0);
    }
  });

  it("acknowledging only delays the reminder by one interval", async () => {
    const { tx, alerts } = fixture([original, {
      ...original, isEscalation: true, recipientUserId: "sd", acknowledgedAt: new Date(+now - HOUR_MS),
    }]);
    assert.ok(await claimScreeningReminder(tx, source, now, HOUR_MS));
    assert.equal(alerts.length, 2);
  });

  it("keeps reminding every week after the third round", async () => {
    const { tx, alerts } = fixture([{ ...original, createdAt: new Date(+now - 20 * 24 * HOUR_MS), escalationCount: 3, lastEscalatedAt: new Date(+now - 168 * HOUR_MS) }]);
    assert.ok(await claimScreeningReminder(tx, source, now, HOUR_MS));
    assert.ok(alerts.every(a => a.escalationCount === 4));
  });

  it("drops results too old for the review queue", async () => {
    const { tx, alerts } = fixture([{ ...original, createdAt: new Date(+now - 91 * 24 * HOUR_MS) }]);
    assert.equal(await claimScreeningReminder(tx, source, now, HOUR_MS), undefined);
    assert.equal(alerts.length, 0);
  });

  it("reminds the current advisor instead of the one told first, and the specialist on the case", async () => {
    const { tx, alerts } = fixture([{ ...original, recipientUserId: "former" }], undefined, undefined, undefined, ["mh"]);
    assert.ok(await claimScreeningReminder(tx, source, now, HOUR_MS));
    assert.deepEqual(alerts.map(a => a.recipientUserId).sort(), ["advisor", "mh", "sd"]);
  });

  it("tells the specialist already on the case about a new high result", async () => {
    const { tx, alerts } = fixture(undefined, undefined, undefined, undefined, ["mh"]);
    await recordHighRiskScreening(source, tx, now);
    assert.deepEqual(alerts.map(a => a.recipientUserId), ["advisor", "mh"]);
  });

  it("medium results always reach someone and wait a week between reminders", async () => {
    for (const assigned of [true, false]) {
      const { tx, alerts } = fixture(undefined, undefined, assigned);
      await createSurveyScreeningAlerts(tx, { studentId: "student", responseId: "result", riskLevel: "MEDIUM" });
      assert.deepEqual(alerts.map(a => [a.recipientUserId, a.type]), [[assigned ? "advisor" : "sd", "ADVISOR_FOLLOW_UP"]]);
    }
    const medium = { ...original, type: "ADVISOR_FOLLOW_UP" as const, escalationCount: 1 };
    for (const [state, due] of [
      [{ lastEscalatedAt: new Date(+now - 167 * HOUR_MS) }, false],
      [{ lastEscalatedAt: new Date(+now - 168 * HOUR_MS) }, true],
      [{ escalationCount: 3, lastEscalatedAt: new Date(+now - 800 * HOUR_MS) }, false],
    ] as const) {
      const { tx, alerts } = fixture([{ ...medium, ...state }]);
      assert.equal(Boolean(await claimScreeningReminder(tx, source, now, HOUR_MS)), due);
      assert.deepEqual(alerts.map(a => a.recipientUserId), due ? ["advisor"] : []);
    }
  });

  it("hands an open result to a new advisor once, keeping its reminder round", async () => {
    const round = { recipientUserId: "former", escalationCount: 2, lastEscalatedAt: new Date(+now - HOUR_MS) };
    const { tx, alerts } = fixture([{ ...original, ...round }]);
    assert.ok(await handOverScreening(tx, source, now));
    assert.deepEqual(alerts.map(a => [a.recipientUserId, a.escalationCount, a.lastEscalatedAt]), [["advisor", 2, round.lastEscalatedAt]]);
    assert.equal(await handOverScreening(fixture().tx, source, now), undefined);
    assert.equal(await handOverScreening(fixture([{ ...original, ...round }], undefined, undefined, true).tx, source, now), undefined);
  });

  it("stops once someone followed up", async () => {
    const { tx, alerts } = fixture(undefined, undefined, undefined, true);
    assert.equal(await claimScreeningReminder(tx, source, now, HOUR_MS), undefined);
    assert.equal(alerts.length, 0);
  });

  it("two processes reading the same due group produce one batch and defer email", async t => {
    const { tx, alerts } = fixture(undefined, [user("advisor"), user("sd")]);
    const deliveries: string[] = [];
    const messages: string[] = [];
    const errors: unknown[][] = [];
    t.mock.method(logger, "error", (...args: unknown[]) => errors.push(args));
    t.mock.method(getEmailProvider(), "send", async ({ to, subject, text }: Record<string, string>) => {
      deliveries.push(to);
      messages.push(subject + text);
      if (to.startsWith("advisor")) throw new Error("synthetic");
      return { ok: true };
    });
    const sends = await Promise.all([1, 2].map(() => claimScreeningReminder(tx, source, now, HOUR_MS)));
    assert.equal(sends.filter(Boolean).length, 1);
    assert.deepEqual(alerts.map(a => a.recipientUserId).sort(), ["advisor", "sd"]);
    assert.ok(alerts.every(a => a.sourceId === "result" && a.isEscalation && a.escalationCount === 1));
    assert.deepEqual(deliveries, []);
    await sends.find(Boolean)?.();
    assert.deepEqual(errors, [["notifyManyUsers.email_no_result"]]);
    assert.ok(alerts.every(a => Number(a.dueAt) === +now + HOUR_MS));
    assert.doesNotMatch(messages.join(" "), /student|result|9Q|คะแนน|ความเสี่ยง/);
    assert.deepEqual(deliveries.sort(), ["advisor@example.invalid", "sd@example.invalid"]);
  });

  it("allows the third round exactly one interval later with admin fallback", async () => {
    const { tx, alerts } = fixture([{ ...original, escalationCount: 2, lastEscalatedAt: new Date(+now - HOUR_MS) }], []);
    assert.ok(await claimScreeningReminder(tx, source, now, HOUR_MS));
    assert.deepEqual(alerts.map(a => a.recipientUserId).sort(), ["admin", "advisor"]);
    assert.ok(alerts.every(a => a.escalationCount === 3));
  });
});
