import {
  AlertPriority, AlertStatus, AlertType, type CareLevel, CareTeacherKind, ConsultationRequestStatus, MentalHealthAppointmentStatus, ReferralStatus,
  ReferralTarget, Role, type Prisma,
} from "@prisma/client";
import { getAsiaBangkokDayStart } from "./appointment-lifecycle";
import { listCareHandovers } from "./care-handover";
import { DAY_MS, HOUR_MS, WEEKLY_REMINDER_MS } from "./escalation-config";
import { activeRecipientWhere, emailRecipients, findFollowUpStaff, recordFollowUp, type Recipient } from "./follow-up-notification";
import { hospitalDueAt, hospitalReferredWhere, needsHospitalFollowUp, withoutResumedCare } from "./hospital-outcome";
import { logger } from "./logger";
import { prisma } from "./prisma";
import { hasAssignedRole } from "./roles";
import { activeCareStudentWhere, careAdvisorAssignment, STUDENT_CARE_ALERT_SOURCE } from "./student-care";
import { formatStudentIdForResponse } from "./user-format";

/** ที่มาของแจ้งเตือนเรื่องที่มีคนรับแล้วแต่ไม่มีความคืบหน้า */
export const OVERDUE_WORK_SOURCE = "OverdueWork";
/** เริ่มส่ง 8 โมงเช้าตามเวลาไทย ไม่ส่งอีเมลกลางดึก */
const SEND_FROM_HOUR = 8;
/** เตือนครั้งที่เท่าไรจึงแจ้งเจ้าหน้าที่ด้วย */
const STAFF_REMINDER_COUNT = 2;

/** จำนวนวันที่รอได้ก่อนถือว่าค้าง และข้อความที่ไม่บอกรายละเอียดของเคส */
export const OVERDUE_RULES = {
  REFERRAL_UNACCEPTED: { days: 3, label: "ยังไม่มีผู้รับเคส" },
  CONSULTATION_UNANSWERED: { days: 3, label: "ขอคำปรึกษาแล้วอาจารย์ยังไม่ตอบ" },
  CONSULTATION_UNSCHEDULED: { days: 7, label: "รับคำขอแล้วยังไม่ได้นัดหรือปิดเรื่อง" },
  CONSULTATION_OUTCOME: { days: 2, label: "ผ่านวันนัดแล้วยังไม่บันทึกผล" },
  APPOINTMENT_OUTCOME: { days: 2, label: "ผ่านวันนัดแล้วยังไม่บันทึกผล" },
  CASE_IDLE: { days: 14, label: "รับเคสแล้วไม่มีความคืบหน้า" },
  /** ใช้กำหนดที่ผู้ดูแลเลือกตามสี ไม่ใช่จำนวนวันคงที่ */
  FOLLOW_UP_DUE: { days: 0, label: "ถึงรอบติดตามแล้ว" },
  HOSPITAL_OUTCOME: { days: 7, label: "ส่งโรงพยาบาลแล้วยังไม่ทราบผล" },
  /** ติดตามรายสัปดาห์หลังไปถึงโรงพยาบาล */
  HOSPITAL_FOLLOW_UP: { days: 0, label: "ถึงรอบติดตามหลังไปโรงพยาบาล" },
  /** ใช้วันที่อาจารย์เลือกตอนบันทึกการพูดคุย */
  ADVISOR_FOLLOW_UP_DUE: { days: 0, label: "ถึงวันติดตามนักศึกษาแล้ว" },
  CARE_HANDOVER: { days: 3, label: "ผู้เชี่ยวชาญจบการดูแลแล้ว ยังไม่มีใครติดตามต่อ" },
  ADVISOR_REQUEST_UNACCEPTED: { days: 3, label: "ขอให้อาจารย์ติดตามแล้วยังไม่รับเรื่อง" },
  ADVISOR_REQUEST_UNRECORDED: { days: 7, label: "อาจารย์รับเรื่องแล้วยังไม่บันทึกผล" },
} as const;

/** นัดภายในกี่วันจึงถือว่ารอบติดตามที่ครบกำหนดมีแผนแล้ว */
const PLANNED_VISIT_DAYS = 7;

export type OverdueKind = keyof typeof OVERDUE_RULES;

type Owner = Recipient & { name: string; isActive: boolean; role: Role; additionalRoles: Role[] };
export type OverdueItem = {
  kind: OverdueKind;
  id: string;
  /** ไม่มีความคืบหน้าตั้งแต่เมื่อไร */
  since: Date;
  student: { id: string; name: string; studentId: string | null };
  owner: Owner | null;
  careLevel?: CareLevel | null;
  /** บทบาทที่ต้องรับช่วงเมื่อไม่มีผู้ดูแล */
  team: Role;
  /** เรื่องที่มีงานเตือนของตัวเองอยู่แล้วจะแสดงในรายการเท่านั้น */
  remind: boolean;
};

const studentSelect = { select: { id: true, name: true, studentId: true } } as const;
const ownerSelect = {
  select: { id: true, name: true, email: true, isActive: true, role: true, additionalRoles: true },
} as const;
const activeStudent = { isActive: true };
const teamOf = (target: ReferralTarget) =>
  target === ReferralTarget.COUNSELING_CENTER ? Role.MENTAL_HEALTH : Role.STUDENT_DEVELOPMENT;
const latest = (...dates: (Date | null | undefined)[]) =>
  new Date(Math.max(...dates.map((date) => date?.getTime() ?? 0)));

/** เรื่องที่งานพัฒนานักศึกษาขอให้อาจารย์ติดตาม นับเฉพาะที่ผู้รับยังเป็นอาจารย์ที่ปรึกษาคนปัจจุบันและตอบได้ */
async function listOverdueAdvisorRequests(
  before: (kind: OverdueKind) => { lt: Date },
): Promise<OverdueItem[]> {
  const requests = await prisma.alert.findMany({
    where: {
      sourceType: STUDENT_CARE_ALERT_SOURCE,
      OR: [
        { status: AlertStatus.OPEN, createdAt: before("ADVISOR_REQUEST_UNACCEPTED") },
        { status: AlertStatus.ACKNOWLEDGED, acknowledgedAt: before("ADVISOR_REQUEST_UNRECORDED") },
      ],
    },
    select: { id: true, status: true, studentId: true, createdAt: true, acknowledgedAt: true, recipient: ownerSelect },
  });
  if (!requests.length) return [];
  const students = new Map((await prisma.user.findMany({
    where: { ...activeCareStudentWhere, id: { in: requests.flatMap(({ studentId }) => studentId ?? []) } },
    select: { ...studentSelect.select, studentAssignments: careAdvisorAssignment },
  })).map((student) => [student.id, student]));
  return requests.flatMap(({ id, status, studentId, createdAt, acknowledgedAt, recipient }): OverdueItem[] => {
    const found = students.get(studentId ?? "");
    if (!found || found.studentAssignments[0]?.advisor.id !== recipient.id) return [];
    const { studentAssignments: _, ...student } = found;
    const base = { id, student, owner: recipient, team: Role.STUDENT_DEVELOPMENT, remind: true };
    return [status === AlertStatus.OPEN
      ? { ...base, kind: "ADVISOR_REQUEST_UNACCEPTED", since: createdAt }
      : { ...base, kind: "ADVISOR_REQUEST_UNRECORDED", since: acknowledgedAt ?? createdAt }];
  });
}

/** วันติดตามที่อาจารย์ตั้งไว้ครบกำหนดแล้ว ผู้รับผิดชอบคืออาจารย์ที่ปรึกษาคนปัจจุบัน ไม่ใช่คนที่ตั้งวันไว้ */
async function listDueAdvisorFollowUps(now: Date): Promise<OverdueItem[]> {
  const rows = await prisma.careRecord.findMany({
    where: {
      nextDueAt: { lte: now }, nextDoneAt: null,
      student: {
        ...activeCareStudentWhere,
        // มีนัดกับอาจารย์รออยู่ หรือรอบันทึกผลนัด ถือว่ากำลังติดตามอยู่ ตรงกับ buildAdvisorToday ฝั่งหน้าเว็บ
        studentConsultationRequests: { none: {
          teacherKind: CareTeacherKind.ADVISOR, status: { in: [ConsultationRequestStatus.SCHEDULED, ConsultationRequestStatus.AWAITING_OUTCOME] },
        } },
      },
    },
    select: {
      id: true, nextDueAt: true,
      student: { select: {
        ...studentSelect.select,
        studentAssignments: { ...careAdvisorAssignment, select: { advisor: ownerSelect } },
      } },
    },
  });
  return rows.map(({ id, nextDueAt, student: { studentAssignments, ...student } }): OverdueItem => ({
    kind: "ADVISOR_FOLLOW_UP_DUE", id, student, since: nextDueAt!, owner: studentAssignments[0]?.advisor ?? null,
    team: Role.STUDENT_DEVELOPMENT, remind: true,
  }));
}

/** ผู้เชี่ยวชาญจบการดูแลแล้วที่ปรึกษายังไม่ได้คุยต่อ นักศึกษาที่ไม่มีที่ปรึกษาแจ้งงานพัฒนานักศึกษาทันที */
async function listUnclaimedHandovers(now: Date): Promise<OverdueItem[]> {
  const handovers = await listCareHandovers(activeCareStudentWhere, now);
  if (!handovers.length) return [];
  const students = new Map((await prisma.user.findMany({
    where: { id: { in: handovers.map(({ studentId }) => studentId) } },
    select: { ...studentSelect.select, studentAssignments: { ...careAdvisorAssignment, select: { advisor: ownerSelect } } },
  })).map((student) => [student.id, student]));
  const limit = now.getTime() - OVERDUE_RULES.CARE_HANDOVER.days * DAY_MS;
  return handovers.flatMap(({ id, studentId, endedAt }): OverdueItem[] => {
    const found = students.get(studentId);
    if (!found) return [];
    const { studentAssignments, ...student } = found;
    const owner = studentAssignments[0]?.advisor ?? null;
    return owner && endedAt.getTime() >= limit ? [] : [{
      kind: "CARE_HANDOVER", id, student, since: endedAt, owner, team: Role.STUDENT_DEVELOPMENT, remind: true,
    }];
  });
}

/** รวมเรื่องที่ค้างเกินเวลาจากข้อมูลจริง ไม่ขึ้นกับว่าใครกดรับทราบแจ้งเตือนไปแล้วหรือยัง เรียงค้างนานก่อน */
export async function listOverdueWork(now = new Date()): Promise<OverdueItem[]> {
  const before = (kind: OverdueKind) => ({ lt: new Date(now.getTime() - OVERDUE_RULES[kind].days * DAY_MS) });
  const [referrals, consultations, appointments, hospital, advisorRequests, advisorFollowUps, handovers] = await Promise.all([
    prisma.caseReferral.findMany({
      where: {
        student: activeStudent,
        OR: [
          { status: ReferralStatus.PENDING, createdAt: before("REFERRAL_UNACCEPTED") },
          {
            status: ReferralStatus.ACCEPTED, followUpDueAt: { lte: now },
            mentalHealthAppointments: { none: { OR: [
              { status: MentalHealthAppointmentStatus.AWAITING_OUTCOME },
              {
                status: MentalHealthAppointmentStatus.SCHEDULED,
                scheduledAt: { lte: new Date(now.getTime() + PLANNED_VISIT_DAYS * DAY_MS) },
              },
            ] } },
          },
          {
            // เคสที่ยังไม่เลือกสีใช้เกณฑ์ไม่มีความคืบหน้า ส่วนสีเขียวดูแลตามปกติจึงไม่เตือน
            status: ReferralStatus.ACCEPTED, careLevel: null, updatedAt: before("CASE_IDLE"),
            specializedCareRecords: { none: { createdAt: { gte: before("CASE_IDLE").lt } } },
            // นัดที่ยังไม่ถึงวันคือมีแผนแล้ว นัดที่ผ่านไปแล้วนับแยกเป็นรอบันทึกผล
            mentalHealthAppointments: { none: { OR: [
              { status: { in: [MentalHealthAppointmentStatus.SCHEDULED, MentalHealthAppointmentStatus.AWAITING_OUTCOME] } },
              { updatedAt: { gte: before("CASE_IDLE").lt } },
            ] } },
          },
        ],
      },
      select: {
        id: true, status: true, target: true, advisorId: true, createdAt: true, updatedAt: true,
        student: studentSelect, acceptedBy: ownerSelect,
        careLevel: true, followUpDueAt: true,
        specializedCareRecords: { select: { createdAt: true }, orderBy: { createdAt: "desc" }, take: 1 },
        mentalHealthAppointments: { select: { updatedAt: true }, orderBy: { updatedAt: "desc" }, take: 1 },
      },
    }),
    prisma.consultationRequest.findMany({
      where: {
        student: activeStudent,
        OR: [
          { status: ConsultationRequestStatus.PENDING, createdAt: before("CONSULTATION_UNANSWERED") },
          {
            status: ConsultationRequestStatus.ACCEPTED, updatedAt: before("CONSULTATION_UNSCHEDULED"),
            scheduleOffers: { none: { createdAt: { gte: before("CONSULTATION_UNSCHEDULED").lt } } },
          },
          { status: ConsultationRequestStatus.AWAITING_OUTCOME, scheduledAt: before("CONSULTATION_OUTCOME") },
        ],
      },
      select: {
        id: true, status: true, createdAt: true, updatedAt: true, scheduledAt: true, student: studentSelect, teacher: ownerSelect,
        scheduleOffers: { select: { createdAt: true }, orderBy: { createdAt: "desc" }, take: 1 },
      },
    }),
    prisma.mentalHealthAppointment.findMany({
      where: {
        student: activeStudent, status: MentalHealthAppointmentStatus.AWAITING_OUTCOME, scheduledAt: before("APPOINTMENT_OUTCOME"),
      },
      select: { id: true, scheduledAt: true, student: studentSelect, mentalHealthUser: ownerSelect },
    }),
    prisma.caseReferral.findMany({
      where: {
        ...hospitalReferredWhere, student: activeStudent,
        OR: [{ updatedAt: before("HOSPITAL_OUTCOME") }, { followUpDueAt: { lte: now } }],
      },
      select: {
        id: true, studentId: true, closedReason: true, updatedAt: true, followUpDueAt: true, hospitalReferredAt: true,
        student: studentSelect, acceptedBy: ownerSelect,
      },
    }),
    listOverdueAdvisorRequests(before),
    listDueAdvisorFollowUps(now),
    listUnclaimedHandovers(now),
  ]);

  const items: OverdueItem[] = [
    ...referrals.map(({ id, status, target, advisorId, student, acceptedBy, careLevel, followUpDueAt, ...row }): OverdueItem => {
      if (status === ReferralStatus.ACCEPTED && followUpDueAt) {
        return { kind: "FOLLOW_UP_DUE", id, student, careLevel, team: teamOf(target), since: followUpDueAt, owner: acceptedBy, remind: true };
      }
      const waiting = status === ReferralStatus.PENDING;
      return {
        kind: waiting ? "REFERRAL_UNACCEPTED" : "CASE_IDLE", id, student, team: teamOf(target),
        since: waiting ? row.createdAt : latest(
          row.updatedAt, row.specializedCareRecords[0]?.createdAt, row.mentalHealthAppointments[0]?.updatedAt,
        ),
        owner: waiting ? null : acceptedBy,
        // เคสที่บุคลากรส่งต่อมีงานเตือนทีมปลายทางแล้ว คำขอตรงของนิสิตยังไม่มี
        remind: !waiting || advisorId === null,
      };
    }),
    ...consultations.map(({ id, status, student, teacher, ...row }): OverdueItem => {
      const base = { id, student, owner: teacher, team: Role.STUDENT_DEVELOPMENT };
      if (status === ConsultationRequestStatus.PENDING) {
        return { ...base, kind: "CONSULTATION_UNANSWERED", since: row.createdAt, remind: false };
      }
      return status === ConsultationRequestStatus.ACCEPTED
        ? { ...base, kind: "CONSULTATION_UNSCHEDULED", since: latest(row.updatedAt, row.scheduleOffers[0]?.createdAt), remind: true }
        : { ...base, kind: "CONSULTATION_OUTCOME", since: row.scheduledAt ?? row.updatedAt, remind: true };
    }),
    ...appointments.map(({ id, scheduledAt, student, mentalHealthUser }): OverdueItem => ({
      kind: "APPOINTMENT_OUTCOME", id, student, owner: mentalHealthUser, since: scheduledAt, team: Role.MENTAL_HEALTH, remind: true,
    })),
    ...(await withoutResumedCare(hospital.filter(({ closedReason }) => needsHospitalFollowUp(closedReason)))).flatMap((row): OverdueItem[] => {
      const base = { id: row.id, student: row.student, owner: row.acceptedBy, team: Role.MENTAL_HEALTH, remind: true };
      const due = hospitalDueAt(row);
      if (due) return due <= now ? [{ ...base, kind: "HOSPITAL_FOLLOW_UP", since: due }] : [];
      return row.updatedAt < before("HOSPITAL_OUTCOME").lt ? [{ ...base, kind: "HOSPITAL_OUTCOME", since: row.updatedAt }] : [];
    }),
    ...advisorRequests,
    ...advisorFollowUps,
    ...handovers,
  ];
  return items.sort((left, right) => left.since.getTime() - right.since.getTime());
}

/** ไม่รวมเคสที่เพิ่งครบรอบวันนี้ ให้ผู้ดูแลได้ลงมือก่อน รายการมีเพียงชื่อ สิ่งที่ค้าง และผู้ที่ต้องประสาน ไม่มีเหตุผลหรือบันทึกของเคส */
export async function listOverdueWorkForStaff(now = new Date()) {
  return (await listOverdueWork(now)).map(({ kind, id, since, student, owner, careLevel, team }) => ({
    id: overdueKey({ kind, id }),
    caseId: ownCaseId({ kind, id, team }),
    label: OVERDUE_RULES[kind].label,
    studentName: student.name,
    studentCode: formatStudentIdForResponse(student.studentId),
    ownerName: owner?.name ?? null,
    careLevel: careLevel ?? null,
    days: Math.floor((now.getTime() - since.getTime()) / DAY_MS),
  })).filter(({ days }) => days > 0);
}

/** เคสที่งานพัฒนานักศึกษาเปิดดูเองได้ เรื่องของทีมอื่นไม่ส่งรหัสเคสไป */
export const ownCaseId = ({ kind, id, team }: Pick<OverdueItem, "kind" | "id" | "team">): string | null =>
  team === Role.STUDENT_DEVELOPMENT && (kind === "REFERRAL_UNACCEPTED" || kind === "CASE_IDLE" || kind === "FOLLOW_UP_DUE") ? id : null;

const overdueKey = ({ kind, id }: Pick<OverdueItem, "kind" | "id">) => `${kind}:${id}`;

/** เตือนครั้งแรกทันทีที่เลยกำหนด แล้วทุกสัปดาห์ รอบใหม่เริ่มนับใหม่เมื่อมีความคืบหน้าแล้วค้างอีก */
export function nextOverdueCount(
  since: Date,
  last: { escalationCount: number; lastEscalatedAt: Date | null } | null,
  now: Date,
): number | null {
  if (!last?.lastEscalatedAt || last.lastEscalatedAt < since) return 1;
  return last.lastEscalatedAt.getTime() + WEEKLY_REMINDER_MS <= now.getTime() ? last.escalationCount + 1 : null;
}

/** บันทึกแจ้งเตือนของเรื่องเดียว คืนผู้รับเพื่อรวมส่งอีเมลฉบับเดียวต่อคน */
export async function claimOverdueReminder(tx: Prisma.TransactionClient, item: OverdueItem, now: Date): Promise<Recipient[]> {
  const sourceId = overdueKey(item);
  // กันหลายโปรเซสเตือนเรื่องเดียวกันพร้อมกัน
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${sourceId}))::text`;
  const group = { sourceType: OVERDUE_WORK_SOURCE, sourceId };
  const last = await tx.alert.findFirst({
    where: group, orderBy: { lastEscalatedAt: "desc" }, select: { escalationCount: true, lastEscalatedAt: true },
  });
  const count = nextOverdueCount(item.since, last, now);
  if (count === null) return [];

  const { owner } = item;
  const available = owner?.isActive && !hasAssignedRole(owner, Role.EXECUTIVE) ? owner : null;
  const responsible: Recipient[] = available ? [available] : await tx.user.findMany({
    where: activeRecipientWhere(item.team), select: { id: true, email: true },
  });
  const staff = !responsible.length || count >= STAFF_REMINDER_COUNT ? await findFollowUpStaff(tx) : [];
  const users = [...new Map([...responsible, ...staff].map(({ id, email }) => [id, { id, email }])).values()];
  await tx.alert.updateMany({
    where: { ...group, status: { not: AlertStatus.CLOSED } }, data: { status: AlertStatus.CLOSED, closedAt: now },
  });
  const notice = {
    ...group,
    studentId: item.student.id,
    type: AlertType.ADVISOR_FOLLOW_UP,
    priority: AlertPriority.HIGH,
    title: `${item.student.name} · ${OVERDUE_RULES[item.kind].label}`,
    escalationCount: count,
    lastEscalatedAt: now,
    isEscalation: true,
  };
  const mine = users.filter(({ id }) => id === owner?.id);
  const others = users.filter(({ id }) => id !== owner?.id);
  if (mine.length) await recordFollowUp(tx, mine, { ...notice, message: "คุณเป็นผู้ดูแล" });
  if (others.length) await recordFollowUp(tx, others, { ...notice, message: owner ? `ผู้ดูแล: ${owner.name}` : "ยังไม่มีผู้ดูแล" });
  return users;
}

/** เตือนผู้ดูแลของเรื่องที่ค้าง และปิดแจ้งเตือนของเรื่องที่คืบหน้าแล้ว */
export async function remindOverdueWork(now = new Date()): Promise<void> {
  const items = (await listOverdueWork(now)).filter(({ remind }) => remind);
  await prisma.alert.updateMany({
    where: {
      sourceType: OVERDUE_WORK_SOURCE, status: { not: AlertStatus.CLOSED }, sourceId: { notIn: items.map(overdueKey) },
    },
    data: { status: AlertStatus.CLOSED, closedAt: now },
  });
  if (now.getTime() < getAsiaBangkokDayStart(now).getTime() + SEND_FROM_HOUR * HOUR_MS) return;

  const recipients = new Map<string, Recipient>();
  for (const item of items) {
    try {
      for (const user of await prisma.$transaction((tx) => claimOverdueReminder(tx, item, now))) recipients.set(user.id, user);
    } catch {
      logger.error("overdue_work.reminder_failed");
    }
  }
  await emailRecipients([...recipients.values()], {
    subject: "[NUCare] มีเรื่องที่ค้างเกินกำหนด",
    text: "กรุณาเข้าสู่ระบบ NUCare เพื่อดูและดำเนินการต่อ",
  });
}
