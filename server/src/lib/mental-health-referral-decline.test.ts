import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Prisma } from "@prisma/client";
import { openSpecialistRequest } from "./specialist-request-escalation";
import {
  mergeDeclinedUserIds,
  shouldCloseReferralAfterDeclines,
} from "./mental-health-referral-decline";

describe("mental-health referral decline (partial hide)", () => {
  it("MHD-01 ยังไม่ปิดเมื่อยังมีผู้เชี่ยวชาญที่ยังไม่ปฏิเสธ", () => {
    assert.equal(
      shouldCloseReferralAfterDeclines({
        activeExpertIds: ["e1", "e2", "e3"],
        declinedUserIds: ["e1"],
      }),
      false
    );
    assert.equal(
      shouldCloseReferralAfterDeclines({
        activeExpertIds: ["e1", "e2"],
        declinedUserIds: ["e1"],
      }),
      false
    );
  });

  it("MHD-02 ปิดเมื่อผู้เชี่ยวชาญที่ยังใช้งานปฏิเสธครบ", () => {
    assert.equal(
      shouldCloseReferralAfterDeclines({
        activeExpertIds: ["e1", "e2"],
        declinedUserIds: ["e2", "e1"],
      }),
      true
    );
    assert.equal(
      shouldCloseReferralAfterDeclines({
        activeExpertIds: ["e1"],
        declinedUserIds: ["e1"],
      }),
      true
    );
  });

  it("MHD-03 ไม่นับผู้เชี่ยวชาญที่ไม่ได้ใช้งานแล้ว และรวมรายการปฏิเสธไม่ซ้ำ", () => {
    assert.equal(
      shouldCloseReferralAfterDeclines({
        activeExpertIds: ["e2"],
        declinedUserIds: ["e1", "e2"],
      }),
      true
    );
    assert.equal(
      shouldCloseReferralAfterDeclines({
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
