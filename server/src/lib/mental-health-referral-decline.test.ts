import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Prisma } from "@prisma/client";
import { getEmailProvider } from "./email";
import { openSpecialistRequest } from "./specialist-request-escalation";
import {
  everySpecialistDeclined,
  mergeDeclinedUserIds,
  returnDeclinedReferralToQueue,
} from "./mental-health-referral-decline";

describe("mental-health referral decline (partial hide)", () => {
  it("MHD-01 ยังไม่ครบเมื่อยังมีผู้เชี่ยวชาญที่ยังไม่ปฏิเสธ", () => {
    assert.equal(
      everySpecialistDeclined({
        activeExpertIds: ["e1", "e2", "e3"],
        declinedUserIds: ["e1"],
      }),
      false
    );
    assert.equal(
      everySpecialistDeclined({
        activeExpertIds: ["e1", "e2"],
        declinedUserIds: ["e1"],
      }),
      false
    );
  });

  it("MHD-02 ครบเมื่อผู้เชี่ยวชาญที่ยังใช้งานปฏิเสธครบ", () => {
    assert.equal(
      everySpecialistDeclined({
        activeExpertIds: ["e1", "e2"],
        declinedUserIds: ["e2", "e1"],
      }),
      true
    );
    assert.equal(
      everySpecialistDeclined({
        activeExpertIds: ["e1"],
        declinedUserIds: ["e1"],
      }),
      true
    );
  });

  it("MHD-03 ไม่นับผู้เชี่ยวชาญที่ไม่ได้ใช้งานแล้ว และรวมรายการปฏิเสธไม่ซ้ำ", () => {
    assert.equal(
      everySpecialistDeclined({
        activeExpertIds: ["e2"],
        declinedUserIds: ["e1", "e2"],
      }),
      true
    );
    assert.equal(
      everySpecialistDeclined({
        activeExpertIds: [],
        declinedUserIds: ["e1"],
      }),
      true
    );
    assert.deepEqual(mergeDeclinedUserIds(["e1", "e1"], "e2").sort(), ["e1", "e2"]);
    assert.deepEqual(mergeDeclinedUserIds(["e1"], "e1"), ["e1"]);
  });
});

it("MHD-04 only the selected specialist can open immediately on decline without closing the request", async () => {
  const now = new Date();
  const tx = {
    caseReferral: {
      updateManyAndReturn: async ({ where, data }: Prisma.CaseReferralUpdateManyAndReturnArgs) => {
        assert.equal(where?.status, "PENDING");
        assert.equal(where?.openedToTeamAt, null);
        assert.equal(where?.advisorId, null);
        assert.equal(where?.target, "COUNSELING_CENTER");
        assert.equal(where?.OR, undefined);
        assert.deepEqual(data, { openedToTeamAt: now });
        return where?.requestedSpecialistId === "chosen" ? [{ studentId: "student" }] : [];
      },
    },
    user: { findMany: async ({ where }: Prisma.UserFindManyArgs) => { assert.deepEqual(where?.id, { not: "chosen" }); return []; }, findFirst: async () => ({ id: "student", email: null }) },
    alert: { createMany: async () => ({ count: 1 }) },
  } as unknown as Prisma.TransactionClient;
  assert.equal(await openSpecialistRequest(tx, "r", now, "other"), undefined);
  assert.ok(await openSpecialistRequest(tx, "r", now, "chosen"));
});

it("MHD-05 returns a case nobody took to the queue and tells everyone who must coordinate", async (t) => {
  const mails: string[] = [];
  t.mock.method(getEmailProvider(), "send", async ({ to, subject, text }: Record<string, string>) => {
    mails.push(`${to} ${subject} ${text}`);
    return { ok: true };
  });
  const user = (id: string) => ({ id, email: `${id}@example.invalid` });
  const created: Prisma.AlertCreateManyInput[] = [];
  const now = new Date();
  let cleared = 0;
  const tx = {
    caseReferralDecline: { deleteMany: async ({ where }: Prisma.CaseReferralDeclineDeleteManyArgs) => {
      assert.deepEqual(where, { referralId: "r" });
      cleared++;
    } },
    caseReferral: {
      updateMany: async ({ data }: Prisma.CaseReferralUpdateManyArgs) => { assert.deepEqual(data, { openedToTeamAt: now }); },
      findUniqueOrThrow: async () => ({ studentId: "student", advisorId: "sender", isUrgent: true, student: { name: "ชื่อสมมติ" } }),
    },
    alert: {
      updateMany: async () => ({ count: 0 }),
      createMany: async ({ data }: { data: Prisma.AlertCreateManyInput[] }) => { created.push(...data); return { count: data.length }; },
    },
    user: {
      findMany: async () => [user("staff"), user("sender"), user("actor")],
      findFirst: async ({ where }: Prisma.UserFindFirstArgs) => user(String(where?.id)),
    },
  } as unknown as Prisma.TransactionClient;

  const send = await returnDeclinedReferralToQueue(tx, "r", "actor", now);
  assert.equal(cleared, 1);
  assert.deepEqual(created.map((row) => [row.recipientUserId, row.priority ?? null, row.isEscalation ?? false]), [
    ["staff", "CRITICAL", true], ["sender", "CRITICAL", true], ["student", null, false],
  ]);
  assert.match(created[0].title, /ชื่อสมมติ/);
  assert.equal(mails.length, 0);
  await send();
  assert.equal(mails.length, 3);
  assert.doesNotMatch(mails.join(" "), /ชื่อสมมติ/);
});
