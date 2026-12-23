import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { emailTeamIfStillWaiting } from "./waiting-room-email";

const now = new Date("2026-12-23T03:00:00Z");
const team = [{ id: "mh-1", email: "mh1@kku.example" }, { id: "mh-2", email: null }];

type Room = { id: string; specialistId: string | null; closingBy: string | null; expiresAt: Date };

/** ฐานจำลองที่กรองตามเงื่อนไขจริงของคำสั่ง เพื่อให้เทสต์พังเมื่อเงื่อนไขหาย */
const fakeDb = (room: Room | null) => {
  const recipientQueries: unknown[] = [];
  return {
    recipientQueries,
    db: {
      openConsultationRoom: {
        findFirst: async ({ where }: { where: { id: string; specialistId: null; closingBy: null; expiresAt: { gt: Date } } }) =>
          room && room.id === where.id && room.specialistId === where.specialistId &&
          room.closingBy === where.closingBy && room.expiresAt > where.expiresAt.gt ? { id: room.id } : null,
      },
      user: { findMany: async (query: unknown) => { recipientQueries.push(query); return team; } },
    } as never,
  };
};

const waiting: Room = { id: "room-1", specialistId: null, closingBy: null, expiresAt: new Date(now.getTime() + 60_000) };

describe("waiting consultation room email", () => {
  it("WRE-01 emails the mental health team when nobody has taken the room", async () => {
    const { db, recipientQueries } = fakeDb(waiting);
    const sent: Array<{ users: unknown; email: { subject: string; text: string } }> = [];
    await emailTeamIfStillWaiting("room-1", { db, now, send: async (users, email) => { sent.push({ users, email }); } });
    assert.equal(sent.length, 1);
    assert.deepEqual(sent[0].users, team);
    assert.match(JSON.stringify(recipientQueries[0]), /MENTAL_HEALTH/);
    // อีเมลต้องไม่มีสิ่งที่โยงถึงนักศึกษาหรือห้อง
    assert.ok(!/room-1|ไม่ระบุตัวตน|ANONYMOUS/.test(sent[0].email.subject + sent[0].email.text));
  });

  it("WRE-02 stays silent when the room was taken, is closing, has expired or is gone", async () => {
    for (const room of [
      { ...waiting, specialistId: "mh-1" },
      { ...waiting, closingBy: "STUDENT" },
      { ...waiting, expiresAt: now },
      null,
    ]) {
      const { db } = fakeDb(room);
      await emailTeamIfStillWaiting("room-1", { db, now, send: async () => assert.fail("must not send") });
    }
  });
});
