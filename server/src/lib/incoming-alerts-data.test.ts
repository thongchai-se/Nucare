import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Prisma } from "@prisma/client";
import { fakeDb } from "../test-support/fake-prisma";
import { closeIncomingAlerts, MatterChangedError } from "./incoming-alerts";

const now = new Date("2026-12-20T09:00:00Z");
const input = { actorUserId: "advisor", studentId: "student", note: "ติดตามแล้ว", now };

function setup(count: number) {
  const writes: any[] = [];
  const audits: any[] = [];
  const tx = fakeDb<Prisma.TransactionClient>({
    alert: { updateMany: async (args) => { writes.push(args); return { count }; } },
    auditLog: { create: async ({ data }) => { audits.push(data); return {}; } },
  });
  return { tx, writes, audits };
}

describe("close incoming alerts", () => {
  it("IA-01 ปิดเฉพาะเรื่องของผู้ใช้และนักศึกษานั้น รับเรื่องให้พร้อมกัน และเขียน audit ต่อเรื่อง", async () => {
    const { tx, writes, audits } = setup(2);
    await closeIncomingAlerts(tx, { ...input, ids: ["a", "b", "a"] });
    assert.deepEqual(writes[0].where.acknowledgedAt, null);
    assert.deepEqual([writes[1].where.recipientUserId, writes[1].where.studentId, writes[1].where.id], ["advisor", "student", { in: ["a", "b"] }]);
    assert.deepEqual(writes[1].data, { status: "CLOSED", closedAt: now, resolutionNote: "ติดตามแล้ว" });
    assert.deepEqual(audits.map((a) => a.entityId), ["a", "b"]);
  });

  it("IA-02 เรื่องที่ปิดไปแล้วหรือไม่ใช่ของตนทำให้ล้ม และรายการว่างไม่เขียนอะไร", async () => {
    const stale = setup(1);
    await assert.rejects(closeIncomingAlerts(stale.tx, { ...input, ids: ["a", "b"] }), MatterChangedError);
    assert.equal(stale.audits.length, 0);
    const empty = setup(0);
    await closeIncomingAlerts(empty.tx, { ...input, ids: [] });
    assert.equal(empty.writes.length, 0);
  });
});
