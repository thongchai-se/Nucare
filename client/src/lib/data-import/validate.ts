import { MAX_STUDY_YEAR, MIN_STUDY_YEAR } from "@/lib/study-year";
import type { ParsedStaff, ParsedStudent, RosterSource } from "./parse-roster";
import type { ImportStaffRole } from "./staff-roles";

export type RowIssue = { source: RosterSource; message: string };

export type StudentImportRow = {
  studentId: string;
  name: string;
  email: string;
  studyYear: number;
  section: string;
  program?: string;
  phone?: string;
  guardianPhone?: string;
};

/** แถวที่ตรวจแล้ว ชั้นปี null หรือกลุ่มว่าง = ไฟล์ไม่ได้กรอก รอเติมใน fillStudentPlacement */
export type CheckedStudentRow = Omit<StudentImportRow, "studyYear"> & {
  studyYear: number | null;
};

export type StaffImportRow = {
  name: string;
  email: string;
  roles: ImportStaffRole[];
  officeRoom?: string;
};

/** ความยาวสูงสุดของห้องพักอาจารย์ (ตรงกับฝั่งเซิร์ฟเวอร์) */
const OFFICE_ROOM_MAX = 120;

/** ความยาวสูงสุดของชื่อหลักสูตร (ตรงกับฝั่งเซิร์ฟเวอร์) */
const PROGRAM_MAX = 120;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const THAI_PHONE = /^0\d{8,9}$/;

const phoneDigits = (raw?: string) => (raw ?? "").replace(/\D/g, "");

/** รับรหัสนักศึกษาแบบมีขีดหรือ 10 หลัก คืนรูปแบบ 663380696-6 หรือ null */
export const normalizeStudentIdInput = (raw: string): string | null => {
  const compact = raw.replace(/\s+/g, "");
  if (/^\d{9}-\d$/.test(compact)) return compact;
  if (/^\d{10}$/.test(compact))
    return `${compact.slice(0, 9)}-${compact.slice(9)}`;
  return null;
};

/** ตรวจแถวนักศึกษาก่อนส่งไป /api/admin/students/import (เซิร์ฟเวอร์ตรวจซ้ำอีกชั้น) */
export const validateStudentRows = (
  students: readonly ParsedStudent[],
): { rows: CheckedStudentRow[]; issues: RowIssue[] } => {
  const rows: CheckedStudentRow[] = [];
  const issues: RowIssue[] = [];
  const seenIds = new Set<string>();
  const seenEmails = new Set<string>();

  for (const student of students) {
    const problems: string[] = [];
    const studentId = normalizeStudentIdInput(student.studentId);
    const email = (student.email ?? "").trim().toLowerCase();

    if (!studentId) problems.push("รหัสนักศึกษาต้องเป็นรูปแบบ 663380696-6");
    else if (seenIds.has(studentId))
      problems.push(`รหัสนักศึกษาซ้ำในไฟล์: ${studentId}`);
    if (student.name.trim().length < 2) problems.push("กรุณากรอกชื่อนักศึกษา");
    if (
      student.studyYear !== null &&
      (student.studyYear < MIN_STUDY_YEAR || student.studyYear > MAX_STUDY_YEAR)
    ) {
      problems.push(`ชั้นปีต้องอยู่ระหว่าง ${MIN_STUDY_YEAR}–${MAX_STUDY_YEAR}`);
    }
    const program = student.program?.trim() ?? "";
    if (program.length > PROGRAM_MAX) problems.push(`ชื่อหลักสูตรยาวเกิน ${PROGRAM_MAX} ตัวอักษร`);
    const phone = phoneDigits(student.phone);
    const guardianPhone = phoneDigits(student.guardianPhone);
    if (phone && !THAI_PHONE.test(phone))
      problems.push("เบอร์โทรศัพท์ต้องขึ้นต้นด้วย 0 และมี 9–10 หลัก");
    if (guardianPhone && !THAI_PHONE.test(guardianPhone)) {
      problems.push("เบอร์ผู้ปกครองต้องขึ้นต้นด้วย 0 และมี 9–10 หลัก");
    }
    if (email && !EMAIL_PATTERN.test(email)) problems.push("อีเมลไม่ถูกต้อง");
    else if (email && seenEmails.has(email))
      problems.push(`อีเมลซ้ำในไฟล์: ${email}`);

    if (studentId) seenIds.add(studentId);
    if (email) seenEmails.add(email);

    if (problems.length > 0 || !studentId) {
      issues.push({ source: student.source, message: problems.join(" · ") });
      continue;
    }
    rows.push({
      studentId,
      name: student.name.trim(),
      email,
      studyYear: student.studyYear,
      section: student.section.trim(),
      ...(program ? { program } : {}),
      ...(phone ? { phone } : {}),
      ...(guardianPhone ? { guardianPhone } : {}),
    });
  }
  return { rows, issues };
};

/**
 * ตรวจแถวบุคลากรก่อนส่งไป /api/admin/staff/import
 * — คนที่ยังไม่มีอีเมลสร้างบัญชีไม่ได้ จึงแยกไว้ใน skipped ให้แอดมินตามภายหลัง โดยไม่กั้นคนอื่นในไฟล์
 */
export const validateStaffRows = (
  staff: readonly ParsedStaff[],
): { rows: StaffImportRow[]; issues: RowIssue[]; skipped: RowIssue[] } => {
  const rows: StaffImportRow[] = [];
  const issues: RowIssue[] = [];
  const skipped: RowIssue[] = [];
  const seenEmails = new Set<string>();

  for (const person of staff) {
    if (!person.email && person.name.trim().length >= 2) {
      skipped.push({ source: person.source, message: person.name.trim() });
      continue;
    }
    const problems: string[] = [];
    if (person.name.trim().length < 2) problems.push("กรุณากรอกชื่อ");
    if (!person.email) problems.push("กรุณากรอกอีเมล");
    else if (!EMAIL_PATTERN.test(person.email)) problems.push("อีเมลไม่ถูกต้อง");
    else if (seenEmails.has(person.email))
      problems.push(`อีเมลซ้ำในไฟล์: ${person.email}`);
    if (person.roles.length === 0) {
      problems.push(
        person.rolesRaw ? `ไม่รู้จักบทบาท “${person.rolesRaw}”` : "กรุณากรอกบทบาท",
      );
    }
    if ((person.officeRoom?.length ?? 0) > OFFICE_ROOM_MAX) {
      problems.push(`ห้องพักอาจารย์ยาวเกิน ${OFFICE_ROOM_MAX} ตัวอักษร`);
    }
    seenEmails.add(person.email);

    if (problems.length > 0) {
      issues.push({ source: person.source, message: problems.join(" · ") });
      continue;
    }
    rows.push({
      name: person.name.trim(),
      email: person.email,
      roles: person.roles,
      ...(person.officeRoom ? { officeRoom: person.officeRoom } : {}),
    });
  }
  return { rows, issues, skipped };
};
