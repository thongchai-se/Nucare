import { studyYearFromStudentId } from "@/lib/study-year";
import type { CheckedStudentRow, StudentImportRow } from "./validate";

/** ชั้นปีและกลุ่มที่บันทึกอยู่ในระบบแล้ว */
export type StoredPlacement = {
  studentId: string | null;
  studyYear: number | null;
  section: string | null;
};

/** ที่มาของชั้นปี: กรอกในไฟล์, ค่าเดิมในระบบ, คิดจากรหัส, คิดจากรหัสแต่เกินปีสุดท้าย */
export type StudyYearSource = "file" | "stored" | "id" | "check";

export type PlacedStudents = {
  rows: StudentImportRow[];
  yearFrom: ReadonlyMap<string, StudyYearSource>;
};

const resolveStudyYear = (
  row: CheckedStudentRow,
  stored: number | null | undefined,
  now: Date,
): [number, StudyYearSource] => {
  if (row.studyYear !== null) return [row.studyYear, "file"];
  if (stored) return [stored, "stored"];
  const { studyYear, beyondLastYear } = studyYearFromStudentId(row.studentId, now);
  return [studyYear, beyondLastYear ? "check" : "id"];
};

/**
 * เติมชั้นปีและกลุ่มที่ไฟล์ไม่ได้กรอก คนที่มีบัญชีแล้วใช้ค่าเดิมเสมอ
 * การนำเข้าซ้ำจึงไม่เปลี่ยนชั้นปีของคนที่ซ้ำชั้นหรือเลื่อนชั้นไปแล้ว คนใหม่คิดจากรหัสและอยู่กลุ่ม 1
 */
export const fillStudentPlacement = (
  rows: readonly CheckedStudentRow[],
  stored: readonly StoredPlacement[],
  now = new Date(),
): PlacedStudents => {
  const known = new Map(stored.map((student) => [student.studentId, student]));
  const yearFrom = new Map<string, StudyYearSource>();
  const placed = rows.map((row) => {
    const current = known.get(row.studentId);
    const [studyYear, source] = resolveStudyYear(row, current?.studyYear, now);
    yearFrom.set(row.studentId, source);
    return { ...row, studyYear, section: row.section || current?.section || "1" };
  });
  return { rows: placed, yearFrom };
};

const REVIEW_ORDER: Record<StudyYearSource, number> = { check: 0, id: 1, stored: 2, file: 3 };

/**
 * จัดตัวอย่างให้คนที่ระบบคิดชั้นปีขึ้นก่อน เรียงจากปีสูงลงมา คนซ้ำชั้นที่ปนมากับรายชื่อปี 1 จึงอยู่บนสุด
 * และนับแยกชั้นปีไว้ให้เทียบกับจำนวนจริง
 */
export const reviewComputedYears = ({ rows, yearFrom }: PlacedStudents) => {
  const orderOf = (row: StudentImportRow) => REVIEW_ORDER[yearFrom.get(row.studentId) ?? "file"];
  const isComputed = (row: StudentImportRow) => orderOf(row) <= REVIEW_ORDER.id;
  const counts = new Map<number, number>();
  for (const row of rows) {
    if (isComputed(row)) counts.set(row.studyYear, (counts.get(row.studyYear) ?? 0) + 1);
  }
  return {
    rows: [...rows].sort(
      (a, b) => orderOf(a) - orderOf(b) || (isComputed(a) ? b.studyYear - a.studyYear : 0),
    ),
    byYear: [...counts].sort(([a], [b]) => a - b),
  };
};
