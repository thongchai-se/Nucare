import assert from "node:assert/strict";
import { test } from "node:test";
import { EmergencyCaseStatus, type Prisma } from "@prisma/client";
import {
  canUpdateEmergencyCase,
  decideEmergencyCaseAccess,
  serializeEmergencyCaseForStaff,
  updateOwnedEmergencyCase,
} from "./mental-health-emergency-ownership";

const { OPEN, IN_PROGRESS, RESOLVED } = EmergencyCaseStatus;
const student = { id: "student", name: "Fixture", studentId: null, studyYear: 1, phone: "0800000000", guardianPhone: null, email: "fixture@example.test" };
const formatStudent = (row: { id: string; name: string; studentId: string | null; studyYear: number | null }) => ({
  id: row.id, name: row.name, studentId: row.studentId, year: String(row.studyYear),
});
const openedAt = new Date("2026-12-13T00:00:00Z");

function fixture(status: EmergencyCaseStatus, ownerUserId: string | null = null) {
  const row = { id: "case", status, ownerUserId, summary: "Private SOS text", openedAt, resolvedAt: null };
  const writes: { where: Prisma.EmergencyCaseWhereInput; data: Prisma.EmergencyCaseUpdateManyMutationInput }[] = [];
  const audits: Prisma.AuditLogUncheckedCreateInput[] = [];
  const tx = {
    emergencyCase: {
      async updateMany({ where, data }: (typeof writes)[number]) {
        writes.push({ where, data });
        if (where.id !== row.id || where.status !== row.status) return { count: 0 };
        if (where.ownerUserId !== undefined && where.ownerUserId !== row.ownerUserId) return { count: 0 };
        if (!where.OR?.some((allowed) => allowed.ownerUserId === row.ownerUserId)) return { count: 0 };
        Object.assign(row, data);
        return { count: 1 };
      },
      async findUniqueOrThrow() { return row; },
    },
    auditLog: { async create({ data }: { data: (typeof audits)[number] }) { audits.push(data); } },
  } as unknown as Prisma.TransactionClient;
  return { row, writes, audits, tx };
}

test("SOS claim persists without audit logs and serializes concurrent claim attempts", async () => {
  const { row, tx, writes, audits } = fixture(OPEN);
  const input = { id: row.id, status: OPEN, nextStatus: IN_PROGRESS, ipAddress: null };
  const [first, second] = await Promise.all([
    updateOwnedEmergencyCase(tx, { ...input, actorUserId: "first" }),
    updateOwnedEmergencyCase(tx, { ...input, actorUserId: "second" }),
  ]);
  assert.equal(first?.summary, row.summary);
  assert.equal(second, null);
  assert.equal(row.ownerUserId, "first");
  assert.ok(writes[0].data.ownerClaimedAt instanceof Date);
  assert.deepEqual(writes[0].where.OR, [{ ownerUserId: null }, { ownerUserId: "first" }]);
  assert.deepEqual(audits.map(({ action, description }) => [action, description]), [
    ["mental-health.emergency.update-status", "status=IN_PROGRESS"],
  ]);
  audits.length = 0;
  assert.equal(decideEmergencyCaseAccess(row.status, row.ownerUserId, "first"), "owner");
  assert.equal(decideEmergencyCaseAccess(row.status, row.ownerUserId, "second"), "denied");
});

test("a deleted owner's SOS can be taken over and only the new owner can close", async () => {
  const { row, tx, audits } = fixture(IN_PROGRESS);
  const access = decideEmergencyCaseAccess(row.status, row.ownerUserId, "new");
  assert.equal(access, "claimable");
  assert.equal(canUpdateEmergencyCase(IN_PROGRESS, RESOLVED, access), false);
  assert.equal(canUpdateEmergencyCase(IN_PROGRESS, IN_PROGRESS, access), true);
  const input = { id: row.id, status: IN_PROGRESS, ipAddress: null };
  assert.equal(await updateOwnedEmergencyCase(tx, { ...input, nextStatus: RESOLVED, actorUserId: "old" }), null);
  assert.equal((await updateOwnedEmergencyCase(tx, { ...input, nextStatus: IN_PROGRESS, actorUserId: "new" }))?.summary, row.summary);
  assert.equal(audits[0].description, "status=IN_PROGRESS op=takeover");
  assert.equal(await updateOwnedEmergencyCase(tx, { ...input, nextStatus: RESOLVED, actorUserId: "old" }), null);
  assert.equal((await updateOwnedEmergencyCase(tx, { ...input, nextStatus: RESOLVED, actorUserId: "new" }))?.status, RESOLVED);
  assert.equal(audits[1].action, "mental-health.emergency.resolve");
});

test("the SOS queue and direct close only return a summary to the owner", async () => {
  const { row, tx } = fixture(OPEN);
  assert.equal(serializeEmergencyCaseForStaff({ ...row, student }, "claimable", formatStudent)?.summary, null);
  assert.equal(serializeEmergencyCaseForStaff({ ...row, student }, "denied", formatStudent), null);
  assert.equal(serializeEmergencyCaseForStaff({ ...row, student }, "owner", formatStudent)?.summary, row.summary);
  const claimable = serializeEmergencyCaseForStaff({ ...row, student }, "claimable", formatStudent);
  assert.equal(claimable?.contact, null);
  assert.ok(!JSON.stringify(claimable).includes(student.phone));
  assert.deepEqual(
    serializeEmergencyCaseForStaff({ ...row, student }, "owner", formatStudent)?.contact,
    { phone: student.phone, guardianPhone: null, email: student.email },
  );
  assert.equal((await updateOwnedEmergencyCase(tx, {
    id: row.id, status: OPEN, nextStatus: RESOLVED, actorUserId: "staff", ipAddress: null,
  }))?.summary, null);
});
