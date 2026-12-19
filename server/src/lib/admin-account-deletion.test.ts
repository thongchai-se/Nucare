import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Prisma, PrismaClient, Role } from "@prisma/client";
import { deleteAdminManagedAccount } from "./admin-account-deletion";

const student = {
  id: "target",
  role: Role.STUDENT as Role,
  additionalRoles: [] as Role[],
  isActive: true,
  studentId: "student-001" as string | null,
  employeeId: null,
};
const defaultInput = { userId: student.id, actorUserId: "admin", studentOnly: false };

/** จำลองประวัติรายประเภทและบันทึกลำดับการอ่านกับการลบใน transaction */
function mockDatabase({
  account = student,
  historyKey,
  hasAlert = false,
  activeAdmins = 2,
  failAudit = false,
}: {
  account?: typeof student | null;
  historyKey?: keyof Prisma.UserWhereInput;
  hasAlert?: boolean;
  activeAdmins?: number;
  failAudit?: boolean;
} = {}) {
  const operations: string[] = [];
  const tx = {
    async $queryRaw(query: TemplateStringsArray, id?: string) {
      if (query[0].includes("pg_advisory_xact_lock")) {
        operations.push("admin-lock");
        return;
      }
      assert.equal(id, student.id);
      operations.push("lock");
    },
    user: {
      async findUnique() {
        operations.push("account");
        return account;
      },
      async count() {
        operations.push("admin-count");
        return activeAdmins;
      },
      async findFirst(args: { where: Prisma.UserWhereInput }) {
        operations.push("history");
        assert.equal(args.where.id, student.id);
        return historyKey && args.where.OR?.some((condition) => historyKey in condition)
          ? { id: student.id }
          : null;
      },
      async delete(args: { where: { id: string } }) {
        operations.push("delete");
        assert.equal(args.where.id, student.id);
      },
    },
    alert: {
      async findFirst(args: { where: { studentId: string } }) {
        operations.push("alert");
        assert.equal(args.where.studentId, student.id);
        return hasAlert ? { id: "alert" } : null;
      },
    },
    auditLog: {
      async updateMany() { operations.push("anonymize"); },
      async create({ data }: { data: Prisma.AuditLogUncheckedCreateInput }) {
        operations.push("audit");
        assert.equal(data.actorUserId, defaultInput.actorUserId);
        assert.equal(data.entityId, null);
        assert.equal(data.action, "admin.student.delete");
        if (failAudit) {
          throw new Error("Audit unavailable");
        }
      },
    },
  };
  const db = {
    async $transaction(run: (transaction: typeof tx) => Promise<unknown>, options: { isolationLevel: string }) {
      assert.equal(options.isolationLevel, Prisma.TransactionIsolationLevel.ReadCommitted);
      return run(tx);
    },
  } as unknown as Pick<PrismaClient, "$transaction">;
  return { db, operations };
}

describe("admin account deletion", () => {
  it("blocks both student and generic deletion when a survey response exists", async () => {
    for (const studentOnly of [true, false]) {
      const { db, operations } = mockDatabase({ historyKey: "surveyResponses" });
      assert.deepEqual(await deleteAdminManagedAccount(db, { ...defaultInput, studentOnly }), {
        outcome: "has-records",
      });
      assert.deepEqual(operations, ["admin-lock", "lock", "account", "history"]);
    }
  });

  it("preserves student histories when the account currently has a staff role", async () => {
    const account = { ...student, role: Role.ADVISOR, studentId: null };
    for (const historyKey of [
      "studentConsultationRequests",
      "mentalHealthAppointmentsAsStudent",
      "studentInstructorAssignments",
      "surveyAssignments",
      "wellnessTrendHits",
      "studentChatMemories",
      "ephemeralChatSessionsAsStudent",
    ] as const) {
      const { db } = mockDatabase({ account, historyKey });
      assert.deepEqual(await deleteAdminManagedAccount(db, defaultInput), { outcome: "has-records" });
    }
  });

  it("preserves students with received alerts, case alerts, or privacy requests", async () => {
    for (const options of [
      { historyKey: "receivedAlerts" },
      { historyKey: "healthDataConsents" },
      { historyKey: "erasureRequests" },
      { hasAlert: true },
    ] as const) {
      const { db } = mockDatabase(options);
      assert.deepEqual(await deleteAdminManagedAccount(db, defaultInput), { outcome: "has-records" });
    }
  });

  it("detaches audit history before deleting an account under the row lock", async () => {
    const { db, operations } = mockDatabase({ historyKey: "auditLogs" });
    assert.deepEqual(await deleteAdminManagedAccount(db, defaultInput), {
      outcome: "deleted", deletedId: student.id,
    });
    assert.deepEqual(operations, ["admin-lock", "lock", "account", "history", "alert", "anonymize", "anonymize", "delete", "audit"]);
  });

  it("rejects the transaction callback if the audit write fails", async () => {
    const { db, operations } = mockDatabase({ failAudit: true });
    await assert.rejects(deleteAdminManagedAccount(db, defaultInput), /Audit unavailable/);
    assert.deepEqual(operations, ["admin-lock", "lock", "account", "history", "alert", "anonymize", "anonymize", "delete", "audit"]);
  });

  it("returns not found for an absent account or staff on the student-only route", async () => {
    for (const account of [null, { ...student, role: Role.ADVISOR }]) {
      const { db, operations } = mockDatabase({ account });
      assert.deepEqual(await deleteAdminManagedAccount(db, { ...defaultInput, studentOnly: true }), {
        outcome: "not-found",
      });
      assert.deepEqual(operations, ["admin-lock", "lock", "account"]);
    }
  });

  it("blocks deleting yourself or the last active administrator with an additional admin role", async () => {
    const { db, operations } = mockDatabase({
      account: { ...student, role: Role.ADVISOR, additionalRoles: [Role.ADMIN] },
      activeAdmins: 1,
    });
    assert.deepEqual(await deleteAdminManagedAccount(db, { ...defaultInput, actorUserId: student.id }), {
      outcome: "self",
    });
    assert.deepEqual(operations, []);
    assert.deepEqual(await deleteAdminManagedAccount(db, defaultInput), { outcome: "last-admin" });
    assert.deepEqual(operations, ["admin-lock", "lock", "account", "admin-count"]);
  });
});
