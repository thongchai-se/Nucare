import assert from "node:assert/strict";
import { describe, it, type TestContext } from "node:test";
import { useFakePrisma } from "../test-support/fake-prisma";
import { HEALTH_DATA_CONSENT_VERSION } from "./health-data-consent";
import {
  OpenConsultationError, purgeExpiredOpenConsultations, referIdentifiedRoomToHospital, sendOpenConsultationMessage,
} from "./open-consultation";

const student = { id: "student", author: "STUDENT" as const };
const specialist = { id: "mh", author: "SPECIALIST" as const };
const input = { roomId: "room", body: "ข้อความสมมติ", clientMessageId: "m1" };

function setup(t: TestContext, state: { granted?: boolean; lastSequence?: number | null; messageSequence?: number }) {
  const writes: any[] = [];
  useFakePrisma(t, {
    healthDataConsent: { findFirst: async () => ({ version: HEALTH_DATA_CONSENT_VERSION, granted: state.granted ?? true, createdAt: new Date() }) },
    openConsultationRoom: {
      updateManyAndReturn: async (args) => { writes.push(["claim", args]); return state.lastSequence === null ? [] : [{ lastSequence: state.lastSequence ?? 3, mode: "IDENTIFIED" }]; },
      update: async (args) => { writes.push(["undo", args]); return { id: "room" }; },
    },
    openConsultationMessage: { upsert: async (args) => { writes.push(["message", args]); return { sequence: state.messageSequence ?? 3 }; } },
    auditLog: { create: async ({ data }) => { writes.push(["audit", data]); return data; } },
  });
  return writes;
}

describe("open consultation messages", () => {
  it("OC-10 บันทึกข้อความในห้องของตนที่จับคู่แล้ว", async (t) => {
    const writes = setup(t, {});
    await sendOpenConsultationMessage(student, input);
    assert.deepEqual(writes.map(([kind]) => kind), ["claim", "message", "audit"]);
    const { action, actorUserId, entityId } = writes[2][1];
    assert.deepEqual([action, actorUserId, entityId], ["consultation-room.message", "student", "room"]);
    assert.equal(JSON.stringify(writes[2][1]).includes("ข้อความสมมติ"), false);
    assert.deepEqual(writes[0][1].where.AND, [{ specialistId: { not: null } }, { studentId: "student" }]);
    assert.deepEqual(writes[1][1].create, { roomId: "room", author: "STUDENT", clientMessageId: "m1", sequence: 3, body: "ข้อความสมมติ" });
  });

  it("OC-11 ส่งซ้ำคืนตัวนับและไม่สร้างข้อความใหม่", async (t) => {
    const writes = setup(t, { lastSequence: 4, messageSequence: 2 });
    await sendOpenConsultationMessage(specialist, input);
    assert.deepEqual(writes.map(([kind]) => kind), ["claim", "message", "undo"]);
    assert.deepEqual(writes[2][1].data, { lastSequence: { decrement: 1 } });
    assert.deepEqual(writes[1][1].update, {});
  });

  it("OC-12 ห้องที่ไม่ใช่ของตนหรือปิดแล้วส่งไม่ได้", async (t) => {
    const writes = setup(t, { lastSequence: null });
    await assert.rejects(sendOpenConsultationMessage(specialist, input), (e: unknown) => e instanceof OpenConsultationError && e.status === 404);
    assert.deepEqual(writes.map(([kind]) => kind), ["claim"]);
  });

  it("OC-13 นักศึกษาที่ถอนความยินยอมส่งข้อความไม่ได้", async (t) => {
    const writes = setup(t, { granted: false });
    await assert.rejects(sendOpenConsultationMessage(student, input), /ยินยอม/);
    assert.equal(writes.length, 0);
  });

  it("OC-14 ส่งต่อโรงพยาบาลปิดห้องและเพิ่มยอดรายวัน เฉพาะห้องระบุตัวตนของตน", async (t) => {
    let count = 1;
    let args: any;
    const totals: any[] = [];
    const audits: string[] = [];
    useFakePrisma(t, {
      auditLog: { create: async ({ data }) => { audits.push(data.action); return data; } },
      openConsultationRoom: { updateMany: async (input) => { args = input; return { count }; } },
      identifiedConsultationDailyTotal: { upsert: async (input) => { totals.push(input); return {}; } },
    });
    await referIdentifiedRoomToHospital("mh", "room");
    assert.deepEqual([args.where.specialistId, args.where.mode, args.data.hospitalReferred, args.data.closingBy], ["mh", "IDENTIFIED", true, "SPECIALIST"]);
    assert.deepEqual(totals[0].update, { hospitalCount: { increment: 1 } });
    count = 0;
    await assert.rejects(referIdentifiedRoomToHospital("mh", "room"), (e: unknown) => e instanceof OpenConsultationError && e.status === 404);
    assert.equal(totals.length, 1);
    assert.deepEqual(audits, ["consultation-room.hospital-referral"]);
  });

  it("OC-15 ล้างเฉพาะห้องที่หมดอายุและคืนจำนวน", async (t) => {
    const now = new Date("2026-12-20T00:00:00Z");
    let where: unknown;
    useFakePrisma(t, { openConsultationRoom: { deleteMany: async (args) => { where = args.where; return { count: 2 }; } } });
    assert.equal(await purgeExpiredOpenConsultations(now), 2);
    assert.deepEqual(where, { expiresAt: { lte: now } });
  });
});
