import { ReferralStatus, ReferralTarget, type Prisma } from "@prisma/client";
import { z } from "zod";
import { caseCareStatus, STUDENT_CARE_STATUSES, type StudentCareStatus } from "./care-level";
import { loadHospitalCareIds } from "./hospital-outcome";
import { prisma } from "./prisma";
import { activeCareStudentWhere } from "./student-care";
import { formatStudentIdForResponse } from "./user-format";

const PAGE_SIZE = 10;
const HISTORY_LIMIT = 50;

export const careMonitorQuery = z.strictObject({
  care: z.enum(STUDENT_CARE_STATUSES).default("RED"),
  search: z.string().trim().max(100).default(""),
  scope: z.enum(["all", "mine"]).default("all"),
  page: z.string().regex(/^[1-9]\d{0,5}$/).default("1").transform(Number),
});
export type CareMonitorQuery = z.output<typeof careMonitorQuery>;

/** เงื่อนไขของแต่ละสี ต้องให้ผลตรงกับ caseCareStatus */
export function careStatusWhere(care: StudentCareStatus, hospitalCare: ReadonlySet<string>): Prisma.CaseReferralWhereInput {
  const hospital = [...hospitalCare];
  if (care === "BLUE") return { status: ReferralStatus.CLOSED, id: { notIn: hospital } };
  if (care === "RED") return { OR: [{ status: ReferralStatus.ACCEPTED, careLevel: care }, { id: { in: hospital } }] };
  if (care === "UNSET") return { OR: [{ status: ReferralStatus.PENDING }, { status: ReferralStatus.ACCEPTED, careLevel: null }] };
  return { status: ReferralStatus.ACCEPTED, careLevel: care };
}

/**
 * เคสที่อยู่ในรายการติดตาม: ไม่นับเคสที่รองานพัฒนานักศึกษารับ เพราะอยู่ในขั้นรอรับเคส
 * จำนวนของสองขั้นจึงไม่ซ้อนกัน · mine = เฉพาะเคสที่ผู้ใช้เป็นผู้รับ
 */
export function monitoredWhere(scope: CareMonitorQuery["scope"], userId: string): Prisma.CaseReferralWhereInput {
  return {
    NOT: { AND: [{ status: ReferralStatus.PENDING }, { target: ReferralTarget.STUDENT_DEVELOPMENT }] },
    ...(scope === "mine" ? { acceptedByUserId: userId } : {}),
  };
}

/** ช่องที่ผู้ดูแลรู้อยู่แล้วว่าแบ่งให้งานพัฒนานักศึกษา ห้ามเพิ่ม note ซึ่งเห็นเฉพาะผู้ดูแลเคส */
const sharedFollowUp = {
  id: true, careLevel: true, contactType: true, symptoms: true, issue: true, outcome: true, createdAt: true,
  recordedBy: { select: { name: true } },
} satisfies Prisma.CaseFollowUpSelect;
const newestFirst = [{ createdAt: "desc" }, { id: "desc" }] satisfies Prisma.CaseFollowUpOrderByWithRelationInput[];

const toFollowUp = ({ recordedBy, ...row }: Prisma.CaseFollowUpGetPayload<{ select: typeof sharedFollowUp }>) =>
  ({ ...row, recordedByName: recordedBy?.name ?? null });

const caseSelect = {
  id: true, status: true, target: true, careLevel: true, followUpDays: true, followUpDueAt: true, updatedAt: true,
  acceptedByUserId: true, acceptedBy: { select: { name: true } },
  student: { select: { id: true, name: true, studentId: true } },
} satisfies Prisma.CaseReferralSelect;

function toCase({ student, acceptedBy, status, careLevel, updatedAt, ...row }: Prisma.CaseReferralGetPayload<{ select: typeof caseSelect }>, hospitalIds: ReadonlySet<string>) {
  const hospitalCare = hospitalIds.has(row.id);
  return {
    ...row, careLevel, hospitalCare, care: caseCareStatus({ status, careLevel, hospitalCare }), carerName: acceptedBy?.name ?? null,
    closedAt: status === ReferralStatus.CLOSED && !hospitalCare ? updatedAt : null,
    student: { id: student.id, name: student.name, studentCode: formatStudentIdForResponse(student.studentId) },
  };
}

/** เคสของทุกทีมตามสี พร้อมการติดตามครั้งล่าสุด เคสที่ครบกำหนดก่อนอยู่บนสุด */
export async function listMonitoredCases({ care, search, page, scope }: CareMonitorQuery, userId: string) {
  const student: Prisma.UserWhereInput = activeCareStudentWhere;
  const monitored = monitoredWhere(scope, userId);
  const hospitalCare = await loadHospitalCareIds({ ...monitored, student });
  const where: Prisma.CaseReferralWhereInput = {
    ...monitored,
    AND: careStatusWhere(care, hospitalCare),
    student: search ? {
      ...student,
      OR: [{ name: { contains: search, mode: "insensitive" } }, { studentId: { contains: search, mode: "insensitive" } }],
    } : student,
  };
  const [groups, total] = await Promise.all([
    prisma.caseReferral.groupBy({ by: ["status", "careLevel"], where: { ...monitored, student, id: { notIn: [...hospitalCare] } }, _count: { _all: true } }),
    prisma.caseReferral.count({ where }),
  ]);
  const counts = Object.fromEntries(STUDENT_CARE_STATUSES.map((status) => [status, 0])) as Record<StudentCareStatus, number>;
  for (const group of groups) counts[caseCareStatus(group)] += group._count._all;
  counts.RED += hospitalCare.size;

  const currentPage = Math.min(page, Math.max(1, Math.ceil(total / PAGE_SIZE)));
  const rows = await prisma.caseReferral.findMany({
    where,
    orderBy: care === "BLUE"
      ? [{ updatedAt: "desc" }, { id: "asc" }]
      : [{ followUpDueAt: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }, { id: "asc" }],
    skip: (currentPage - 1) * PAGE_SIZE,
    take: PAGE_SIZE,
    select: { ...caseSelect, followUps: { orderBy: newestFirst, take: 1, select: sharedFollowUp } },
  });
  return {
    counts, total, page: currentPage, pageSize: PAGE_SIZE,
    cases: rows.map(({ followUps: [latest], ...row }) => ({ ...toCase(row, hospitalCare), latest: latest ? toFollowUp(latest) : null })),
  };
}

/** ประวัติการติดตามของเคสเดียว บันทึกหลังพบผู้เชี่ยวชาญบอกเพียงวันที่และชื่อผู้ดูแล */
export async function findMonitoredCase(referralId: string) {
  const row = await prisma.caseReferral.findFirst({
    where: { id: referralId, student: activeCareStudentWhere },
    select: {
      ...caseSelect,
      followUps: { orderBy: newestFirst, take: HISTORY_LIMIT, select: sharedFollowUp },
      specializedCareRecords: {
        orderBy: [{ sessionDate: "desc" }, { id: "desc" }], take: HISTORY_LIMIT,
        select: { id: true, sessionDate: true, mentalHealthUser: { select: { name: true } } },
      },
    },
  });
  if (!row) return null;
  const { followUps, specializedCareRecords, ...referral } = row;
  // การพบที่มีสรุปแล้วอยู่ในรายการติดตาม ไม่แสดงซ้ำ
  const shared = new Set(followUps.map(({ id }) => id));
  const metAt = new Map(specializedCareRecords.map(({ id, sessionDate }) => [id, sessionDate]));
  return {
    case: toCase(referral, await loadHospitalCareIds({ id: referralId })),
    // แสดงวันที่พบจริง ไม่ใช่วันที่บันทึก
    followUps: followUps.map((row) => toFollowUp({ ...row, createdAt: metAt.get(row.id) ?? row.createdAt })),
    sessions: specializedCareRecords.filter(({ id }) => !shared.has(id)).map(({ id, sessionDate, mentalHealthUser }) => ({ id, date: sessionDate, carerName: mentalHealthUser.name })),
  };
}
