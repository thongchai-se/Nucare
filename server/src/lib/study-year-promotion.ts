import { Role, type Prisma } from "@prisma/client";
import { z } from "zod";
import { accountStatusData, noOpenCareWhere, studentOnlyWhere } from "./account-retention";
import { lockActiveAdminChanges } from "./active-admin-lock";
import { MAX_STUDY_YEAR, MIN_STUDY_YEAR, PROGRAM_YEARS } from "./study-year";

export const STUDY_YEAR_PROMOTION_ACTION = "admin.student.study-year.bulk-update";

const activeStudentWhere = { role: Role.STUDENT, isActive: true } satisfies Prisma.UserWhereInput;

/** ปีสุดท้ายของหลักสูตรถือว่าจบ เว้นคนที่ยังมีเคสหรือนัดค้าง เพราะปิดบัญชีแล้วจะเข้ามาตามเรื่องไม่ได้ */
const graduatingWhere = {
  ...studentOnlyWhere, isActive: true, studyYear: PROGRAM_YEARS, ...noOpenCareWhere,
} satisfies Prisma.UserWhereInput;

export type StudyYearPromotionPlan = {
  /** จำนวนบัญชีที่ใช้งานอยู่ เรียงจากปี 1 ถึงปีสุดท้าย */
  activeByYear: number[];
  graduating: number;
  /** ปีสุดท้ายของหลักสูตรที่ยังเปิดบัญชีไว้ */
  staying: number;
};

const count = z.number().int().nonnegative();

/** ผู้ดูแลต้องส่งจำนวนที่เห็นบนหน้าจอกลับมา เพื่อกันการเลื่อนซ้ำหรือเลื่อนด้วยข้อมูลเก่า */
export const studyYearPromotionSchema = z.object({
  activeByYear: z.array(count).length(MAX_STUDY_YEAR - MIN_STUDY_YEAR + 1),
  graduating: count,
  staying: count,
}).strict();

/** นับผลของการเลื่อนชั้นปีโดยยังไม่แก้ข้อมูล */
export async function planStudyYearPromotion(
  db: Pick<Prisma.TransactionClient, "user">,
): Promise<StudyYearPromotionPlan> {
  const years = await db.user.groupBy({ by: ["studyYear"], where: activeStudentWhere, _count: { _all: true } });
  const graduating = await db.user.count({ where: graduatingWhere });
  const byYear = new Map(years.map((year) => [year.studyYear, year._count._all]));
  const activeByYear = Array.from({ length: MAX_STUDY_YEAR }, (_, index) => byYear.get(index + MIN_STUDY_YEAR) ?? 0);
  return { activeByYear, graduating, staying: activeByYear[PROGRAM_YEARS - 1] - graduating };
}

/**
 * เลื่อนทุกชั้นปีในธุรกรรมเดียว คืน null เมื่อจำนวนไม่ตรงกับที่ผู้ดูแลยืนยัน
 * ระงับปีสุดท้ายของหลักสูตรก่อน แล้วไล่จากปีสูงลงมา แต่ละคนจึงขยับหนึ่งชั้นและรุ่นไม่ปนกัน
 * คนที่เรียนเกินหลักสูตรขยับขึ้นแต่ไม่ถูกระงับ เพราะระบบไม่รู้ว่าใครจบแล้ว ผู้ดูแลระงับเองรายคน
 */
export async function promoteStudyYears(
  tx: Prisma.TransactionClient,
  expected: StudyYearPromotionPlan,
  now = new Date(),
): Promise<{ promoted: number; graduated: number } | null> {
  await lockActiveAdminChanges(tx);
  const plan = await planStudyYearPromotion(tx);
  if (
    plan.graduating !== expected.graduating || plan.staying !== expected.staying ||
    plan.activeByYear.some((value, index) => value !== expected.activeByYear[index])
  ) return null;

  const graduated = await tx.user.updateMany({ where: graduatingWhere, data: accountStatusData(false, true, now) });
  let promoted = 0;
  for (let year = MAX_STUDY_YEAR - 1; year >= MIN_STUDY_YEAR; year--) {
    if (year === PROGRAM_YEARS) continue;
    const moved = await tx.user.updateMany({
      where: { ...activeStudentWhere, studyYear: year }, data: { studyYear: year + 1 },
    });
    promoted += moved.count;
  }
  return { promoted, graduated: graduated.count };
}
