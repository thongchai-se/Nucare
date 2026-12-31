import assert from "node:assert/strict";
import test from "node:test";
import type { OpenConsultationAuthor, OpenConsultationMode } from "@prisma/client";
import { HEALTH_DATA_CONSENT_VERSION } from "./health-data-consent";
import {
  OpenConsultationError,
  readOpenConsultation,
  revealOpenConsultationIdentity,
  serializeOpenConsultationRoom,
  startOpenConsultation,
} from "./open-consultation";
import { shouldSkipTrafficLogPath } from "./traffic-log";

const grantedConsent = {
  version: HEALTH_DATA_CONSENT_VERSION,
  granted: true,
  createdAt: new Date("2026-12-01T00:00:00.000Z"),
};

const defaultChatHours = {
  chatEnabled: true,
  chatDays: [1, 2, 3, 4, 5],
  chatStart: "08:30",
  chatEnd: "16:30",
};

type FakeRoom = {
  id: string;
  studentId: string;
  specialistId: string | null;
  mode: OpenConsultationMode;
  lastSequence: number;
  createdAt: Date;
  expiresAt: Date;
  closingBy: OpenConsultationAuthor | null;
  hospitalReferred: boolean;
};

function createConsultationFixture(initialRoom: FakeRoom | null, hours = defaultChatHours) {
  let room = initialRoom ? { ...initialRoom } : null;
  let createCalls = 0;
  const audits: Array<Record<string, unknown>> = [];
  let userLookupCalls = 0;
  let dailyAcceptedIncrements = 0;

  const db = {
    async $transaction<T>(fn: (tx: typeof txClient) => Promise<T>): Promise<T> {
      return fn(txClient);
    },
    siteSettings: {
      findUnique: async () => hours,
    },
    user: {
      findUnique: async ({ where }: { where: { id: string } }) => {
        userLookupCalls += 1;
        if (where.id === "student-1") return { name: "นักศึกษา ทดสอบ" };
        if (where.id === "specialist-1") return { name: "อ.ผู้เชี่ยวชาญ" };
        return null;
      },
    },
    openConsultationMessage: {
      findMany: async () => [
        {
          sequence: 1,
          author: "STUDENT" as const,
          body: "สวัสดีค่ะ",
          createdAt: new Date("2026-12-21T02:00:00.000Z"),
        },
      ],
    },
    openConsultationRoom: {
      findFirst: async ({ where }: { where?: Record<string, unknown> }) => {
        if (!room) return null;
        if (typeof where?.id === "string" && room.id !== where.id) return null;
        if (typeof where?.studentId === "string" && room.studentId !== where.studentId) return null;
        if (typeof where?.specialistId === "string" && room.specialistId !== where.specialistId) return null;
        if (where?.specialistId === null && room.specialistId !== null) return null;
        if (where?.closingBy === null && room.closingBy !== null) return null;
        const gt = (where?.expiresAt as { gt?: Date } | undefined)?.gt;
        if (gt && !(room.expiresAt > gt)) return null;
        return { ...room };
      },
      findUnique: async ({ where }: { where: { studentId?: string } }) => {
        if (!room || (where.studentId && room.studentId !== where.studentId)) return null;
        return { ...room };
      },
      deleteMany: async ({ where }: { where?: { studentId?: string; expiresAt?: { lte?: Date } } }) => {
        const lte = where?.expiresAt?.lte;
        if (room && (!where?.studentId || room.studentId === where.studentId) && (!lte || room.expiresAt <= lte)) {
          room = null;
          return { count: 1 };
        }
        return { count: 0 };
      },
      createMany: async ({ data }: { data: { studentId: string; mode: OpenConsultationMode; expiresAt: Date } }) => {
        createCalls += 1;
        if (!room) {
          room = {
            id: "created-room",
            studentId: data.studentId,
            specialistId: null,
            mode: data.mode,
            lastSequence: 0,
            createdAt: new Date("2026-12-21T02:00:00.000Z"),
            expiresAt: data.expiresAt,
            closingBy: null,
            hospitalReferred: false,
          };
          return { count: 1 };
        }
        return { count: 0 };
      },
      updateMany: async ({
        where,
        data,
      }: {
        where: {
          id: string;
          studentId: string;
          specialistId?: { not: null };
          mode: OpenConsultationMode;
          closingBy: null;
          expiresAt: { gt: Date };
        };
        data: { mode: OpenConsultationMode; expiresAt: Date };
      }) => {
        if (
          !room ||
          room.id !== where.id ||
          room.studentId !== where.studentId ||
          (where.specialistId && room.specialistId === null) ||
          room.mode !== where.mode ||
          room.closingBy !== null ||
          !(room.expiresAt > where.expiresAt.gt)
        ) {
          return { count: 0 };
        }
        room = { ...room, mode: data.mode, expiresAt: data.expiresAt };
        return { count: 1 };
      },
    },
  };

  const txClient = {
    $queryRaw: async () => [{ id: "locked" }],
    healthDataConsent: {
      findFirst: async () => grantedConsent,
    },
    siteSettings: db.siteSettings,
    openConsultationRoom: db.openConsultationRoom,
    auditLog: { create: async ({ data }: { data: Record<string, unknown> }) => { audits.push(data); return data; } },
    identifiedConsultationDailyTotal: {
      upsert: async () => {
        dailyAcceptedIncrements += 1;
        return {};
      },
    },
  };

  return {
    db,
    getRoom: () => room,
    getCreateCalls: () => createCalls,
    getUserLookupCalls: () => userLookupCalls,
    getDailyAcceptedIncrements: () => dailyAcceptedIncrements,
    audits,
  };
}

test("anonymous consultation DTO contains no participant account fields", () => {
  const row = {
    id: "room-1",
    mode: "ANONYMOUS" as const,
    studentId: "student-secret",
    specialistId: "staff-secret",
    createdAt: new Date(0),
    expiresAt: new Date(3_500),
    closingBy: "SPECIALIST" as const,
  };
  assert.deepEqual(serializeOpenConsultationRoom(row, "Known name", new Date(1_300)), {
    id: "room-1",
    mode: "ANONYMOUS",
    createdAt: row.createdAt,
    joined: true,
    peerName: null,
    closing: { author: "SPECIALIST", endsAt: row.expiresAt, remainingMs: 2_200 },
  });
});

test("identified consultation DTO reveals a name only once both participants are paired", () => {
  const room = {
    id: "room-1",
    mode: "IDENTIFIED" as const,
    createdAt: new Date(0),
    specialistId: null,
    expiresAt: new Date(20_000),
    closingBy: null,
  };
  assert.equal(serializeOpenConsultationRoom(room, "Known name").peerName, null);
  assert.equal(serializeOpenConsultationRoom(room, "Known name").closing, null);
  assert.equal(serializeOpenConsultationRoom({ ...room, specialistId: "staff" }, "Known name").peerName, "Known name");
});

test("dedicated consultation routes are excluded from account-linked traffic logs", () => {
  assert.equal(shouldSkipTrafficLogPath("/api/student/consultation-room?roomId=room"), true);
  assert.equal(shouldSkipTrafficLogPath("/api/student/consultation-room/reveal"), true);
  assert.equal(shouldSkipTrafficLogPath("/api/mental-health/consultation-room/messages"), true);
  assert.equal(shouldSkipTrafficLogPath("/api/mental-health/consultation-room/queue-status"), true);
  assert.equal(shouldSkipTrafficLogPath("/api/student/consultation-requests"), false);
});

test("startOpenConsultation refuses outside Bangkok service hours with 409 and creates no room", async () => {
  const closedFixture = createConsultationFixture(null);
  // วันเสาร์ 10:00 เวลาไทย (03:00 UTC)
  await assert.rejects(
    () =>
      startOpenConsultation("student-1", "ANONYMOUS", {
        now: new Date("2026-12-19T03:00:00.000Z"),
        db: closedFixture.db as never,
      }),
    (error: unknown) =>
      error instanceof OpenConsultationError &&
      error.status === 409 &&
      /นอกเวลาทำการ/.test(error.message),
  );
  assert.equal(closedFixture.getCreateCalls(), 0);
  assert.equal(closedFixture.getRoom(), null);

  // วันจันทร์ 16:30:00 เวลาไทยพอดี (09:30 UTC) — ปิดทำการแล้ว ต้องไม่สร้างห้อง
  await assert.rejects(
    () =>
      startOpenConsultation("student-1", "IDENTIFIED", {
        now: new Date("2026-12-21T09:30:00.000Z"),
        db: closedFixture.db as never,
      }),
    (error: unknown) => error instanceof OpenConsultationError && error.status === 409,
  );
  assert.equal(closedFixture.getCreateCalls(), 0);

  // วันจันทร์ 09:00 เวลาไทย (02:00 UTC) — เปิดทำการ สร้างห้องได้
  const openFixture = createConsultationFixture(null);
  const open = { now: new Date("2026-12-21T02:41:09.123Z"), db: openFixture.db as never, ipAddress: "203.0.113.9" };
  assert.equal(await startOpenConsultation("student-1", "ANONYMOUS", open), "created-room");
  assert.equal(openFixture.getCreateCalls(), 1);
  assert.equal(openFixture.getRoom()?.mode, "ANONYMOUS");
  // กลับเข้าห้องเดิมไม่ใช่ห้องใหม่ จึงต้องไม่ตั้งเวลาแจ้งทีมซ้ำ
  assert.equal(await startOpenConsultation("student-1", "ANONYMOUS", open), null);
  assert.equal(openFixture.audits.length, 1);
  const { id, ...audit } = openFixture.audits[0]!;
  assert.match(String(id), /^[0-9a-f-]{36}$/);
  // ห้องไม่ระบุตัวตนไม่มีทั้งนักศึกษา รหัสห้อง IP และเวลาที่แน่นอน
  assert.deepEqual(audit, {
    actorUserId: null, action: "consultation-room.start", entityType: "OpenConsultationRoom", entityId: null, ipAddress: null,
    description: "mode=ANONYMOUS side=STUDENT", createdAt: new Date("2026-12-21T02:00:00.000Z"),
  });
});

test("existing active room keeps working after closing time and exposes hours, open and nextOpensAt to students", async () => {
  const afterHours = new Date("2026-12-21T10:00:00.000Z"); // จันทร์ 17:00 เวลาไทย
  const fixture = createConsultationFixture({
    id: "room-after-hours",
    studentId: "student-1",
    specialistId: "specialist-1",
    mode: "ANONYMOUS",
    lastSequence: 1,
    createdAt: new Date("2026-12-21T08:00:00.000Z"),
    expiresAt: new Date("2026-12-22T08:00:00.000Z"),
    closingBy: null,
    hospitalReferred: false,
  });

  const studentSnapshot = await readOpenConsultation(
    { id: "student-1", author: "STUDENT" },
    {},
    { now: afterHours, db: fixture.db as never },
  );
  assert.equal(studentSnapshot.room?.id, "room-after-hours");
  assert.equal(studentSnapshot.messages.length, 1);
  assert.equal(studentSnapshot.open, false);
  assert.equal(studentSnapshot.nextOpensAt, "2026-12-22T08:30:00+07:00");
  assert.deepEqual(studentSnapshot.hours, defaultChatHours);
});

test("anonymous room exposes no identity before reveal, and only the owning student can reveal once claimed", async () => {
  const now = new Date("2026-12-21T03:00:00.000Z");
  const unclaimedFixture = createConsultationFixture({
    id: "room-unclaimed",
    studentId: "student-1",
    specialistId: null,
    mode: "ANONYMOUS",
    lastSequence: 0,
    createdAt: new Date("2026-12-21T02:50:00.000Z"),
    expiresAt: new Date("2026-12-22T02:50:00.000Z"),
    closingBy: null,
    hospitalReferred: false,
  });

  // ยังไม่มีผู้เชี่ยวชาญรับห้อง -> เปิดเผยตัวตนยังไม่ได้
  await assert.rejects(
    () =>
      revealOpenConsultationIdentity({ id: "student-1", author: "STUDENT" }, "room-unclaimed", {
        now,
        db: unclaimedFixture.db as never,
      }),
    (error: unknown) => error instanceof OpenConsultationError && error.status === 409,
  );
  assert.equal(unclaimedFixture.getRoom()?.mode, "ANONYMOUS");

  const claimedFixture = createConsultationFixture({
    id: "room-anon",
    studentId: "student-1",
    specialistId: "specialist-1",
    mode: "ANONYMOUS",
    lastSequence: 1,
    createdAt: new Date("2026-12-21T02:00:00.000Z"),
    expiresAt: new Date("2026-12-22T02:00:00.000Z"),
    closingBy: null,
    hospitalReferred: false,
  });

  // ก่อนเปิดเผยตัวตน ทั้งฝั่งผู้เชี่ยวชาญและนิสิตต้องไม่มีข้อมูลชื่อหรือรหัสบัญชีในผลลัพธ์ และไม่โหลด User
  const specialistBefore = await readOpenConsultation(
    { id: "specialist-1", author: "SPECIALIST" },
    {},
    { now, db: claimedFixture.db as never },
  );
  assert.equal(specialistBefore.room?.mode, "ANONYMOUS");
  assert.equal(specialistBefore.room?.peerName, null);
  assert.equal("studentId" in (specialistBefore.room ?? {}), false);
  assert.equal("specialistId" in (specialistBefore.room ?? {}), false);
  assert.equal(claimedFixture.getUserLookupCalls(), 0);

  // ผู้เชี่ยวชาญเปิดเผยตัวตนของนิสิตเองไม่ได้
  await assert.rejects(
    () =>
      revealOpenConsultationIdentity({ id: "specialist-1", author: "SPECIALIST" }, "room-anon", {
        now,
        db: claimedFixture.db as never,
      }),
    (error: unknown) => error instanceof OpenConsultationError && error.status === 403,
  );

  // นิสิตคนอื่นที่ไม่ใช่เจ้าของห้องเปิดเผยไม่ได้
  await assert.rejects(
    () =>
      revealOpenConsultationIdentity({ id: "student-other", author: "STUDENT" }, "room-anon", {
        now,
        db: claimedFixture.db as never,
      }),
    (error: unknown) => error instanceof OpenConsultationError && error.status === 404,
  );
  assert.equal(claimedFixture.getRoom()?.mode, "ANONYMOUS");

  // นิสิตเจ้าของห้องเปิดเผยตัวตนได้ เปลี่ยนโหมดเป็น IDENTIFIED ทางเดียว
  await revealOpenConsultationIdentity({ id: "student-1", author: "STUDENT" }, "room-anon", {
    now,
    db: claimedFixture.db as never,
  });
  assert.equal(claimedFixture.getRoom()?.mode, "IDENTIFIED");
  assert.equal(claimedFixture.getDailyAcceptedIncrements(), 1);

  const specialistAfter = await readOpenConsultation(
    { id: "specialist-1", author: "SPECIALIST" },
    {},
    { now, db: claimedFixture.db as never },
  );
  assert.equal(specialistAfter.room?.mode, "IDENTIFIED");
  assert.equal(specialistAfter.room?.peerName, "นักศึกษา ทดสอบ");

  // กดซ้ำอีกครั้งต้องไม่ซ้ำซ้อน (ทางเดียว race-safe)
  await assert.rejects(
    () =>
      revealOpenConsultationIdentity({ id: "student-1", author: "STUDENT" }, "room-anon", {
        now,
        db: claimedFixture.db as never,
      }),
    (error: unknown) => error instanceof OpenConsultationError && error.status === 409,
  );
  assert.equal(claimedFixture.getDailyAcceptedIncrements(), 1);
});
