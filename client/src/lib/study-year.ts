export const MIN_STUDY_YEAR = 1;
export const MAX_STUDY_YEAR = 7;
/** จำนวนปีตามหลักสูตร นักศึกษาที่เรียนเกินนี้อยู่ปี 5 ถึง MAX_STUDY_YEAR */
export const PROGRAM_YEARS = 4;

export const STUDY_YEAR_OPTIONS = [1, 2, 3, 4, 5, 6, 7] as const;

export type StudyYearOption = (typeof STUDY_YEAR_OPTIONS)[number];

export const STUDY_YEAR_RANGE_MESSAGE = `ชั้นปีต้องเป็นตัวเลข ${MIN_STUDY_YEAR}-${MAX_STUDY_YEAR}`;

export const clampStudyYear = (value: number): number =>
  Math.min(Math.max(Math.trunc(value), MIN_STUDY_YEAR), MAX_STUDY_YEAR);

/** ปีการศึกษา (พ.ศ.) ขึ้นปีใหม่วันที่ 1 มิถุนายน ตามเวลาไทย */
export const academicYearAt = (now: Date): number => {
  const bangkok = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  return bangkok.getUTCFullYear() + 543 - (bangkok.getUTCMonth() < 5 ? 1 : 0);
};

/**
 * คิดชั้นปีจากปีที่เข้าเรียน (สองตัวแรกของรหัส) เทียบกับปีการศึกษาปัจจุบัน เช่น รหัส 69 ในปีการศึกษา 2569 คือปี 1
 * รหัสไม่บอกว่าใครซ้ำชั้น รหัสที่เกินหลักสูตรจึงคืน beyondProgram ให้ผู้ดูแลตรวจ
 */
export const studyYearFromStudentId = (
  studentId: string,
  now = new Date(),
): { studyYear: number; beyondProgram: boolean } => {
  const computed = academicYearAt(now) - (2500 + Number(studentId.slice(0, 2))) + 1;
  return { studyYear: clampStudyYear(computed), beyondProgram: computed > PROGRAM_YEARS };
};

export const normalizeStudyYear = (raw: string | number): number => {
  const normalized = typeof raw === "number" ? raw : Number.parseInt(raw.trim(), 10);
  if (!Number.isFinite(normalized) || normalized < MIN_STUDY_YEAR || normalized > MAX_STUDY_YEAR) {
    throw new Error(STUDY_YEAR_RANGE_MESSAGE);
  }

  return normalized;
};
