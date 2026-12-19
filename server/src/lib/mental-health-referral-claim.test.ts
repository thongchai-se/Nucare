import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { dueSpecialistRequests, openSpecialistRequest, specialistRoleWhere } from "./specialist-request-escalation";
import { escalationHours, HOUR_MS } from "./escalation-config";
import { getEmailProvider } from "./email";
import { type Prisma, ReferralStatus } from "@prisma/client";
import { canTransitionMentalHealthReferralStatus } from "./mental-health-referral-status";

describe("mental-health concurrent claim rules", () => {
  it("MHC-01 รับเคสได้เฉพาะจาก PENDING และปิดจาก ACCEPTED", () => {
    assert.equal(
      canTransitionMentalHealthReferralStatus(ReferralStatus.PENDING, ReferralStatus.ACCEPTED),
      true
    );
    assert.equal(
      canTransitionMentalHealthReferralStatus(ReferralStatus.ACCEPTED, ReferralStatus.ACCEPTED),
      false
    );
    assert.equal(
      canTransitionMentalHealthReferralStatus(ReferralStatus.CLOSED, ReferralStatus.ACCEPTED),
      false
    );
  });
});

describe("specialist team opening", () => {
  const now = new Date("2026-12-19T10:00:00Z");
  const cutoff = new Date(+now - escalationHours().specialist * HOUR_MS);

  it("MHC-02 only pending, unclaimed direct requests at the deadline or with an unavailable specialist qualify", () => {
    const where = dueSpecialistRequests(now);
    assert.equal(where.advisorId, null);
    assert.equal(where.status, "PENDING");
    assert.equal(where.target, "COUNSELING_CENTER");
    assert.equal(where.acceptedByUserId, null);
    assert.equal(where.openedToTeamAt, null);
    assert.deepEqual(where.OR?.[0], { requestedSpecialistId: { not: null }, createdAt: { lte: cutoff } });
    assert.deepEqual(where.OR?.[1], { requestedSpecialist: { is: { NOT: specialistRoleWhere } } });
    assert.equal(specialistRoleWhere.isActive, true);
    assert.equal(where.OR?.[2].requestedSpecialistId, null);
  });

  it("MHC-03 deactivation opens early once, with team and student email deferred", async t => {
    const alerts: Prisma.AlertCreateManyInput[] = [];
    const emails: string[] = [];
    const user = (id: string) => ({ id, email: id + "@example.invalid" });
    t.mock.method(getEmailProvider(), "send", async ({ to }: { to: string }) => {
      emails.push(to);
      return { ok: true };
    });
    let opened: Date | null = null;
    let isActive = true;
    const tx = {
      caseReferral: {
        updateManyAndReturn: async ({ where, data }: Prisma.CaseReferralUpdateManyAndReturnArgs) => {
          assert.deepEqual(where, { id: "direct", ...dueSpecialistRequests(now) });
          if (opened !== where?.openedToTeamAt || isActive) return [];
          opened = data.openedToTeamAt as Date;
          return [{ studentId: "student" }];
        },
      },
      user: {
        findMany: async ({ where }: Prisma.UserFindManyArgs) => {
          assert.deepEqual(where, specialistRoleWhere);
          return [user("one"), user("two")];
        },
        findFirst: async () => user("student"),
      },
      alert: {
        createMany: async ({ data }: { data: Prisma.AlertCreateManyInput[] }) => {
          alerts.push(...data);
          return { count: data.length };
        },
      },
    } as unknown as Prisma.TransactionClient;
    assert.equal(await openSpecialistRequest(tx, "direct", now), undefined);
    assert.equal(alerts.length, 0);
    isActive = false;
    const sends = await Promise.all([1, 2].map(() => openSpecialistRequest(tx, "direct", now)));
    assert.equal(opened, now);
    assert.equal(sends.filter(Boolean).length, 1);
    assert.deepEqual(alerts.map(a => [a.recipientUserId, a.type]), [
      ["one", "REFERRAL_RECEIVED"], ["two", "REFERRAL_RECEIVED"], ["student", "ADVISOR_FOLLOW_UP"],
    ]);
    assert.deepEqual(emails, []);
    await sends.find(Boolean)?.();
    assert.deepEqual(emails.sort(), ["one@example.invalid", "student@example.invalid", "two@example.invalid"]);
  });
});
