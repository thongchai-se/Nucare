import {
  ROSTER_SHEET_INSTRUCTIONS,
  STAFF_COLUMNS,
  STUDENT_COLUMNS,
  buildHeaderLookup,
  joinSplitNameColumns,
  normalizeHeader,
  type RosterColumn,
  type StaffColumnKey,
  type StudentColumnKey,
} from "./columns";
import { parseStaffRoles, type ImportStaffRole } from "./staff-roles";

/** ข้อมูลดิบของชีต (ไม่ผูกกับไลบรารีอ่านไฟล์) */
export type RawCell = string | number | boolean | Date | null | undefined;
export type RawSheet = { name: string; rows: RawCell[][] };

export type RosterSource = { sheet: string; row: number };

export type ParsedAdvisor = {
  title?: string;
  name: string;
  email: string;
  sourceRow: number;
  source: RosterSource;
};

export type ParsedStudent = {
  studentId: string;
  name: string;
  /** null = ไฟล์ไม่ได้กรอกชั้นปี */
  studyYear: number | null;
  section: string;
  program?: string;
  email?: string;
  phone?: string;
  guardianPhone?: string;
  advisorEmail: string;
  sourceRow: number;
  source: RosterSource;
};

const HEADER_SCAN_ROWS = 10;

/** แปลงค่าในเซลล์เป็นข้อความ — ตัวเลขทศนิยม .0 ตัดทิ้ง วันที่เป็น ISO */
export const cellToText = (cell: RawCell): string => {
  if (cell === null || cell === undefined) return "";
  if (typeof cell === "number") return String(cell);
  if (cell instanceof Date) return cell.toISOString().slice(0, 10);
  return String(cell).replace(/\s+/g, " ").trim();
};

/** อ่านชั้นปีจากค่าแบบ "1", "ปี 2", 3 — ไม่ได้คืน 0 ให้ฝั่งเซิร์ฟเวอร์แจ้งข้อผิดพลาด */
export const parseStudyYear = (cell: RawCell): number => {
  if (typeof cell === "number" && Number.isFinite(cell))
    return Math.trunc(cell);
  const match = cellToText(cell).match(/\d+/);
  return match ? Number.parseInt(match[0], 10) : 0;
};

/** Excel ตัดเลข 0 นำหน้าเบอร์โทรเมื่อเก็บเป็นตัวเลข — เติมกลับให้เบอร์ 9 หลัก */
export const parsePhone = (cell: RawCell): string => {
  if (typeof cell === "number" && Number.isFinite(cell)) {
    const digits = String(Math.trunc(cell));
    return digits.length === 9 && !digits.startsWith("0")
      ? `0${digits}`
      : digits;
  }
  return cellToText(cell);
};

type HeaderMatch<Key extends string> = {
  rowIndex: number;
  columns: Map<Key, number>;
};

const findHeaderRow = <Key extends string>(
  rows: RawCell[][],
  columns: readonly RosterColumn<Key>[],
  mustHave: readonly Key[],
): HeaderMatch<Key> | null => {
  const lookup = buildHeaderLookup(columns);
  const limit = Math.min(rows.length, HEADER_SCAN_ROWS);
  for (let rowIndex = 0; rowIndex < limit; rowIndex += 1) {
    const found = new Map<Key, number>();
    rows[rowIndex].forEach((cell, columnIndex) => {
      const key = lookup.get(normalizeHeader(cellToText(cell)));
      if (key && !found.has(key)) found.set(key, columnIndex);
    });
    if (mustHave.every((key) => found.has(key))) {
      return { rowIndex, columns: found };
    }
  }
  return null;
};

/** แถวหัวตารางที่ซ้ำกลางชีต (ไฟล์ที่แยกหลายตารางในชีตเดียว) */
const isRepeatedHeader = <Key extends string>(
  row: RawCell[],
  header: HeaderMatch<Key>,
  columns: readonly RosterColumn<Key>[],
  key: Key,
): boolean => {
  const index = header.columns.get(key);
  return (
    index !== undefined &&
    buildHeaderLookup(columns).get(normalizeHeader(cellToText(row[index]))) === key
  );
};

const isBlankRow = (row: RawCell[]): boolean =>
  row.every((cell) => cellToText(cell) === "");

const missingLabels = <Key extends string>(
  columns: readonly RosterColumn<Key>[],
  found: Map<Key, number>,
  keys: readonly Key[],
): string[] =>
  keys
    .filter((key) => !found.has(key))
    .map((key) => columns.find((column) => column.key === key)?.label ?? key);

type StudentSheetRead = {
  students: ParsedStudent[];
  flatAdvisors: ParsedAdvisor[];
};

const readStudentSheet = (
  sheet: RawSheet,
  header: HeaderMatch<StudentColumnKey>,
): StudentSheetRead => {
  const cell = (row: RawCell[], key: StudentColumnKey): RawCell => {
    const index = header.columns.get(key);
    return index === undefined ? null : row[index];
  };
  const text = (row: RawCell[], key: StudentColumnKey) =>
    cellToText(cell(row, key));

  const students: ParsedStudent[] = [];
  const flatAdvisors: ParsedAdvisor[] = [];
  sheet.rows.slice(header.rowIndex + 1).forEach((row, offset) => {
    if (isBlankRow(row) || isRepeatedHeader(row, header, STUDENT_COLUMNS, "studentId")) return;
    const studentId = text(row, "studentId");
    const name = text(row, "name");
    if (!studentId && !name) return;

    const sourceRow = header.rowIndex + offset + 2;
    const source = { sheet: sheet.name, row: sourceRow };
    const advisorEmail = text(row, "advisorEmail");
    const advisorName = text(row, "advisorName");
    if (advisorEmail && advisorName) {
      flatAdvisors.push({
        title: text(row, "advisorTitle") || undefined,
        name: advisorName,
        email: advisorEmail,
        sourceRow,
        source,
      });
    }

    students.push({
      studentId,
      name,
      studyYear: text(row, "studyYear") ? parseStudyYear(cell(row, "studyYear")) : null,
      section: text(row, "section"),
      program: text(row, "program") || undefined,
      email: text(row, "email") || undefined,
      phone: parsePhone(cell(row, "phone")) || undefined,
      guardianPhone: parsePhone(cell(row, "guardianPhone")) || undefined,
      advisorEmail,
      sourceRow,
      source,
    });
  });
  return { students, flatAdvisors };
};

/** แยกข้อความแบบมีตัวคั่น (ค่าเริ่มต้น ",") รองรับเครื่องหมายคำพูดและ BOM */
export const parseCsvText = (text: string, delimiter = ","): RawCell[][] => {
  const rows: RawCell[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  const source = text.replace(/^﻿/, "");

  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (inQuotes) {
      if (char === '"' && source[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (char === '"') {
        inQuotes = false;
      } else {
        field += char;
      }
      continue;
    }
    if (char === '"') {
      inQuotes = true;
    } else if (char === delimiter) {
      row.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && source[index + 1] === "\n") index += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += char;
    }
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
};

export type ParsedStaff = {
  name: string;
  email: string;
  roles: ImportStaffRole[];
  rolesRaw: string;
  /** ว่าง = ไฟล์ไม่ได้กรอก ระบบคงค่าเดิมไว้ */
  officeRoom?: string;
  source: RosterSource;
};

const STUDENT_BASE_KEYS: readonly StudentColumnKey[] = ["studentId", "name"];

const readStaffSheet = (
  sheet: RawSheet,
  header: HeaderMatch<StaffColumnKey>,
  fallbackRoles: ImportStaffRole[] | null,
): ParsedStaff[] => {
  const get = (row: RawCell[], key: StaffColumnKey) => {
    const index = header.columns.get(key);
    return index === undefined ? "" : cellToText(row[index]);
  };
  const staff: ParsedStaff[] = [];
  sheet.rows.slice(header.rowIndex + 1).forEach((row, offset) => {
    if (isBlankRow(row) || isRepeatedHeader(row, header, STAFF_COLUMNS, "email")) return;
    const name = get(row, "name");
    const email = get(row, "email").toLowerCase();
    if (!name && !email) return;
    const title = get(row, "title");
    const rolesRaw = fallbackRoles ? "" : get(row, "roles");
    staff.push({
      name: [title, name]
        .filter(Boolean)
        .join(title.endsWith(".") ? "" : " ")
        .trim(),
      email,
      // ช่องบทบาทว่าง = อาจารย์ที่ปรึกษา (ตามที่แบบฟอร์มบอกไว้)
      roles:
        fallbackRoles ??
        (rolesRaw ? (parseStaffRoles(rolesRaw) ?? []) : ["ADVISOR"]),
      rolesRaw,
      officeRoom: get(row, "officeRoom") || undefined,
      source: { sheet: sheet.name, row: header.rowIndex + offset + 2 },
    });
  });
  return staff;
};

const dataSheetsOf = (sheets: readonly RawSheet[]) =>
  sheets
    .filter((sheet) => sheet.name.trim() !== ROSTER_SHEET_INSTRUCTIONS)
    .map((sheet) => ({ ...sheet, rows: joinSplitNameColumns(sheet.rows, HEADER_SCAN_ROWS) }));

const findStudentSheets = (sheets: readonly RawSheet[]) =>
  dataSheetsOf(sheets)
    .map((sheet) => ({
      sheet,
      header: findHeaderRow(sheet.rows, STUDENT_COLUMNS, ["studentId"]),
    }))
    .filter(
      (
        item,
      ): item is { sheet: RawSheet; header: HeaderMatch<StudentColumnKey> } =>
        item.header !== null,
    );

export type StaffStep = {
  staff: ParsedStaff[];
  sheets: string[];
  issues: string[];
  defaultedAdvisor: boolean;
};

/**
 * ขั้นที่ 1: ดึงรายชื่ออาจารย์/บุคลากรจากไฟล์
 * — ชีตที่ไม่มีรหัสนักศึกษาแต่มีชื่อและอีเมล (ไม่มีคอลัมน์บทบาท = อาจารย์ที่ปรึกษา)
 * — หรือชื่อ+อีเมลอาจารย์ที่อยู่ท้ายแถวนักศึกษา (ไฟล์ตารางเดียว) ไม่นับอีเมลซ้ำ
 */
export const extractStaffStep = (sheets: readonly RawSheet[]): StaffStep => {
  const staff: ParsedStaff[] = [];
  const usedSheets: string[] = [];
  let defaultedAdvisor = false;

  for (const sheet of dataSheetsOf(sheets)) {
    if (findHeaderRow(sheet.rows, STUDENT_COLUMNS, ["studentId"])) continue;
    const withRoles = findHeaderRow(sheet.rows, STAFF_COLUMNS, [
      "name",
      "email",
      "roles",
    ]);
    const header =
      withRoles ?? findHeaderRow(sheet.rows, STAFF_COLUMNS, ["name", "email"]);
    if (!header) continue;
    if (!withRoles) defaultedAdvisor = true;
    staff.push(
      ...readStaffSheet(sheet, header, withRoles ? null : ["ADVISOR"]),
    );
    usedSheets.push(sheet.name);
  }

  if (staff.length === 0) {
    const seen = new Set<string>();
    for (const { sheet, header } of findStudentSheets(sheets)) {
      if (
        !header.columns.has("advisorEmail") ||
        !header.columns.has("advisorName")
      )
        continue;
      for (const advisor of readStudentSheet(sheet, header).flatAdvisors) {
        const email = advisor.email.toLowerCase();
        if (seen.has(email)) continue;
        seen.add(email);
        const title = advisor.title ?? "";
        staff.push({
          name: [title, advisor.name]
            .filter(Boolean)
            .join(title.endsWith(".") ? "" : " ")
            .trim(),
          email,
          roles: ["ADVISOR"],
          rolesRaw: "",
          source: advisor.source,
        });
      }
      usedSheets.push(sheet.name);
      defaultedAdvisor = true;
    }
  }

  return {
    staff,
    sheets: usedSheets,
    defaultedAdvisor,
    issues:
      staff.length === 0
        ? ["ไม่พบรายชื่ออาจารย์ ต้องมีคอลัมน์ ชื่อ-นามสกุล และ อีเมล"]
        : [],
  };
};

export type StudentStep = {
  students: ParsedStudent[];
  sheets: string[];
  issues: string[];
};

const studentKey = (studentId: string) => studentId.replace(/\D/g, "");

/** ขั้นที่ 2: ดึงรายชื่อนักศึกษาจากทุกชีตที่มีรหัสนักศึกษา (คอลัมน์อาจารย์ถ้ามีจะถูกข้ามในขั้นนี้) */
export const extractStudentStep = (
  sheets: readonly RawSheet[],
): StudentStep => {
  const issues: string[] = [];
  const students: ParsedStudent[] = [];
  const usedSheets: string[] = [];
  const found = findStudentSheets(sheets);
  // ชีตจับคู่ (รหัส + อีเมลหรือชื่ออาจารย์) เป็นของขั้นที่ 3 ข้ามเมื่อไฟล์มีชีตรายชื่ออื่นแล้ว
  // ชีตจับคู่ด้วยชื่ออาจารย์มีชั้นปีได้ จึงดูจากคอลัมน์กลุ่มแทน
  const rosters = found.filter(({ header: { columns } }) => {
    if (columns.has("section")) return true;
    if (columns.has("advisorEmail")) return columns.has("studyYear");
    return !columns.has("advisorName");
  });
  for (const { sheet, header } of rosters.length > 0 ? rosters : found) {
    const missing = missingLabels(
      STUDENT_COLUMNS,
      header.columns,
      STUDENT_BASE_KEYS,
    );
    if (missing.length > 0) {
      issues.push(`ชีต "${sheet.name}" ขาดคอลัมน์: ${missing.join(", ")}`);
      continue;
    }
    students.push(...readStudentSheet(sheet, header).students);
    usedSheets.push(sheet.name);
  }
  if (rosters.length > 0 && rosters.length < found.length) {
    const phones = new Map<string, string>();
    for (const item of found) {
      if (rosters.includes(item)) continue;
      for (const { studentId, phone } of readStudentSheet(item.sheet, item.header).students) {
        if (phone) phones.set(studentKey(studentId), phone);
      }
    }
    for (const student of students) student.phone ||= phones.get(studentKey(student.studentId));
  }
  if (issues.length === 0 && students.length === 0) {
    issues.push(
      "ไม่พบรายชื่อนักศึกษา ต้องมีคอลัมน์ รหัสนักศึกษา และ ชื่อ-นามสกุล",
    );
  }
  return { students, sheets: usedSheets, issues };
};

export type ParsedPair = {
  studentId: string;
  advisorEmail: string;
  /** ใช้หาอาจารย์เมื่อไม่มีอีเมล */
  advisorName: string;
  source: RosterSource;
};
export type PairStep = {
  pairs: ParsedPair[];
  sheets: string[];
  issues: string[];
};

/**
 * ขั้นที่ 3: ดึงคู่ รหัสนักศึกษา + ชื่อหรืออีเมลอาจารย์ที่ปรึกษา (ใช้ชีตจับคู่หรือไฟล์นักศึกษาที่มีคอลัมน์อาจารย์ก็ได้)
 * ชีตที่มีแต่ชื่ออาจารย์ แถวที่เว้นชื่อใช้ชื่อจากแถวบน จนกว่าจะเจอแถวว่างหรือหัวตารางใหม่ นักศึกษาจึงไม่ไปอยู่กับอาจารย์ของตารางก่อนหน้า
 */
export const extractPairStep = (sheets: readonly RawSheet[]): PairStep => {
  const pairs: ParsedPair[] = [];
  const usedSheets: string[] = [];
  for (const sheet of dataSheetsOf(sheets)) {
    const header =
      findHeaderRow(sheet.rows, STUDENT_COLUMNS, ["studentId", "advisorEmail"]) ??
      findHeaderRow(sheet.rows, STUDENT_COLUMNS, ["studentId", "advisorName"]);
    if (!header) continue;
    const get = (row: RawCell[], key: StudentColumnKey) => {
      const index = header.columns.get(key);
      return index === undefined ? "" : cellToText(row[index]);
    };
    const carriesName = !header.columns.has("advisorEmail");
    let nameAbove = "";
    sheet.rows.slice(header.rowIndex + 1).forEach((row, offset) => {
      if (isBlankRow(row) || isRepeatedHeader(row, header, STUDENT_COLUMNS, "studentId")) {
        nameAbove = "";
        return;
      }
      const studentId = get(row, "studentId");
      const advisorEmail = get(row, "advisorEmail").toLowerCase();
      const advisorName = get(row, "advisorName") || (carriesName ? nameAbove : "");
      nameAbove = advisorName;
      // แถวที่มีแค่ชื่ออาจารย์เป็นหัวกลุ่ม แต่แถวที่มีชื่อนักศึกษาโดยไม่มีรหัสต้องแจ้งให้แก้
      if (!studentId && !advisorEmail && !get(row, "name")) return;
      pairs.push({
        studentId,
        advisorEmail,
        advisorName,
        source: { sheet: sheet.name, row: header.rowIndex + offset + 2 },
      });
    });
    usedSheets.push(sheet.name);
  }
  return {
    pairs,
    sheets: usedSheets,
    issues:
      pairs.length === 0
        ? ["ไม่พบข้อมูลจับคู่ ต้องมีคอลัมน์ รหัสนักศึกษา และ ชื่อหรืออีเมลอาจารย์ที่ปรึกษา"]
        : [],
  };
};
