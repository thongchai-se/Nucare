import { Prisma, Role, type OpenConsultationAuthor, type OpenConsultationMode } from "@prisma/client";
import { prisma } from "./prisma";
import { requireHealthDataConsentForWrite } from "./health-data-consent";
import { buildUserHasRoleWhere } from "./roles";
import { bangkokCareDate } from "./care-report-period";

export type OpenConsultationActor = { id: string; author: OpenConsultationAuthor };
export type OpenConsultationCursor = { roomId?: string; after?: number; before?: number };

export const OPEN_CONSULTATION_MESSAGE_LIMIT = 2000;
const PAGE_SIZE = 50;
const IDLE_MS = 24 * 60 * 60 * 1000;
const CLOSING_MS = 3_500;
const roomSummarySelect = { id: true, mode: true, createdAt: true } as const;
const roomSelect = { ...roomSummarySelect, studentId: true, specialistId: true, lastSequence: true, expiresAt: true, closingBy: true, hospitalReferred: true } as const;
const messageSelect = { sequence: true, author: true, body: true, createdAt: true } as const;
const studentEligible = { isActive: true, ...buildUserHasRoleWhere(Role.STUDENT) };

export class OpenConsultationError extends Error {
  constructor(readonly status: 404 | 409, message: string) {
    super(message);
  }
}

const expiredAt = (now: Date) => new Date(now.getTime() + IDLE_MS);
const ownerWhere = (actor: OpenConsultationActor) =>
  actor.author === "STUDENT" ? { studentId: actor.id } : { specialistId: actor.id };
const roomMissing = () => new OpenConsultationError(404, "ห้องนี้ปิดแล้วหรือคุณไม่มีสิทธิ์เข้าห้อง");
const claimConflict = () => new OpenConsultationError(409, "มีผู้เชี่ยวชาญรับห้องนี้แล้ว หรือห้องไม่อยู่ในคิว กรุณาตรวจคิวอีกครั้ง");
const waitingWhere = (specialistId: string, now: Date) => ({
  specialistId: null, expiresAt: { gt: now }, studentId: { not: specialistId }, student: studentEligible,
});

async function countIdentifiedService(tx: Prisma.TransactionClient, now: Date, metric: "acceptedCount" | "hospitalCount") {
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
  room: { id: string; mode: OpenConsultationMode; createdAt: Date; specialistId: string | null; expiresAt: Date; closingBy: OpenConsultationAuthor | null; hospitalReferred?: boolean },
  peerName: string | null,
  now = new Date(),
) {
  return {
    id: room.id,
    mode: room.mode,
    createdAt: room.createdAt,
    joined: room.specialistId !== null,
    peerName: room.mode === "IDENTIFIED" && room.specialistId !== null ? peerName : null,
    closing: room.closingBy ? {
      author: room.closingBy,
      endsAt: room.expiresAt,
      remainingMs: Math.max(0, room.expiresAt.getTime() - now.getTime()),
      ...(room.hospitalReferred ? { hospitalReferred: true } : {}),
    } : null,
  };
}

/** อ่านเฉพาะห้องที่เป็นของผู้ขอ หรือคิวถัดไปที่ยังไม่ถูกจองโดยไม่ส่งข้อมูลบัญชี */
export async function readOpenConsultation(actor: OpenConsultationActor, cursor: OpenConsultationCursor) {
  const now = new Date();
  const owner = ownerWhere(actor);
  const room = await prisma.openConsultationRoom.findFirst({ where: owner, select: roomSelect });
  const expired = room !== null && room.expiresAt <= now;
  if (expired && room.closingBy) {
    await prisma.openConsultationRoom.deleteMany({ where: { id: room.id, ...owner, expiresAt: { lte: now } } });
  }
  if (!room || expired || room.closingBy === actor.author) {
    const nextRoom = actor.author === "SPECIALIST"
      ? await prisma.openConsultationRoom.findFirst({
          where: waitingWhere(actor.id, now),
          select: roomSummarySelect,
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        })
      : null;
    return { room: null, nextRoom, messages: [], hasEarlier: false };
  }

  const peerId = actor.author === "STUDENT" ? room.specialistId : room.studentId;
  const after = cursor.roomId === room.id ? cursor.after : undefined;
  const before = cursor.roomId === room.id ? cursor.before : undefined;
  const [peer, messages] = await Promise.all([
    room.mode === "IDENTIFIED" && peerId && room.specialistId
      ? prisma.user.findUnique({ where: { id: peerId }, select: { name: true } })
      : null,
    room.specialistId && room.lastSequence > (after ?? 0)
      ? prisma.openConsultationMessage.findMany({
          where: { roomId: room.id, room: { ...owner, expiresAt: { gt: now } }, sequence: { gt: after, lt: before } },
          orderBy: { sequence: after === undefined ? "desc" : "asc" },
          take: PAGE_SIZE + 1,
          select: messageSelect,
        })
      : [],
  ]);
  const page = messages.slice(0, PAGE_SIZE);
  return {
    room: serializeOpenConsultationRoom(room, peer?.name ?? null),
    nextRoom: null,
    messages: after === undefined ? page.reverse() : page,
    hasEarlier: after === undefined && messages.length > PAGE_SIZE,
  };
}

/** เปิดห้องหนึ่งห้องต่อนิสิตและคงโหมดเดิมหากมีการส่งคำขอซ้ำ */
export async function startOpenConsultation(studentId: string, mode: OpenConsultationMode): Promise<void> {
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    await requireHealthDataConsentForWrite(tx, studentId);
    await tx.openConsultationRoom.deleteMany({ where: { studentId, expiresAt: { lte: now } } });
    await tx.openConsultationRoom.createMany({
      data: { studentId, mode, expiresAt: expiredAt(now) }, skipDuplicates: true,
    });
    const room = await tx.openConsultationRoom.findUnique({ where: { studentId }, select: { mode: true, closingBy: true } });
    if (room?.closingBy) throw new OpenConsultationError(409, "ห้องเดิมกำลังปิด กรุณาลองอีกครั้ง");
    if (room?.mode !== mode) {
      throw new OpenConsultationError(409, "คุณมีห้องที่เปิดอยู่แล้ว กรุณากลับเข้าห้องเดิม");
    }
  });
}

/** รับห้องแบบอะตอมมิก ผู้เชี่ยวชาญรับได้ทีละห้องและรับห้องของตนเองไม่ได้ */
export async function claimOpenConsultation(specialistId: string, roomId: string): Promise<void> {
  const now = new Date();
  try {
    await prisma.$transaction(async (tx) => {
      await tx.openConsultationRoom.deleteMany({ where: { specialistId, expiresAt: { lte: now } } });
      const [claimed] = await tx.openConsultationRoom.updateManyAndReturn({
        where: {
          id: roomId, specialistId: null, studentId: { not: specialistId },
          expiresAt: { gt: now }, student: studentEligible,
        },
        data: { specialistId, expiresAt: expiredAt(now) },
        select: { mode: true },
      });
      if (claimed?.mode === "IDENTIFIED") await countIdentifiedService(tx, now, "acceptedCount");
      if (!claimed) {
        const sameRoom = await tx.openConsultationRoom.findFirst({
          where: { id: roomId, specialistId, expiresAt: { gt: now } }, select: { id: true },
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
      where: { id: input.roomId, closingBy: null, expiresAt: { gt: now }, AND: [{ specialistId: { not: null } }, ownerWhere(actor)] },
      data: { lastSequence: { increment: 1 }, expiresAt: expiredAt(now) },
      select: { lastSequence: true },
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
        where: { id: input.roomId }, data: { lastSequence: { decrement: 1 } }, select: { id: true },
      });
    }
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
      select: { specialistId: true },
    });
    if (room) {
      if (!room.specialistId) await tx.openConsultationRoom.delete({ where: { id: roomId }, select: { id: true } });
      return;
    }
    const closing = await tx.openConsultationRoom.findFirst({ where: scope, select: { id: true } });
    if (!closing) throw roomMissing();
  });
}

/** ปิดห้องระบุตัวตนของผู้เชี่ยวชาญและเพิ่มเฉพาะยอดรายวันในธุรกรรมเดียว */
export async function referIdentifiedRoomToHospital(specialistId: string, roomId: string): Promise<void> {
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    const result = await tx.openConsultationRoom.updateMany({
      where: { id: roomId, mode: "IDENTIFIED", specialistId, closingBy: null, expiresAt: { gt: now } },
      data: { hospitalReferred: true, closingBy: "SPECIALIST", expiresAt: new Date(now.getTime() + CLOSING_MS) },
    });
    if (!result.count) throw roomMissing();
    await countIdentifiedService(tx, now, "hospitalCount");
  });
}

/** ล้างห้องที่หมดอายุพร้อมข้อความสำหรับงานดูแลฐานข้อมูล */
export async function purgeExpiredOpenConsultations(now = new Date()): Promise<number> {
  const result = await prisma.openConsultationRoom.deleteMany({ where: { expiresAt: { lte: now } } });
  return result.count;
}
