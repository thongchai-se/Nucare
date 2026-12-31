import { randomUUID } from "node:crypto";
import { Prisma, Role, type OpenConsultationAuthor, type OpenConsultationMode } from "@prisma/client";
import { writeAuditLog } from "./audit-log";
import { formatAuditMetadata } from "./audit-metadata";
import { prisma } from "./prisma";
import { requireHealthDataConsentForWrite } from "./health-data-consent";
import { buildUserHasRoleWhere } from "./roles";
import { bangkokCareDate } from "./care-report-period";
import { evaluateChatHours, getChatHoursSnapshot } from "./site-settings";

export type OpenConsultationActor = { id: string; author: OpenConsultationAuthor; ipAddress?: string | null };
export type OpenConsultationCursor = { roomId?: string; after?: number; before?: number };

export const OPEN_CONSULTATION_MESSAGE_LIMIT = 2000;
export const OPEN_CONSULTATION_CLOSED_MESSAGE =
  "ขณะนี้อยู่นอกเวลาทำการแชทผู้เชี่ยวชาญ กรุณาขอนัดหมายหรือกลับมาในเวลาทำการ";

const PAGE_SIZE = 50;
const IDLE_MS = 24 * 60 * 60 * 1000;
const CLOSING_MS = 3_500;
const roomSummarySelect = { id: true, mode: true, createdAt: true } as const;
const roomSelect = {
  ...roomSummarySelect,
  studentId: true,
  specialistId: true,
  lastSequence: true,
  expiresAt: true,
  closingBy: true,
  hospitalReferred: true,
} as const;
const messageSelect = { sequence: true, author: true, body: true, createdAt: true } as const;
const studentEligible = { isActive: true, ...buildUserHasRoleWhere(Role.STUDENT) };

export class OpenConsultationError extends Error {
  constructor(readonly status: 403 | 404 | 409, message: string) {
    super(message);
  }
}

const expiredAt = (now: Date) => new Date(now.getTime() + IDLE_MS);
const ownerWhere = (actor: OpenConsultationActor) =>
  actor.author === "STUDENT" ? { studentId: actor.id } : { specialistId: actor.id };
const roomMissing = () => new OpenConsultationError(404, "ห้องนี้ปิดแล้วหรือคุณไม่มีสิทธิ์เข้าห้อง");
const claimConflict = () =>
  new OpenConsultationError(409, "มีผู้เชี่ยวชาญรับห้องนี้แล้ว หรือห้องไม่อยู่ในคิว กรุณาตรวจคิวอีกครั้ง");
const waitingWhere = (specialistId: string, now: Date) => ({
  specialistId: null,
  expiresAt: { gt: now },
  studentId: { not: specialistId },
  student: studentEligible,
});

type RoomEvent = "start" | "claim" | "message" | "reveal" | "end" | "hospital-referral";
const HOUR_MS = 60 * 60 * 1000;

/**
 * บันทึกทุกรายการของห้องในธุรกรรมเดียวกับรายการนั้น โดยไม่มีข้อความที่คุยกัน
 * ห้องไม่ระบุตัวตนไม่เก็บตัวนักศึกษา รหัสห้อง และ IP และปัดเวลาเป็นต้นชั่วโมง เพื่อไม่ให้เทียบกับบันทึกอื่นจนรู้ว่าเป็นใคร
 */
async function auditRoom(
  tx: Pick<Prisma.TransactionClient, "auditLog">, event: RoomEvent, actor: OpenConsultationActor,
  room: { id: string; mode: OpenConsultationMode }, now: Date,
) {
  const anonymous = room.mode === "ANONYMOUS";
  await writeAuditLog({
    action: `consultation-room.${event}`, entityType: "OpenConsultationRoom",
    description: formatAuditMetadata({ mode: room.mode, side: actor.author }),
    actorUserId: anonymous && actor.author === "STUDENT" ? null : actor.id,
    ...(anonymous
      ? { id: randomUUID(), requestId: "", createdAt: new Date(Math.floor(now.getTime() / HOUR_MS) * HOUR_MS) }
      : { entityId: room.id, ipAddress: actor.ipAddress }),
  }, tx);
}

async function countIdentifiedService(
  tx: Pick<Prisma.TransactionClient, "identifiedConsultationDailyTotal">,
  now: Date,
  metric: "acceptedCount" | "hospitalCount",
) {
  const day = new Date(`${bangkokCareDate(now)}T00:00:00Z`);
  await tx.identifiedConsultationDailyTotal.upsert({
    where: { day },
    create: { day, [metric]: 1 },
    update: { [metric]: { increment: 1 } },
  });
}

/** นับคิวที่ผู้เชี่ยวชาญรับได้ โดยไม่โหลดข้อมูลของห้องหรือบัญชี */
export async function countWaitingOpenConsultations(specialistId: string): Promise<number> {
  return prisma.openConsultationRoom.count({
    where: waitingWhere(specialistId, new Date()),
  });
}

/** ส่งข้อมูลที่จำเป็นต่อการแสดงห้องเท่านั้น และเปิดเผยชื่อเมื่อห้องเปิดเผยตัวตนและมีผู้เชี่ยวชาญแล้ว */
export function serializeOpenConsultationRoom(
  room: {
    id: string;
    mode: OpenConsultationMode;
    createdAt: Date;
    specialistId: string | null;
    expiresAt: Date;
    closingBy: OpenConsultationAuthor | null;
    hospitalReferred?: boolean;
  },
  peerName: string | null,
  now = new Date(),
) {
  return {
    id: room.id,
    mode: room.mode,
    createdAt: room.createdAt,
    joined: room.specialistId !== null,
    peerName: room.mode === "IDENTIFIED" && room.specialistId !== null ? peerName : null,
    closing: room.closingBy
      ? {
          author: room.closingBy,
          endsAt: room.expiresAt,
          remainingMs: Math.max(0, room.expiresAt.getTime() - now.getTime()),
          ...(room.hospitalReferred ? { hospitalReferred: true } : {}),
        }
      : null,
  };
}

type OpenConsultationReadDb = Pick<
  typeof prisma,
  "openConsultationRoom" | "openConsultationMessage" | "user" | "siteSettings"
>;

/** อ่านเฉพาะห้องที่เป็นของผู้ขอ หรือคิวถัดไปที่ยังไม่ถูกจองโดยไม่ส่งข้อมูลบัญชี */
export async function readOpenConsultation(
  actor: OpenConsultationActor,
  cursor: OpenConsultationCursor,
  options: { now?: Date; db?: OpenConsultationReadDb } = {},
) {
  const now = options.now ?? new Date();
  const db = options.db ?? prisma;
  const owner = ownerWhere(actor);
  const [room, studentHours] = await Promise.all([
    db.openConsultationRoom.findFirst({ where: owner, select: roomSelect }),
    actor.author === "STUDENT" ? getChatHoursSnapshot(db) : null,
  ]);
  const servicePayload = studentHours
    ? { hours: studentHours, ...evaluateChatHours(studentHours, now) }
    : {};

  const expired = room !== null && room.expiresAt <= now;
  if (expired && room.closingBy) {
    await db.openConsultationRoom.deleteMany({
      where: { id: room.id, ...owner, expiresAt: { lte: now } },
    });
  }
  if (!room || expired || room.closingBy === actor.author) {
    const nextRoom =
      actor.author === "SPECIALIST"
        ? await db.openConsultationRoom.findFirst({
            where: waitingWhere(actor.id, now),
            select: roomSummarySelect,
            orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          })
        : null;
    return { room: null, nextRoom, messages: [], hasEarlier: false, ...servicePayload };
  }

  const peerId = actor.author === "STUDENT" ? room.specialistId : room.studentId;
  const after = cursor.roomId === room.id ? cursor.after : undefined;
  const before = cursor.roomId === room.id ? cursor.before : undefined;
  const [peer, messages] = await Promise.all([
    room.mode === "IDENTIFIED" && peerId && room.specialistId
      ? db.user.findUnique({ where: { id: peerId }, select: { name: true } })
      : null,
    room.specialistId && room.lastSequence > (after ?? 0)
      ? db.openConsultationMessage.findMany({
          where: {
            roomId: room.id,
            room: { ...owner, expiresAt: { gt: now } },
            sequence: { gt: after, lt: before },
          },
          orderBy: { sequence: after === undefined ? "desc" : "asc" },
          take: PAGE_SIZE + 1,
          select: messageSelect,
        })
      : [],
  ]);
  const page = messages.slice(0, PAGE_SIZE);
  return {
    room: serializeOpenConsultationRoom(room, peer?.name ?? null, now),
    nextRoom: null,
    messages: after === undefined ? page.reverse() : page,
    hasEarlier: after === undefined && messages.length > PAGE_SIZE,
    ...servicePayload,
  };
}

/** เปิดห้องหนึ่งห้องต่อนิสิตเฉพาะในช่วงเวลาทำการแชท และคงโหมดเดิมหากมีการส่งคำขอซ้ำ คืนรหัสห้องเมื่อเปิดห้องใหม่ */
export async function startOpenConsultation(
  studentId: string,
  mode: OpenConsultationMode,
  options: {
    now?: Date;
    ipAddress?: string | null;
    db?: Pick<typeof prisma, "$transaction">;
  } = {},
): Promise<string | null> {
  const now = options.now ?? new Date();
  const db = options.db ?? prisma;
  return db.$transaction(async (tx) => {
    const hours = await getChatHoursSnapshot(tx, { bypassCache: true });
    const availability = evaluateChatHours(hours, now);
    if (!availability.open) {
      throw new OpenConsultationError(409, OPEN_CONSULTATION_CLOSED_MESSAGE);
    }
    await requireHealthDataConsentForWrite(tx, studentId);
    await tx.openConsultationRoom.deleteMany({ where: { studentId, expiresAt: { lte: now } } });
    const created = await tx.openConsultationRoom.createMany({
      data: { studentId, mode, expiresAt: expiredAt(now) },
      skipDuplicates: true,
    });
    const room = await tx.openConsultationRoom.findUnique({
      where: { studentId },
      select: { id: true, mode: true, closingBy: true },
    });
    if (room?.closingBy) throw new OpenConsultationError(409, "ห้องเดิมกำลังปิด กรุณาลองอีกครั้ง");
    if (room?.mode !== mode) {
      throw new OpenConsultationError(409, "คุณมีห้องที่เปิดอยู่แล้ว กรุณากลับเข้าห้องเดิม");
    }
    if (created.count !== 1) return null;
    await auditRoom(tx, "start", { id: studentId, author: "STUDENT", ipAddress: options.ipAddress }, room, now);
    return room.id;
  });
}

/** เปิดเผยตัวตนทางเดียวจาก ANONYMOUS เป็น IDENTIFIED โดยอนุญาตเฉพาะนิสิตเจ้าของห้องที่จับคู่แล้ว */
export async function revealOpenConsultationIdentity(
  actor: OpenConsultationActor,
  roomId: string,
  options: {
    now?: Date;
    db?: Pick<typeof prisma, "$transaction">;
  } = {},
): Promise<void> {
  if (actor.author !== "STUDENT") {
    throw new OpenConsultationError(403, "เฉพาะนักศึกษาเจ้าของห้องเท่านั้นที่เปิดเผยตัวตนได้");
  }
  const now = options.now ?? new Date();
  const db = options.db ?? prisma;
  await db.$transaction(async (tx) => {
    await requireHealthDataConsentForWrite(tx, actor.id);
    const updated = await tx.openConsultationRoom.updateMany({
      where: {
        id: roomId,
        studentId: actor.id,
        specialistId: { not: null },
        mode: "ANONYMOUS",
        closingBy: null,
        expiresAt: { gt: now },
      },
      data: {
        mode: "IDENTIFIED",
        expiresAt: expiredAt(now),
      },
    });
    if (updated.count === 1) {
      await countIdentifiedService(tx, now, "acceptedCount");
      await auditRoom(tx, "reveal", actor, { id: roomId, mode: "IDENTIFIED" }, now);
      return;
    }

    const existing = await tx.openConsultationRoom.findFirst({
      where: { id: roomId, studentId: actor.id, closingBy: null, expiresAt: { gt: now } },
      select: { mode: true, specialistId: true },
    });
    if (!existing) throw roomMissing();
    if (!existing.specialistId) {
      throw new OpenConsultationError(409, "เปิดเผยตัวตนได้เมื่อผู้เชี่ยวชาญรับห้องแล้วเท่านั้น");
    }
    throw new OpenConsultationError(409, "เปิดเผยตัวตนในห้องนี้แล้ว");
  });
}

/** รับห้องแบบอะตอมมิก ผู้เชี่ยวชาญรับได้ทีละห้องและรับห้องของตนเองไม่ได้ */
export async function claimOpenConsultation(specialistId: string, roomId: string, ipAddress?: string | null): Promise<void> {
  const now = new Date();
  try {
    await prisma.$transaction(async (tx) => {
      await tx.openConsultationRoom.deleteMany({ where: { specialistId, expiresAt: { lte: now } } });
      const [claimed] = await tx.openConsultationRoom.updateManyAndReturn({
        where: {
          id: roomId,
          specialistId: null,
          studentId: { not: specialistId },
          expiresAt: { gt: now },
          student: studentEligible,
        },
        data: { specialistId, expiresAt: expiredAt(now) },
        select: { mode: true },
      });
      if (claimed?.mode === "IDENTIFIED") await countIdentifiedService(tx, now, "acceptedCount");
      if (claimed) await auditRoom(tx, "claim", { id: specialistId, author: "SPECIALIST", ipAddress }, { id: roomId, mode: claimed.mode }, now);
      else {
        const sameRoom = await tx.openConsultationRoom.findFirst({
          where: { id: roomId, specialistId, expiresAt: { gt: now } },
          select: { id: true },
        });
        if (!sameRoom) throw claimConflict();
      }
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new OpenConsultationError(409, "คุณกำลังดูแลอีกห้องอยู่ กรุณากลับเข้าห้องเดิม");
    }
    throw error;
  }
}

/** ส่งข้อความเมื่อจับคู่แล้ว ล็อกห้องขณะส่ง และใช้รหัสฝั่งผู้ส่งกันข้อความซ้ำเมื่อส่งใหม่ */
export async function sendOpenConsultationMessage(
  actor: OpenConsultationActor,
  input: { roomId: string; body: string; clientMessageId: string },
): Promise<void> {
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    if (actor.author === "STUDENT") await requireHealthDataConsentForWrite(tx, actor.id);
    const [room] = await tx.openConsultationRoom.updateManyAndReturn({
      where: {
        id: input.roomId,
        closingBy: null,
        expiresAt: { gt: now },
        AND: [{ specialistId: { not: null } }, ownerWhere(actor)],
      },
      data: { lastSequence: { increment: 1 }, expiresAt: expiredAt(now) },
      select: { lastSequence: true, mode: true },
    });
    if (!room) throw roomMissing();
    const key = { roomId: input.roomId, author: actor.author, clientMessageId: input.clientMessageId };
    const message = await tx.openConsultationMessage.upsert({
      where: { roomId_author_clientMessageId: key },
      create: { ...key, sequence: room.lastSequence, body: input.body },
      update: {},
      select: { sequence: true },
    });
    if (message.sequence < room.lastSequence) {
      // การส่งซ้ำไม่มีข้อความใหม่ จึงคืนตัวนับก่อนปลดล็อกห้อง
      await tx.openConsultationRoom.update({
        where: { id: input.roomId },
        data: { lastSequence: { decrement: 1 } },
        select: { id: true },
      });
      return;
    }
    await auditRoom(tx, "message", actor, { id: input.roomId, mode: room.mode }, now);
  });
}

/** ปิดคิวที่ยังไม่จับคู่ทันที หรือเริ่มนับถอยหลังโดยยึดผู้กดคนแรกและใช้กำหนดหมดอายุเดิมของห้อง */
export async function endOpenConsultation(actor: OpenConsultationActor, roomId: string): Promise<void> {
  const now = new Date();
  const scope = { id: roomId, ...ownerWhere(actor), expiresAt: { gt: now } };
  await prisma.$transaction(async (tx) => {
    const [room] = await tx.openConsultationRoom.updateManyAndReturn({
      where: { ...scope, closingBy: null },
      data: { closingBy: actor.author, expiresAt: new Date(now.getTime() + CLOSING_MS) },
      select: { specialistId: true, mode: true },
    });
    if (room) {
      await auditRoom(tx, "end", actor, { id: roomId, mode: room.mode }, now);
      if (!room.specialistId) await tx.openConsultationRoom.delete({ where: { id: roomId }, select: { id: true } });
      return;
    }
    const closing = await tx.openConsultationRoom.findFirst({ where: scope, select: { id: true } });
    if (!closing) throw roomMissing();
  });
}

/** ปิดห้องระบุตัวตนของผู้เชี่ยวชาญและเพิ่มเฉพาะยอดรายวันในธุรกรรมเดียว */
export async function referIdentifiedRoomToHospital(specialistId: string, roomId: string, ipAddress?: string | null): Promise<void> {
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    const result = await tx.openConsultationRoom.updateMany({
      where: { id: roomId, mode: "IDENTIFIED", specialistId, closingBy: null, expiresAt: { gt: now } },
      data: { hospitalReferred: true, closingBy: "SPECIALIST", expiresAt: new Date(now.getTime() + CLOSING_MS) },
    });
    if (!result.count) throw roomMissing();
    await countIdentifiedService(tx, now, "hospitalCount");
    await auditRoom(tx, "hospital-referral", { id: specialistId, author: "SPECIALIST", ipAddress }, { id: roomId, mode: "IDENTIFIED" }, now);
  });
}

/** ล้างห้องที่หมดอายุพร้อมข้อความสำหรับงานดูแลฐานข้อมูล */
export async function purgeExpiredOpenConsultations(now = new Date()): Promise<number> {
  const result = await prisma.openConsultationRoom.deleteMany({ where: { expiresAt: { lte: now } } });
  return result.count;
}
