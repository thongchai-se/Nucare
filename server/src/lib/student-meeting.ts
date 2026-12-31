import { AlertPriority, AlertStatus, AlertType, ReferralStatus, ReferralTarget, Role } from "@prisma/client";
import { z } from "zod";
import { logger } from "./logger";
import { notifyUser } from "./notify-user";
import { prisma } from "./prisma";
import { getPrimaryClientOrigin } from "./request-origin";

export const MEETING_CHANNELS = ["BOTH", "IN_APP", "EMAIL"] as const;
export const MEETING_ALERT_SOURCE = "StudentMeeting";

const MAX_AHEAD_MS = 366 * 24 * 60 * 60 * 1000;

export const scheduleMeetingSchema = z
  .object({
    studentId: z.string().trim().min(1).max(64),
    meetAt: z.string().datetime({ offset: true }).transform((value) => new Date(value)),
    place: z.string().trim().min(1).max(200),
    channel: z.enum(MEETING_CHANNELS),
  })
  .strict();

export type ScheduleMeetingInput = z.output<typeof scheduleMeetingSchema>;

type Channels = { notifyInApp: boolean; notifyEmail: boolean };
type Recipient = { id: string; email: string | null };
type MeetingDeps = { db: typeof prisma; notify: typeof notifyUser };
const defaultDeps: MeetingDeps = { db: prisma, notify: notifyUser };

export type MeetingFailure = { ok: false; status: 400 | 403 | 404 | 409; message: string };
export type MeetingSuccess = { ok: true; meetingId: string; emailFailed: boolean };

const channelFlags = (channel: ScheduleMeetingInput["channel"]): Channels => ({
  notifyInApp: channel !== "EMAIL",
  notifyEmail: channel !== "IN_APP",
});

export const formatMeetingWhen = (meetAt: Date): string =>
  `${new Intl.DateTimeFormat("th-TH", {
    weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok",
  }).format(meetAt)} น.`;

/** ข้อความถึงนักศึกษามีเพียงวันเวลาและสถานที่ ไม่ระบุเรื่องหรือข้อมูลสุขภาพ เพราะส่งทางอีเมลได้ */
export function meetingMessage(kind: "new" | "moved" | "cancelled", meetAt: Date, place: string) {
  const title = {
    new: "งานพัฒนานักศึกษานัดพบคุณ",
    moved: "นัดกับงานพัฒนานักศึกษาเปลี่ยนแปลง",
    cancelled: "ยกเลิกนัดกับงานพัฒนานักศึกษา",
  }[kind];
  const message = `${formatMeetingWhen(meetAt)} ที่ ${place}`;
  return {
    title,
    message,
    email: {
      subject: `[NUCare] ${title}`,
      text: `${title}\n\nวันเวลา: ${formatMeetingWhen(meetAt)}\nสถานที่: ${place}\n\n${getPrimaryClientOrigin()}/student`,
    },
  };
}

/** แก้หรือยกเลิกนัดได้เฉพาะคนที่นัด หรือผู้รับเคสของนักศึกษาคนนั้น ถ้าคนนัดถูกลบบัญชีแล้วทีมจัดการแทนได้ */
export const canManageMeeting = (createdByUserId: string | null, actorUserId: string, ownsCase: boolean): boolean =>
  createdByUserId === null || createdByUserId === actorUserId || ownsCase;

async function ownedCaseStudentIds(db: MeetingDeps["db"], actorUserId: string, studentIds: string[]): Promise<Set<string>> {
  if (!studentIds.length) return new Set();
  const rows = await db.caseReferral.findMany({
    where: {
      studentId: { in: studentIds }, target: ReferralTarget.STUDENT_DEVELOPMENT,
      status: ReferralStatus.ACCEPTED, acceptedByUserId: actorUserId,
    },
    select: { studentId: true },
  });
  return new Set(rows.map((row) => row.studentId));
}

/** แจ้งเตือนของนัดที่ถูกแทนหรือยกเลิกต้องไม่ค้างให้นักศึกษาเข้าใจว่ายังมีนัด */
const closeMeetingAlerts = (db: MeetingDeps["db"], meetingId: string, now: Date) =>
  db.alert.updateMany({
    where: { sourceType: MEETING_ALERT_SOURCE, sourceId: meetingId, status: AlertStatus.OPEN },
    data: { status: AlertStatus.CLOSED, closedAt: now },
  });

/** ส่งตามช่องทางที่เลือก นัดบันทึกแล้วจึงไม่ throw คืน true เมื่อเลือกอีเมลแต่ส่งไม่ได้ */
async function notifyMeeting(
  notify: MeetingDeps["notify"],
  input: { actorUserId: string; student: Recipient; meetingId: string; channels: Channels; content: ReturnType<typeof meetingMessage> },
): Promise<boolean> {
  const { actorUserId, student, meetingId, channels, content } = input;
  try {
    const result = await notify({
      recipientUserId: student.id,
      recipientEmail: student.email,
      channels: { inApp: channels.notifyInApp, email: channels.notifyEmail && Boolean(student.email) },
      alert: {
        actorUserId, studentId: student.id, type: AlertType.ADVISOR_FOLLOW_UP, priority: AlertPriority.MEDIUM,
        title: content.title, message: content.message, sourceType: MEETING_ALERT_SOURCE, sourceId: meetingId,
      },
      email: content.email,
    });
    return channels.notifyEmail && !result.emailSent;
  } catch {
    logger.error("student_meeting.notify_failed");
    return channels.notifyEmail;
  }
}

/** สร้างนัดใหม่ หรือแทนนัดที่ยังมาไม่ถึงของนักศึกษาคนเดียวกัน */
export async function scheduleMeeting(
  actorUserId: string,
  input: ScheduleMeetingInput,
  now = new Date(),
  { db, notify }: MeetingDeps = defaultDeps,
): Promise<MeetingSuccess | MeetingFailure> {
  if (input.meetAt <= now) return { ok: false, status: 400, message: "เลือกวันและเวลาที่ยังมาไม่ถึง" };
  if (input.meetAt.getTime() - now.getTime() > MAX_AHEAD_MS) return { ok: false, status: 400, message: "นัดล่วงหน้าได้ไม่เกินหนึ่งปี" };

  const student = await db.user.findFirst({
    where: { id: input.studentId, role: Role.STUDENT, isActive: true },
    select: { id: true, email: true },
  });
  if (!student) return { ok: false, status: 404, message: "ไม่พบนักศึกษา" };

  const current = await db.studentMeeting.findFirst({
    where: { studentId: student.id, cancelledAt: null, meetAt: { gt: now } },
    select: { id: true, createdByUserId: true, createdBy: { select: { name: true } } },
  });
  if (current) {
    const owned = await ownedCaseStudentIds(db, actorUserId, [student.id]);
    if (!canManageMeeting(current.createdByUserId, actorUserId, owned.has(student.id))) {
      return { ok: false, status: 409, message: `นักศึกษาคนนี้มีนัดอยู่แล้ว ผู้นัดคือ ${current.createdBy?.name ?? "เพื่อนร่วมทีม"}` };
    }
  }

  const channels = channelFlags(input.channel);
  const meeting = await db.$transaction(async (tx) => {
    if (current) await tx.studentMeeting.update({ where: { id: current.id }, data: { cancelledAt: now } });
    return tx.studentMeeting.create({
      data: { studentId: student.id, createdByUserId: actorUserId, meetAt: input.meetAt, place: input.place, ...channels },
      select: { id: true },
    });
  });
  if (current) await closeMeetingAlerts(db, current.id, now);

  const emailFailed = await notifyMeeting(notify, {
    actorUserId, student, meetingId: meeting.id, channels,
    content: meetingMessage(current ? "moved" : "new", input.meetAt, input.place),
  });
  return { ok: true, meetingId: meeting.id, emailFailed };
}

/** ยกเลิกนัดที่ยังมาไม่ถึง แล้วแจ้งนักศึกษาทางช่องทางเดิมของนัดนั้น */
export async function cancelMeeting(
  actorUserId: string,
  meetingId: string,
  now = new Date(),
  { db, notify }: MeetingDeps = defaultDeps,
): Promise<MeetingSuccess | MeetingFailure> {
  const meeting = await db.studentMeeting.findFirst({
    where: { id: meetingId, cancelledAt: null, meetAt: { gt: now } },
    select: {
      id: true, createdByUserId: true, meetAt: true, place: true, notifyInApp: true, notifyEmail: true,
      student: { select: { id: true, email: true } },
    },
  });
  if (!meeting) return { ok: false, status: 404, message: "ไม่พบนัดที่ยกเลิกได้" };
  const owned = await ownedCaseStudentIds(db, actorUserId, [meeting.student.id]);
  if (!canManageMeeting(meeting.createdByUserId, actorUserId, owned.has(meeting.student.id))) {
    return { ok: false, status: 403, message: "ยกเลิกได้เฉพาะผู้ที่นัดหรือผู้รับเคส" };
  }

  await db.studentMeeting.update({ where: { id: meeting.id }, data: { cancelledAt: now } });
  await closeMeetingAlerts(db, meeting.id, now);
  const emailFailed = await notifyMeeting(notify, {
    actorUserId, student: meeting.student, meetingId: meeting.id, channels: meeting,
    content: meetingMessage("cancelled", meeting.meetAt, meeting.place),
  });
  return { ok: true, meetingId: meeting.id, emailFailed };
}

/** นัดที่ยังมาไม่ถึงของทั้งทีม พร้อมสิทธิ์แก้ของผู้เรียก โหลดสิทธิ์จากเคสครั้งเดียว ไม่ query ต่อแถว */
export async function listUpcomingMeetings(actorUserId: string, now = new Date(), db: MeetingDeps["db"] = prisma) {
  const rows = await db.studentMeeting.findMany({
    where: { cancelledAt: null, meetAt: { gt: now } },
    orderBy: { meetAt: "asc" },
    take: 500,
    select: {
      id: true, studentId: true, meetAt: true, place: true, notifyInApp: true, notifyEmail: true,
      createdByUserId: true, createdBy: { select: { name: true } },
    },
  });
  const owned = await ownedCaseStudentIds(db, actorUserId, rows.map((row) => row.studentId));
  return rows.map((row) => ({
    id: row.id,
    studentId: row.studentId,
    meetAt: row.meetAt,
    place: row.place,
    channel: row.notifyInApp && row.notifyEmail ? "BOTH" : row.notifyEmail ? "EMAIL" : "IN_APP",
    createdByName: row.createdBy?.name ?? null,
    canManage: canManageMeeting(row.createdByUserId, actorUserId, owned.has(row.studentId)),
  }));
}
