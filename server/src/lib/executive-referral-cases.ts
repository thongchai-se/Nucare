import { WELFARE_REFERRAL_LABEL } from "./student-development-case-view";
import {
  ReferralStatus,
  ReferralTarget,
  type Prisma,
  type PrismaClient,
} from "@prisma/client";
import { referralHistoryStatusLabel, stripSeedMarkers } from "./history-display";
import { loadHospitalCareIds, shownReferralStatus, shownStatusWhere } from "./hospital-outcome";
import { referralTargetLabel } from "./referral-labels";
import { getAcceptedReferralOwners } from "./referral-ownership";
import { buildReferralRoadmap, type ReferralRoadmapStep } from "./referral-roadmap";
import { MAX_STUDY_YEAR, MIN_STUDY_YEAR } from "./study-year";
import { formatStudentIdForResponse, inferStudyYear } from "./user-format";

const SEARCH_BATCH_SIZE = 300;
const PAGE_SIZE = 10;
const LEGACY_PAGE_SIZE = 300;

export type ExecutiveReferralStudyYearFilter = "ALL" | number;

export type ExecutiveReferralListFilters = {
  studyYear: ExecutiveReferralStudyYearFilter;
  status?: ReferralStatus;
  target?: ReferralTarget;
  urgentOnly?: boolean;
  search?: string;
  page?: number;
};

export type ExecutiveReferralCareNote = {
  id: string;
  sessionDate: string;
  summary: string;
  interventionPlan: string;
  providerName: string;
};

export type ExecutiveReferralCaseListItem = {
  id: string;
  studentId: string;
  studentName: string;
  studentCode: string | null;
  studyYear: string;
  target: ReferralTarget;
  targetLabel: string;
  status: ReferralStatus;
  statusLabel: string;
  isUrgent: boolean;
  reason: string;
  advisorName: string;
  acceptedByName: string | null;
  currentOwnerName: string | null;
  careSessionCount: number;
  staffNote: string | null;
  closedReason: string | null;
  createdAt: string;
  updatedAt: string;
  roadmap: ReferralRoadmapStep[];
};

export type ExecutiveReferralCaseDetail = ExecutiveReferralCaseListItem & {
  careNotes: ExecutiveReferralCareNote[];
};

export type ExecutiveReferralStats = {
  total: number;
  pending: number;
  accepted: number;
  closed: number;
  urgentOpen: number;
  byTarget: Array<{ target: ReferralTarget; label: string; count: number }>;
};

type ReferralRow = {
  id: string;
  target: ReferralTarget;
  status: ReferralStatus;
  isUrgent: boolean;
  reason: string;
  staffNote: string | null;
  closedReason: string | null;
  createdAt: Date;
  updatedAt: Date;
  student: {
    id: string;
    name: string;
    studentId: string | null;
    studyYear: number | null;
  };
  advisor: { name: string } | null;
  acceptedBy: { name: string } | null;
  specializedCareRecords: Array<{
    id: string;
    sessionDate: Date;
    mentalHealthUser: { name: string };
  }>;
  _count: { specializedCareRecords: number };
};

/** แปลงค่า year จาก query เป็นตัวกรองชั้นปีของเคสส่งต่อ */
export function parseExecutiveReferralStudyYear(
  raw: unknown
): ExecutiveReferralStudyYearFilter {
  if (raw === undefined || raw === null || raw === "" || raw === "ALL") {
    return "ALL";
  }

  const parsed = Number.parseInt(String(raw), 10);
  if (!Number.isFinite(parsed) || parsed < MIN_STUDY_YEAR || parsed > MAX_STUDY_YEAR) {
    return "ALL";
  }

  return parsed;
}

type ReferralStatsRow = Pick<ExecutiveReferralCaseListItem, "status" | "target" | "isUrgent"> & { count?: number };

/** นับสรุปสถานะ/ปลายทางจากรายการเคส — O(n) */
export function summarizeExecutiveReferralStats(
  items: Iterable<ReferralStatsRow>
): ExecutiveReferralStats {
  let total = 0;
  let pending = 0;
  let accepted = 0;
  let closed = 0;
  let urgentOpen = 0;
  const targetCounts = new Map<ReferralTarget, number>();

  for (const item of items) {
    const count = item.count ?? 1;
    total += count;
    if (item.status === ReferralStatus.PENDING) {
      pending += count;
    } else if (item.status === ReferralStatus.ACCEPTED) {
      accepted += count;
    } else if (item.status === ReferralStatus.CLOSED) {
      closed += count;
    }

    if (item.isUrgent && item.status !== ReferralStatus.CLOSED) {
      urgentOpen += count;
    }

    targetCounts.set(item.target, (targetCounts.get(item.target) ?? 0) + count);
  }

  const byTarget = [...targetCounts.entries()]
    .map(([target, count]) => ({
      target,
      label: referralTargetLabel(target),
      count,
    }))
    .sort((left, right) => right.count - left.count);

  return {
    total,
    pending,
    accepted,
    closed,
    urgentOpen,
    byTarget,
  };
}

const cleanNote = (value: string | null | undefined): string | null => {
  if (!value) {
    return null;
  }
  const cleaned = stripSeedMarkers(value) || value.trim();
  return cleaned.length > 0 ? cleaned : null;
};

/** สร้าง roadmap สำหรับผู้บริหารจากสถานะและข้อมูลการดำเนินงาน */
export function buildExecutiveReferralRoadmap(input: {
  createdAt: Date;
  status: ReferralStatus;
  advisorName: string;
  target: ReferralTarget;
  reason: string;
  isUrgent: boolean;
  acceptedAt: Date | null;
  acceptedByName: string | null;
  closedAt: Date | null;
  careSessionCount: number;
  latestCareSessionAt: Date | null;
  latestCareProviderName: string | null;
}): ReferralRoadmapStep[] {
  return buildReferralRoadmap({
    createdAt: input.createdAt,
    status: input.status,
    advisorName: input.advisorName,
    targetLabel: referralTargetLabel(input.target),
    reason: input.reason,
    isUrgent: input.isUrgent,
    acceptedAt: input.acceptedAt,
    acceptedByName: input.acceptedByName,
    closedAt: input.closedAt,
    careSessionCount: input.careSessionCount,
    latestCareSessionAt: input.latestCareSessionAt,
    latestCareProviderName: input.latestCareProviderName,
  });
}

/** แปลงแถว Prisma เป็นรายการเคสสำหรับผู้บริหาร */
export function mapExecutiveReferralListItem(
  row: ReferralRow,
  acceptedAt: Date | null,
  acceptedByName: string | null
): ExecutiveReferralCaseListItem {
  const latestCare = row.specializedCareRecords[0] ?? null;
  const currentOwnerName =
    latestCare?.mentalHealthUser.name ?? acceptedByName ?? row.acceptedBy?.name ?? null;
  const reason = row.target === ReferralTarget.STUDENT_DEVELOPMENT
    ? WELFARE_REFERRAL_LABEL
    : cleanNote(row.reason) ?? row.reason;

  return {
    id: row.id,
    studentId: row.student.id,
    studentName: row.student.name,
    studentCode: formatStudentIdForResponse(row.student.studentId),
    studyYear: inferStudyYear(row.student.studentId, row.student.studyYear),
    target: row.target,
    targetLabel: referralTargetLabel(row.target),
    status: row.status,
    statusLabel: referralHistoryStatusLabel(row.status),
    isUrgent: row.isUrgent,
    reason,
    advisorName: row.advisor?.name ?? "นักศึกษาขอปรึกษาโดยตรง",
    acceptedByName: acceptedByName ?? row.acceptedBy?.name ?? null,
    currentOwnerName,
    careSessionCount: row._count.specializedCareRecords,
    staffNote: null, // ผู้บริหารไม่เห็นบันทึกเจ้าหน้าที่
    closedReason: null, // ผู้บริหารไม่เห็นเหตุผลปิดเคส
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    roadmap: buildExecutiveReferralRoadmap({
      createdAt: row.createdAt,
      status: row.status,
      advisorName: row.advisor?.name ?? "นักศึกษาขอปรึกษาโดยตรง",
      target: row.target,
      reason,
      isUrgent: row.isUrgent,
      acceptedAt,
      acceptedByName: currentOwnerName,
      closedAt: row.status === ReferralStatus.CLOSED ? row.updatedAt : null,
      careSessionCount: row._count.specializedCareRecords,
      latestCareSessionAt: latestCare?.sessionDate ?? null,
      latestCareProviderName: latestCare?.mentalHealthUser.name ?? null,
    }),
  };
}

const matchesSearch = (item: ExecutiveReferralCaseListItem, search: string | undefined): boolean => {
  if (!search) {
    return true;
  }

  const needle = search.trim().toLowerCase();
  if (needle.length < 2) {
    return true;
  }

  const haystack = [
    item.studentName,
    item.studentCode ?? "",
    item.advisorName,
    item.currentOwnerName ?? "",
    item.targetLabel,
    item.reason,
  ]
    .join(" ")
    .toLowerCase();

  return haystack.includes(needle);
};

const referralInclude = {
  student: {
    select: {
      id: true,
      name: true,
      studentId: true,
      studyYear: true,
    },
  },
  advisor: { select: { name: true } },
  acceptedBy: { select: { name: true } },
  specializedCareRecords: {
    select: {
      id: true,
      sessionDate: true,
      mentalHealthUser: { select: { name: true } },
    },
    orderBy: { sessionDate: "desc" as const },
    take: 12,
  },
  _count: { select: { specializedCareRecords: true } },
} as const;

/** โหลดรายการเคสส่งต่อทั้งคณะสำหรับผู้บริหาร (อ่านอย่างเดียว) */
const listInclude = {
  ...referralInclude,
  specializedCareRecords: { ...referralInclude.specializedCareRecords, take: 1 },
};
const referralOrder: Prisma.CaseReferralOrderByWithRelationInput[] = [
  { isUrgent: "desc" }, { createdAt: "desc" }, { id: "desc" },
];

/** ดึงผู้รับเคสเดิมจาก audit log เป็นชุดเพื่อแสดงผลและค้นหา */
async function mapReferralRows(source: ReferralRow[], db: PrismaClient, hospitalCare: ReadonlySet<string>): Promise<ExecutiveReferralCaseListItem[]> {
  const rows = source.map((row) => ({ ...row, status: shownReferralStatus(row, hospitalCare) }));
  const owners = await getAcceptedReferralOwners(rows.map((row) => row.id), db);
  return rows.map((row) => {
    const owner = owners.get(row.id);
    return mapExecutiveReferralListItem(
      row,
      owner?.createdAt ?? (row.status === ReferralStatus.PENDING ? null : row.updatedAt),
      owner?.actorName ?? row.acceptedBy?.name ?? null
    );
  });
}

/** โหลดรายการเคสที่ตรงกับตัวกรองพร้อมยอดรวมก่อนแบ่งหน้า */
export async function listExecutiveReferralCases(
  db: PrismaClient,
  filters: ExecutiveReferralListFilters
): Promise<{ items: ExecutiveReferralCaseListItem[]; stats: ExecutiveReferralStats }> {
  const { studyYear, status, target, urgentOnly, search, page } = filters;
  // ผู้บริหารเห็นเพียงว่ายังดูแลอยู่ ไม่บอกว่าเป็นเคสโรงพยาบาล
  const hospitalCare = await loadHospitalCareIds({}, db);
  const hospitalIds = [...hospitalCare];
  const where: Prisma.CaseReferralWhereInput = {
    AND: shownStatusWhere(status, hospitalCare),
    target,
    isUrgent: urgentOnly ? true : undefined,
    student: studyYear === "ALL" ? undefined : {
      // ข้อมูลเก่าที่เกินชั้นปีสูงสุดยังแสดงในกลุ่มชั้นปีสุดท้าย
      studyYear: studyYear === MAX_STUDY_YEAR ? { gte: MAX_STUDY_YEAR } : studyYear,
    },
  };
  const pageSize = page === undefined ? LEGACY_PAGE_SIZE : PAGE_SIZE;
  const offset = ((page ?? 1) - 1) * pageSize;
  if (!search || search.trim().length < 2) {
    const countBy = (ids: Prisma.StringFilter) => db.caseReferral.groupBy({
      where: { AND: [where, { id: ids }] },
      by: ["status", "target", "isUrgent"],
      _count: { _all: true },
    });
    const [rows, groups, hospitalGroups] = await db.$transaction([
      db.caseReferral.findMany({ where, include: listInclude, orderBy: referralOrder, skip: offset, take: pageSize }),
      countBy({ notIn: hospitalIds }),
      countBy({ in: hospitalIds }),
    ], { isolationLevel: "RepeatableRead" });
    return {
      items: await mapReferralRows(rows, db, hospitalCare),
      stats: summarizeExecutiveReferralStats([
        ...groups, ...hospitalGroups.map((group) => ({ ...group, status: ReferralStatus.ACCEPTED })),
      ].map((group) => ({ ...group, count: group._count._all }))),
    };
  }

  const items: ExecutiveReferralCaseListItem[] = [];
  const groups = new Map<string, ReferralStatsRow & { count: number }>();
  let matched = 0;
  let cursor: string | undefined;
  // ค้นจากชื่อใน audit log เดิมด้วย จึงอ่านเป็นชุดหลังกรองข้อมูลในฐาน
  for (;;) {
    const rows: ReferralRow[] = await db.caseReferral.findMany({
      where,
      include: listInclude,
      orderBy: referralOrder,
      take: SEARCH_BATCH_SIZE,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    for (const item of await mapReferralRows(rows, db, hospitalCare)) {
      if (!matchesSearch(item, search)) continue;
      if (matched >= offset && items.length < pageSize) items.push(item);
      matched += 1;

      const { status, target, isUrgent } = item;
      const key = `${status}:${target}:${isUrgent}`;
      const group = groups.get(key);
      if (group) group.count += 1;
      else groups.set(key, { status, target, isUrgent, count: 1 });
    }
    if (rows.length < SEARCH_BATCH_SIZE) break;
    cursor = rows[rows.length - 1].id;
  }

  return { items, stats: summarizeExecutiveReferralStats(groups.values()) };
}

/** โหลดรายละเอียดเคสส่งต่อ + บันทึกดูแล (ไม่รวมหมายเหตุคลินิกลับ) */
export async function getExecutiveReferralCaseDetail(
  db: PrismaClient,
  referralId: string
): Promise<"not_found" | ExecutiveReferralCaseDetail> {
  const row = (await db.caseReferral.findUnique({
    where: { id: referralId },
    include: referralInclude,
  })) as ReferralRow | null;

  if (!row) {
    return "not_found";
  }

  const [base] = await mapReferralRows([row], db, await loadHospitalCareIds({ id: referralId }, db));

  return {
    ...base,
    careNotes: row.specializedCareRecords.map((care) => ({
      id: care.id,
      sessionDate: care.sessionDate.toISOString(),
      summary: "มีบันทึกเฉพาะทาง (เนื้อหาจำกัดสิทธิ์)",
      interventionPlan: "",
      providerName: care.mentalHealthUser.name,
    })),
  };
}
